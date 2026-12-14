// .claude/hooks/clean-test-temp.mjs
//
// [2026-12-10] Dọn file tạm do test backend + frontend (Jest e2e, Playwright) để không đầy ổ cứng.
// Chạy tự động qua hook `Stop` và `SessionEnd` trong `.claude/settings.local.json`; chạy tay: `node .claude/hooks/clean-test-temp.mjs [--dry-run]`.
//
// Vì sao cần: `mongodb-memory-server` tạo thư mục `%TEMP%\mongo-mem-*` (~300 MB mỗi cái vì WiredTiger tạo sẵn 3 file journal
// 100 MB). `stop()` chỉ chạy khi test thoát êm; Playwright kill backend nên thư mục (và đôi khi cả `mongod`) bị bỏ lại.
//
// An toàn (không phá test đang chạy):
//   1. `mongod` có tiến trình cha còn sống = đang được dùng → giữ nguyên thư mục của nó.
//   2. `mongod` mồ côi (tiến trình cha đã chết) → dừng nó rồi xoá thư mục.
//   3. Thư mục không thuộc `mongod` nào: phải qua phép thử đổi tên (Windows từ chối đổi tên thư mục đang có file bị mở)
//      và đã tồn tại ≥ 2 phút (tránh thư mục vừa được tạo, `mongod` chưa kịp chạy).
//   4. Kết quả Playwright/coverage chỉ xoá khi không còn `mongod` đang dùng và đã cũ ≥ 2 phút.
// Không bao giờ ném lỗi/đổi mã thoát: hook dọn dẹp không được làm hỏng phiên làm việc.
//
// KHÔNG đụng: `frontend/e2e/.auth` (teardown của Playwright cần), `backend/uploads`, bất kỳ thư mục nào ngoài danh sách dưới đây.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const DRY_RUN = process.argv.includes("--dry-run");
const MIN_AGE_MS = 2 * 60 * 1000;
const PROJECT_ROOT = path.resolve(import.meta.dirname, "..", "..");
const TMP = process.env.CLEAN_TEST_TMP ?? os.tmpdir(); // CLEAN_TEST_TMP: chỉ dùng để tự kiểm thử script
const MONGO_DIR = /^mongo-mem-/;
const ARTIFACT_DIRS = ["frontend/test-results", "frontend/playwright-report", "frontend/coverage", "backend/coverage"].map((p) => path.join(PROJECT_ROOT, p));

const norm = (p) => path.resolve(p).toLowerCase();

function sizeOf(p) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, entry.name);
      if (entry.isDirectory()) total += sizeOf(full);
      else total += fs.statSync(full).size;
    }
  } catch {
    // Bỏ qua file biến mất giữa chừng.
  }
  return total;
}

function newestMtime(p) {
  let newest = 0;
  try {
    newest = fs.statSync(p).mtimeMs;
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, entry.name);
      newest = Math.max(newest, entry.isDirectory() ? newestMtime(full) : fs.statSync(full).mtimeMs);
    }
  } catch {
    // như trên
  }
  return newest;
}

/** Danh sách `mongod` + PID đang sống (Windows). Trả null nếu không truy vấn được → bỏ qua bước nhận diện mồ côi. */
function listMongod() {
  if (process.platform !== "win32") return null;
  try {
    const script =
      "$all=Get-CimInstance Win32_Process; " +
      "$m=@($all | Where-Object {$_.Name -eq 'mongod.exe'} | Select-Object ProcessId,ParentProcessId,CommandLine); " +
      "@{ids=@($all.ProcessId); mongod=$m} | ConvertTo-Json -Compress -Depth 3";
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 20_000 });
    const data = JSON.parse(out);
    const toArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
    const alive = new Set(toArray(data.ids).map(Number));
    const procs = toArray(data.mongod).map((p) => {
      const m = /--dbpath[ =](?:"([^"]+)"|(\S+))/i.exec(p.CommandLine ?? "");
      return { pid: Number(p.ProcessId), ppid: Number(p.ParentProcessId), dbpath: m ? norm(m[1] ?? m[2]) : null };
    });
    return { alive, procs };
  } catch {
    return null;
  }
}

let freedBytes = 0;
let removed = 0;
const notes = [];

function remove(dir, label) {
  const size = sizeOf(dir);
  if (DRY_RUN) {
    notes.push(`[dry-run] xoá ${label} (${(size / 1048576).toFixed(0)} MB)`);
    freedBytes += size;
    removed++;
    return;
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 });
    if (!fs.existsSync(dir)) {
      freedBytes += size;
      removed++;
    }
  } catch {
    // Không xoá được (đang bị khoá) → để lần sau.
  }
}

/** Đổi tên thành công = không có file nào trong thư mục đang bị mở → an toàn để xoá. */
function renameProbe(dir) {
  const probe = `${dir}.del-${Date.now()}`;
  try {
    fs.renameSync(dir, probe);
    return probe;
  } catch {
    return null;
  }
}

function main() {
  const info = listMongod();
  const inUse = new Set(); // dbpath của mongod còn tiến trình cha
  const orphans = []; // { pid, dbpath }
  if (info) {
    for (const p of info.procs) {
      if (!p.dbpath) continue;
      if (info.alive.has(p.ppid)) inUse.add(p.dbpath);
      else orphans.push(p);
    }
  }

  // 1) Dừng mongod mồ côi của test (chỉ những cái dùng thư mục mongo-mem-* trong Temp).
  const forced = new Set();
  for (const o of orphans) {
    if (!MONGO_DIR.test(path.basename(o.dbpath)) || path.dirname(o.dbpath) !== norm(TMP)) continue;
    if (!DRY_RUN) {
      try {
        process.kill(o.pid);
      } catch {
        continue;
      }
    }
    notes.push(`${DRY_RUN ? "[dry-run] dừng" : "đã dừng"} mongod mồ côi PID ${o.pid}`);
    forced.add(o.dbpath);
  }

  // 2) Thư mục mongo-mem-* trong Temp.
  let entries = [];
  try {
    entries = fs.readdirSync(TMP, { withFileTypes: true }).filter((e) => e.isDirectory() && MONGO_DIR.test(e.name));
  } catch {
    // không đọc được Temp → thôi.
  }
  for (const e of entries) {
    const dir = path.join(TMP, e.name);
    if (inUse.has(norm(dir))) continue;
    const isForced = forced.has(norm(dir));
    if (!isForced && Date.now() - newestMtime(dir) < MIN_AGE_MS) continue;
    if (DRY_RUN) {
      remove(dir, e.name);
      continue;
    }
    // Vừa dừng mongod mồ côi: chờ ngắn để Windows nhả khoá.
    const target = renameProbe(dir) ?? (isForced ? (Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500), renameProbe(dir)) : null);
    if (target) remove(target, e.name);
  }

  // 3) Kết quả Playwright / coverage — chỉ khi không còn mongod nào đang chạy test.
  if (inUse.size === 0) {
    for (const dir of ARTIFACT_DIRS) {
      if (!fs.existsSync(dir)) continue;
      if (Date.now() - newestMtime(dir) < MIN_AGE_MS) continue;
      remove(dir, path.relative(PROJECT_ROOT, dir));
    }
  }

  if (removed > 0 && (freedBytes >= 50 * 1048576 || DRY_RUN)) {
    const msg = `Dọn file test: xoá ${removed} mục, giải phóng ~${(freedBytes / 1048576).toFixed(0)} MB${DRY_RUN ? " (dry-run, chưa xoá thật)" : ""}.`;
    if (DRY_RUN) console.log([...notes, msg].join("\n"));
    else console.log(JSON.stringify({ systemMessage: msg }));
  } else if (DRY_RUN) {
    console.log(notes.length ? notes.join("\n") : "[dry-run] không có gì cần dọn.");
  }
}

try {
  main();
} catch {
  // Không bao giờ làm hỏng hook.
}
process.exit(0);

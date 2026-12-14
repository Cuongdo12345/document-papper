// Kiểm tra liên kết của rulebook (CLAUDE.md + SKILL.md + docs/rules/).
// Chạy: node .claude/tools/check-rulebook-links.mjs   (từ gốc repo; thoát 1 nếu có lỗi)
// Chỉ đọc file, không ghi gì. Xem ghi-chu/kiem-tra-lien-ket-rulebook.md.
// Chế độ --hook (cho Claude Code hook):
//   SessionStart: im lặng nếu ổn; có lỗi (hoặc marker lệch >= 10 task) thì in ra để Claude thấy ở đầu phiên.
//   PostToolUse (Edit/Write): chỉ chạy khi file vừa sửa thuộc rulebook; có lỗi thì in ra stderr + thoát 2 để Claude sửa ngay.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
// Kiểm tồn tại PHÂN BIỆT HOA/THƯỜNG từng đoạn đường dẫn: Windows không phân biệt nhưng runner CI (Linux) có,
// nên sai hoa/thường chỉ lộ ra ở CI nếu dùng fs.existsSync thẳng.
const exists = (p) => {
  let dir = root;
  for (const seg of p.split("/").filter(Boolean)) {
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      return false;
    }
    if (!names.includes(seg)) return false;
    dir = path.join(dir, seg);
  }
  return true;
};

const CLAUDE = "CLAUDE.md";
const SKILL = ".claude/skills/project-analysis/SKILL.md";
const RULES_DIR = "docs/rules";
const DRIFT_LIMIT = 15; // ngưỡng CLAUDE.md đầu file

// File mà rulebook cố ý ghi là KHÔNG tồn tại.
const KNOWN_ABSENT = new Set(["docs/06_FRONTEND_ANALYSIS.md"]);
// File chỉ có ở máy cục bộ (bị gitignore) — CI clone sạch sẽ không có, nên không coi là liên kết gãy.
const LOCAL_ONLY = new Set([".claude/settings.local.json"]);
// Token trong backtick trông như đường dẫn nhưng là mẫu/ví dụ/legacy.
const SKIP_PATH = /XXX|-XX|<|>|\*|\{|\}|^docs\/tasks\/|^docs\/development\/(changes|decisions)\/|^docs\/frontend\/phases\/|^\.\.\./;

const HOOK = process.argv.includes("--hook");
const errors = [];
const warns = [];
const importantWarns = [];
const err = (m) => errors.push(m);
const warn = (m, important = false) => {
  warns.push(m);
  if (important) importantWarns.push(m);
};

if (HOOK) {
  let input = {};
  try {
    input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    input = {};
  }
  if (input.hook_event_name === "PostToolUse") {
    const fp = String(input.tool_input?.file_path ?? "").replace(/\\/g, "/");
    const rootFwd = root.replace(/\\/g, "/");
    // Windows: chữ ổ đĩa có thể khác hoa/thường (d:\ và D:\).
    const rel = fp.toLowerCase().startsWith(rootFwd.toLowerCase()) ? fp.slice(rootFwd.length + 1) : fp;
    const isRulebook =
      rel === "CLAUDE.md" || rel === ".claude/skills/project-analysis/SKILL.md" || /^docs\/rules\/[^/]+\.md$/.test(rel);
    if (!isRulebook) process.exit(0);
  }
}

/** Mọi số mục "# N." (cấp 1) của một file markdown. */
function headingNumbers(file) {
  const set = new Set();
  for (const line of read(file).split("\n")) {
    const m = /^#\s+(\d+)\.\s/.exec(line);
    if (m) set.add(Number(m[1]));
  }
  return set;
}

/** "§10/13–17/19" -> [10,13,14,15,16,17,19] */
function expandSections(spec) {
  const out = [];
  for (const part of spec.split("/")) {
    const r = /^(\d+)[–-](\d+)$/.exec(part.trim());
    if (r) for (let i = Number(r[1]); i <= Number(r[2]); i++) out.push(i);
    else if (/^\d+$/.test(part.trim())) out.push(Number(part.trim()));
  }
  return out;
}

const claudeNums = headingNumbers(CLAUDE);

// 1) Đường dẫn trong backtick ở CLAUDE.md + SKILL.md + docs/rules/*.md phải tồn tại.
const PATH_RE = /`((?:docs|backend|frontend|ghi-chu|\.claude|\.github)\/[^`\s]+|dang-lam\.md|CLAUDE\.md)`/g;
const rulesFiles = fs.readdirSync(path.join(root, RULES_DIR)).filter((f) => f.endsWith(".md"));
const docsToScan = [CLAUDE, SKILL, ...rulesFiles.map((f) => `${RULES_DIR}/${f}`)];
let pathChecked = 0;
for (const doc of docsToScan) {
  const text = read(doc);
  for (const m of text.matchAll(PATH_RE)) {
    let p = m[1].replace(/[.,;:)]+$/, "").replace(/#.*$/, "");
    if (SKIP_PATH.test(p) || KNOWN_ABSENT.has(p) || LOCAL_ONLY.has(p)) continue;
    // "file.ts:123" hoặc "file (…)" -> bỏ phần số dòng
    p = p.replace(/:\d+(-\d+)?$/, "");
    pathChecked++;
    if (!exists(p) && !exists(p.replace(/\/$/, ""))) err(`${doc}: đường dẫn không tồn tại → ${p}`);
  }
}

// 2) "CLAUDE.md §N" ở SKILL.md và docs/rules phải có mục "# N." trong CLAUDE.md.
let claudeRefChecked = 0;
for (const doc of [SKILL, ...rulesFiles.map((f) => `${RULES_DIR}/${f}`)]) {
  const text = read(doc);
  for (const m of text.matchAll(/CLAUDE\.md`?\s*§\s*(\d+)/g)) {
    // Bỏ ghi chú lịch sử "trước đây §N".
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (/trước đây|từng là|cũ/.test(before)) continue;
    claudeRefChecked++;
    if (!claudeNums.has(Number(m[1]))) err(`${doc}: "CLAUDE.md §${m[1]}" nhưng CLAUDE.md không có mục "# ${m[1]}."`);
  }
}

// 3) "docs/rules/X.md (§a/b–c)" (hoặc `X.md` (§…)) — các §N phải có trong X.md.
let ruleRefChecked = 0;
const REF_RE = /`(?:docs\/rules\/)?([A-Z_]+\.md)`\s*\(\s*(§[^)]*)\)/g;
for (const doc of [SKILL, `${RULES_DIR}/KNOWLEDGE_BASE_MAP.md`, CLAUDE]) {
  const text = read(doc);
  for (const m of text.matchAll(REF_RE)) {
    const target = `${RULES_DIR}/${m[1]}`;
    if (!exists(target)) continue; // đã báo ở bước 1 nếu ghi đủ đường dẫn
    if (/trước đây/.test(m[2])) continue; // ghi chú lịch sử
    const nums = headingNumbers(target);
    if (nums.size === 0) continue; // file không đánh số mục (VD SESSION_HANDOFF_TEMPLATE)
    const spec = /§\s*([\d/–-]+)/.exec(m[2]);
    if (!spec) continue;
    for (const n of expandSections(spec[1])) {
      ruleRefChecked++;
      if (!nums.has(n)) err(`${doc}: ${m[1]} §${n} không có mục "# ${n}." trong ${target}`);
    }
  }
}

// 3b) "SKILL.md §N" ở CLAUDE.md/docs/rules phải có mục "## N." trong SKILL.md (bỏ ghi chú "gộp từ").
const skillNums = new Set([...read(SKILL).matchAll(/^##\s+(\d+)\.\s/gm)].map((m) => Number(m[1])));
let skillRefChecked = 0;
for (const doc of [CLAUDE, ...rulesFiles.map((f) => `${RULES_DIR}/${f}`)]) {
  const text = read(doc);
  for (const m of text.matchAll(/SKILL\.md`?\s*§\s*(\d+)/g)) {
    const before = text.slice(Math.max(0, m.index - 30), m.index);
    if (/gộp từ|trước đây|từ /.test(before)) continue;
    skillRefChecked++;
    if (!skillNums.has(Number(m[1]))) err(`${doc}: "SKILL.md §${m[1]}" nhưng SKILL.md không có mục "## ${m[1]}."`);
  }
}

// 4) Mỗi file docs/rules/*.md phải được KNOWLEDGE_BASE_MAP.md trỏ tới (CLAUDE.md §4).
const kb = read(`${RULES_DIR}/KNOWLEDGE_BASE_MAP.md`);
for (const f of rulesFiles) {
  if (f === "KNOWLEDGE_BASE_MAP.md") continue;
  if (!kb.includes(f)) err(`docs/rules/${f} không được nhắc ở KNOWLEDGE_BASE_MAP.md`);
}

// 5) Mọi file docs/rules/*.md phải được SKILL.md (bản đồ §2) nhắc tới.
const skill = read(SKILL);
for (const f of rulesFiles) {
  if (!skill.includes(f)) warn(`SKILL.md bản đồ liên kết chưa nhắc ${f}`);
}

// 6) Marker rà soát so với task mới nhất.
const maxNum = (dir, re) =>
  Math.max(...fs.readdirSync(path.join(root, dir)).map((f) => re.exec(f)).filter(Boolean).map((m) => Number(m[1])));
const latestDev = maxNum("docs/development/tasks", /^DEV-(\d+)[A-Z]?\.md$/);
const latestFe = maxNum("docs/frontend/tasks", /^FE-(\d+)\.md$/);
function marker(file) {
  const m = /đến:\s*`?(DEV-(\d+))`?\s*\/\s*`?(FE-(\d+))`?/.exec(read(file));
  return m ? { dev: Number(m[2]), fe: Number(m[4]) } : null;
}
for (const doc of [CLAUDE, SKILL]) {
  const mk = marker(doc);
  if (!mk) {
    warn(`${doc}: không đọc được marker "đến: DEV-xxx / FE-xx"`);
    continue;
  }
  const dd = latestDev - mk.dev;
  const df = latestFe - mk.fe;
  const msg = `${doc}: marker DEV-${mk.dev}/FE-${mk.fe}, task mới nhất DEV-${latestDev}/FE-${latestFe} (lệch ${dd} DEV / ${df} FE)`;
  if (dd > DRIFT_LIMIT || df > DRIFT_LIMIT) err(`${msg} — vượt ngưỡng ${DRIFT_LIMIT}, cần audit rulebook`);
  else if (dd > 0 || df > 0) warn(msg, Math.max(dd, df) >= 10);
}

// 7) CLAUDE.md không vượt 600 dòng (§42).
const claudeLines = read(CLAUDE).split("\n").length;
if (claudeLines > 600) err(`CLAUDE.md ${claudeLines} dòng > 600 (§42)`);

if (HOOK) {
  if (errors.length) {
    console.error(["Rulebook có liên kết sai (kiểm bằng .claude/tools/check-rulebook-links.mjs):", ...errors, ...importantWarns].join("\n"));
    process.exit(2);
  }
  if (importantWarns.length) console.log(["Rulebook sắp lệch thực tế:", ...importantWarns].join("\n"));
  process.exit(0);
}

console.log(`Đã kiểm: ${pathChecked} đường dẫn, ${claudeRefChecked} tham chiếu CLAUDE.md §, ${ruleRefChecked} tham chiếu docs/rules §, ${skillRefChecked} tham chiếu SKILL.md §; CLAUDE.md ${claudeLines} dòng; SKILL.md ${skill.split("\n").length} dòng.`);
for (const w of warns) console.log(`CẢNH BÁO: ${w}`);
for (const e of errors) console.log(`LỖI: ${e}`);
console.log(errors.length ? `\n${errors.length} lỗi.` : "\nLiên kết rulebook: OK.");
process.exit(errors.length ? 1 : 0);

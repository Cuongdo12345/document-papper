import fs from "fs";
import path from "path";
import { findRepoRoot } from "../../../shared/helpers/findRepoRoot";
import { getDataFlowDocService, DATA_FLOW_DOC_PATH } from "../dataFlowDoc.service";

/**
 * DEV-124 (2026-11-29) — giữ `docs/DATA_FLOW_DIAGRAMS.md` khớp với code.
 * KHÔNG mock filesystem: đọc thật tài liệu + source trong repo.
 *
 * Test này đỏ nghĩa là TÀI LIỆU đã lệch code (đổi tên/xoá hàm, thêm route
 * prefix, thêm cron). Cách sửa: cập nhật tài liệu, không sửa test để né
 * (xem mục 0 của chính tài liệu).
 */

const repoRoot = findRepoRoot(__dirname) as string;
const readRepoFile = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), "utf-8");

/** `backend/...ts#tenHam` hoặc `frontend/...tsx` nằm trong cặp backtick. */
const REF_PATTERN = /`((?:backend|frontend)\/[^`#\s]+?\.tsx?)(?:#([A-Za-z_$][\w$]*))?`/g;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("dataFlowDoc.service (DEV-124)", () => {
  it("đọc đúng file tài liệu, title lấy từ dòng H1, kèm URL GitHub và updatedAt", () => {
    const doc = getDataFlowDocService();

    expect(doc).toBeDefined();
    expect(doc!.path).toBe(DATA_FLOW_DOC_PATH);
    expect(doc!.title).toBe("SƠ ĐỒ LUỒNG DỮ LIỆU HỆ THỐNG");
    expect(doc!.url).toBe(`https://github.com/Cuongdo12345/document-papper/blob/main/${DATA_FLOW_DOC_PATH}`);
    expect(Number.isNaN(Date.parse(doc!.updatedAt))).toBe(false);
    expect(doc!.content).toContain("```mermaid");
  });
});

describe("docs/DATA_FLOW_DIAGRAMS.md khớp source code (DEV-124)", () => {
  const content = readRepoFile(DATA_FLOW_DOC_PATH);
  const refs = [...content.matchAll(REF_PATTERN)].map((m) => ({ file: m[1], symbol: m[2] }));

  it("có đủ tham chiếu để kiểm (regex còn bắt đúng định dạng)", () => {
    expect(refs.length).toBeGreaterThan(60);
  });

  it("mọi file được tham chiếu đều tồn tại", () => {
    const missing = [...new Set(refs.map((r) => r.file))].filter((f) => !fs.existsSync(path.join(repoRoot, f)));
    expect(missing).toEqual([]);
  });

  it("mọi `file#tenHam` đều còn khai báo hàm đó trong file", () => {
    const broken = refs
      .filter((r) => r.symbol && fs.existsSync(path.join(repoRoot, r.file)))
      .filter((r) => {
        const declaration = new RegExp(
          `(?:function\\s+|const\\s+|let\\s+|class\\s+)${escapeRegExp(r.symbol!)}\\b`,
        );
        return !declaration.test(readRepoFile(r.file));
      })
      .map((r) => `${r.file}#${r.symbol}`);
    expect([...new Set(broken)]).toEqual([]);
  });

  it("mọi route prefix /api/... mount trong app.ts đều có ở mục 1", () => {
    const appSource = readRepoFile("backend/src/app.ts");
    const prefixes = [...appSource.matchAll(/app\.use\(\s*"(\/api\/[^"]+)"/g)].map((m) => m[1]);

    expect(prefixes.length).toBeGreaterThan(15);
    const undocumented = prefixes.filter((p) => !content.includes(`\`${p}\``));
    expect(undocumented).toEqual([]);
  });

  it("mọi cron job đăng ký trong shared/cron/index.ts đều có ở mục 4", () => {
    const cronIndex = readRepoFile("backend/src/shared/cron/index.ts");
    const cronFiles = [...cronIndex.matchAll(/from\s+"\.\/([\w.]+\.cron)"/g)].map((m) => `${m[1]}.ts`);

    expect(cronFiles.length).toBeGreaterThan(0);
    const undocumented = cronFiles.filter((f) => !content.includes(`\`${f}\``));
    expect(undocumented).toEqual([]);
  });
});

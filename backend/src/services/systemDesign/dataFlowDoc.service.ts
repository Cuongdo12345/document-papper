import fs from "fs";
import path from "path";
import { findRepoRoot } from "../../shared/helpers/findRepoRoot";

/**
 * DEV-124 (2026-11-29) — `GET /api/system-design/data-flows`: trả nguyên văn
 * `docs/DATA_FLOW_DIAGRAMS.md` để tab "Luồng dữ liệu" của trang System Design
 * hiển thị (markdown + sơ đồ Mermaid). File markdown là NGUỒN DUY NHẤT — app
 * không giữ bản sao nào, sửa file là app tự đúng theo (user chọn để dễ đồng bộ).
 *
 * Đường dẫn cố định, không nhận input từ request → không có rủi ro path
 * traversal. Không cache: 1 file ~30KB, chỉ dev/admin xem, đọc mỗi lần rẻ hơn
 * việc phải nhớ xoá cache khi sửa tài liệu.
 */

export const DATA_FLOW_DOC_PATH = "docs/DATA_FLOW_DIAGRAMS.md";

const GITHUB_BLOB_BASE = "https://github.com/Cuongdo12345/document-papper/blob/main/";

export interface DataFlowDoc {
  title: string;
  /** Đường dẫn repo-relative. */
  path: string;
  /** URL GitHub (xem bản gốc, GitHub cũng vẽ được Mermaid). */
  url: string;
  /** Thời điểm sửa file gần nhất (ISO). */
  updatedAt: string;
  content: string;
}

/** Trả `undefined` khi không tìm thấy repo hoặc file (VD bản deploy không mang theo `docs/`). */
export function getDataFlowDocService(): DataFlowDoc | undefined {
  const repoRoot = findRepoRoot(__dirname);
  if (!repoRoot) return undefined;

  const filePath = path.join(repoRoot, DATA_FLOW_DOC_PATH);
  if (!fs.existsSync(filePath)) return undefined;

  const content = fs.readFileSync(filePath, "utf-8");
  const firstLine = content.split(/\r?\n/, 1)[0] ?? "";

  return {
    title: firstLine.replace(/^#+\s*/, "").trim() || "Luồng dữ liệu",
    path: DATA_FLOW_DOC_PATH,
    url: `${GITHUB_BLOB_BASE}${DATA_FLOW_DOC_PATH}`,
    updatedAt: fs.statSync(filePath).mtime.toISOString(),
    content,
  };
}

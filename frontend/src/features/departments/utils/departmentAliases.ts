/**
 * DEV-130 (đợt 2) — ô "Tên gọi khác trên bảng kê" ở form Khoa/Phòng: người dùng gõ mỗi dòng một
 * tên (hoặc cách nhau dấu phẩy, như cách bảng kê ghi nhiều phòng). Server mới là nơi chuẩn hoá và chống
 * trùng giữa các khoa (`departmentAlias.util.ts` backend); ở đây chỉ tách, gộp khoảng trắng và bỏ trùng
 * cho gọn trước khi gửi.
 */
export const ALIAS_MAX_LENGTH = 100;
export const ALIAS_MAX_COUNT = 100;

export function parseAliasesText(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[\n,]/)) {
    const display = part.normalize("NFC").replace(/\s+/g, " ").trim();
    if (!display) continue;
    const key = display.toLocaleLowerCase("vi");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(display);
  }
  return out;
}

export function formatAliasesText(aliases: readonly string[] | undefined): string {
  return (aliases ?? []).join("\n");
}

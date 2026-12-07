/** Dải dấu thanh/dấu phụ kết hợp (U+0300–U+036F) sau khi tách NFD — dựng bằng mã ký tự để không phụ thuộc cách lưu file. */
const COMBINING_MARKS = new RegExp("[" + String.fromCharCode(0x300) + "-" + String.fromCharCode(0x36f) + "]", "g");

/**
 * [FE-58] Chuẩn hoá chữ để so khớp khi tìm kiếm: bỏ dấu tiếng Việt, đ → d, về chữ thường.
 * "Duyệt tài liệu" → "duyet tai lieu" — gõ "duyet" hay "duyệt" đều ra cùng kết quả.
 */
export function normalizeSearchText(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").replace(/đ/gi, "d").toLowerCase().trim();
}

/** Mọi từ trong `query` (cách nhau bởi khoảng trắng) đều phải xuất hiện trong `haystack`; `query` rỗng → khớp tất cả. */
export function matchesSearch(haystack: string, query: string): boolean {
  const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const target = normalizeSearchText(haystack);
  return tokens.every((token) => target.includes(token));
}

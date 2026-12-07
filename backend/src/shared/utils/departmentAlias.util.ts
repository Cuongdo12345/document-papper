// shared/utils/departmentAlias.util.ts
//
// DEV-130 (đợt 2, 2026-12-04) — "tên gọi khác" của khoa/phòng (`Department.aliases`): các cách
// ghi tên phòng trên bảng kê công nợ của nhà cung cấp ("BNCT", "Lão Học", "Thu Phí"...).
// So khớp KHÔNG phân biệt hoa/thường, bỏ khoảng trắng thừa (DEV-130 mục 3.1). Đây là nơi DUY NHẤT
// định nghĩa cách chuẩn hoá: lưu (form Khoa/Phòng, script seed) và đối chiếu khi đọc bảng kê (đợt 3)
// phải dùng chung để "đã lưu" và "đối chiếu được" luôn khớp nhau.

/** Dạng hiển thị/lưu: Unicode NFC (gõ tiếng Việt kiểu tổ hợp vs dựng sẵn), gộp khoảng trắng, bỏ 2 đầu. Giữ hoa/thường. */
export const normalizeAliasDisplay = (value: string): string =>
  value.normalize("NFC").replace(/\s+/g, " ").trim();

/** Khoá so khớp: dạng hiển thị + chữ thường. Hai tên cùng khoá = cùng một tên. */
export const aliasKey = (value: string): string => normalizeAliasDisplay(value).toLocaleLowerCase("vi");

/** Chuẩn hoá danh sách: bỏ phần tử rỗng, bỏ trùng theo khoá (giữ cách viết xuất hiện đầu tiên). */
export const normalizeAliasList = (values: readonly string[] | undefined | null): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    if (typeof raw !== "string") continue;
    const display = normalizeAliasDisplay(raw);
    if (!display) continue;
    const key = aliasKey(display);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(display);
  }
  return out;
};

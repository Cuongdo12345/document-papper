// shared/utils/vietnameseText.util.ts
//
// DEV-130 (đợt 3) — "gấp" chữ tiếng Việt để so khớp từ khoá không phụ thuộc dấu/hoa thường/dấu câu
// (người ghi bảng kê lúc gõ "Mực", lúc "muc", lúc "Rulô", lúc "Rulo"). Chỉ dùng để SO SÁNH, không dùng để lưu.

const COMBINING_MARKS = new RegExp("[\u0300-\u036f]", "g");
const D_STROKE = new RegExp("\u0111", "gi");

/** "Cạc màn hình, VGA-3050" → "cac man hinh vga 3050": bỏ dấu, đ→d, chữ thường, ký tự lạ → 1 khoảng trắng. */
export const foldVietnamese = (value: string): string =>
  value
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .replace(D_STROKE, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

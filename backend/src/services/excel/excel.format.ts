/* =========================================================================
   ĐỊNH DẠNG FILE EXCEL (xuất + mẫu import) — màu/viền dùng chung để 2 file trông cùng 1 bộ.
========================================================================= */
export const MONEY_FORMAT = "#,##0";
export const DATE_FORMAT = "dd/mm/yyyy";
// Font khai báo rõ: ô chỉ đặt `bold` mà không có tên font bị LibreOffice/Excel bản khác hiện font có chân.
export const BASE_FONT = { name: "Calibri", size: 11 };
export const LANDSCAPE_FIT_WIDTH = { orientation: "landscape" as const, paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
const THIN_GREY = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
export const CELL_BORDER = { top: THIN_GREY, left: THIN_GREY, bottom: THIN_GREY, right: THIN_GREY };
export const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
export const HEADER_FILL = solid("FF1F4E78"); // xanh đậm: cột bắt buộc / tiêu đề bảng
export const OPTIONAL_HEADER_FILL = solid("FF7F7F7F"); // xám: cột không bắt buộc hoặc hệ thống bỏ qua
export const SUMMARY_FILL = solid("FFDDEBF7");
export const TOTAL_FILL = solid("FFFFE699");

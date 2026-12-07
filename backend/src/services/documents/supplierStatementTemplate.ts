// services/documents/supplierStatementTemplate.ts
//
// DEV-130 (đợt 4, 2026-12-04) — file Excel mẫu TRỐNG để phòng KHTH chép bảng kê của nhà cung cấp vào. Đúng khuôn
// `supplierStatementReader.ts` đọc (DEV-130 mục 2): 2 sheet tên cố định, tiêu đề tháng ở dòng 4, tiêu đề cột ở
// dòng 8, dữ liệu từ dòng 9, rồi "Tổng cộng", "Tổng cộng ghi trên PDF", "Chênh lệch". Hướng dẫn để ở sheet RIÊNG:
// nếu ghi ví dụ "THÁNG 05/2026" trong sheet dữ liệu, bộ đọc có thể nhận nhầm làm tháng của bảng kê.
//
// DEV-138 (2026-12-07) — rà lại bố cục: thêm các dòng đầu giống file nhà cung cấp thật (Kính gửi / Địa chỉ / ĐVT),
// đủ dòng trống cho 1 tháng, viền + định dạng ô, ô nhập tổng PDF nổi bật, ô "Khớp / LỆCH" tự báo, thiết lập in,
// sheet hướng dẫn xuống dòng gọn. KHÔNG đặt công thức vào các dòng dữ liệu trống: bộ đọc coi ô công thức là "có dữ
// liệu" nên mọi dòng trống sẽ thành dòng lỗi.

import ExcelJS from "exceljs";
import { Buffer } from "buffer";
import { STATEMENT_SECTIONS } from "../../shared/constants/supplierStatement.constants";

const HEADERS = ["Ngày CT", "Tên phòng", "Diễn giải", "Đvt", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"];
const WIDTHS = [13, 24, 46, 8, 10, 14, 16, 30];
const FIRST_DATA_ROW = 9;
/** Số dòng trống cho từng sheet: bảng kê thật tháng nhiều nhất ~100 dòng VPP/sửa chữa, ~15 dòng linh kiện. */
const BLANK_ROWS = { VPP: 120, LINH_KIEN: 40 } as const;

const FONT = { name: "Calibri", size: 11 };
const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const HEADER_FILL = solid("FF1F4E78");
const SUMMARY_FILL = solid("FFDDEBF7");
const INPUT_FILL = solid("FFFFF2CC"); // vàng nhạt: ô PHẢI tự nhập
const GREY = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const BORDER = { top: GREY, left: GREY, bottom: GREY, right: GREY };
const MONEY = "#,##0";

const INSTRUCTIONS: { text: string; bold?: boolean; size?: number; height: number; color?: string }[] = [
  { text: "CÁCH DÙNG FILE MẪU BẢNG KÊ CÔNG NỢ", bold: true, size: 15, height: 30, color: "FF1F4E78" },
  { text: "1. Mỗi file là 1 tháng, gồm 2 sheet dữ liệu: \"Bảng kê VPP và sửa chữa\" và \"Bảng kê linh kiện\". Không đổi tên sheet, không thêm/bớt cột.", height: 36 },
  { text: "2. Dòng 4 của CẢ 2 sheet: thay MM/YYYY bằng tháng và năm của bảng kê (2 chữ số tháng, 4 chữ số năm), ví dụ \"BẢNG KÊ CÔNG NỢ - THÁNG 05/2026\". Hai sheet phải cùng tháng.", height: 36 },
  { text: "3. Chép mỗi mặt hàng 1 dòng, bắt đầu từ dòng 9 (ô vàng ở cuối sheet là ô phải tự nhập). Không gộp ô. Dòng trống ở giữa được bỏ qua.", height: 36 },
  { text: "4. Muốn thêm dòng: chọn 1 dòng DỮ LIỆU bất kỳ (không chọn dòng \"Tổng cộng\"), chuột phải → Chèn (Insert). Chèn sát dòng \"Tổng cộng\" thì công thức tổng không tính dòng mới.", height: 36 },
  { text: "5. Cột \"Ngày CT\": ngày thật dạng dd/mm/yyyy. Cột \"Số lượng\", \"Đơn giá\", \"Thành tiền\": số thuần, không âm, không gõ chữ \"VND\". Thành tiền lẻ đồng sẽ bị làm tròn.", height: 36 },
  { text: "6. Cột \"Tên phòng\": ghi đúng như trên bảng kê gốc. Nhiều phòng thì cách nhau bằng dấu phẩy (hệ thống chia đều tiền). Tên chưa có trong \"tên gọi khác\" của khoa nào sẽ báo \"chưa gán khoa\" ở bước xem trước, gán tay ở đó.", height: 50 },
  { text: "7. Cột \"Thành tiền\": số lượng × đơn giá, hoặc gõ đúng số trên bản gốc. Công thức (=E9*F9) dùng được, nhưng phải mở và LƯU lại bằng Excel để file có sẵn kết quả.", height: 36 },
  { text: "8. Ô vàng \"Tổng cộng ghi trên PDF\": gõ tay đúng tổng tiền ghi trên bản gốc. Hệ thống chặn lưu nếu tổng các dòng khác số này. Ô \"Chênh lệch\" bên dưới tự báo \"Khớp\" hoặc \"LỆCH\".", height: 36 },
  { text: "9. Sheet không có mặt hàng nào: để trống các dòng và ghi 0 ở \"Tổng cộng ghi trên PDF\".", height: 22 },
  { text: "10. Lưu file dạng .xlsx; tên nên là \"Bang ke cong no Thang MM-YYYY.xlsx\" (hệ thống đối chiếu tháng trong tên file với tiêu đề và cảnh báo nếu lệch).", height: 36 },
];

function addDataSheet(workbook: ExcelJS.Workbook, key: keyof typeof BLANK_ROWS): void {
  const ws = workbook.addWorksheet(STATEMENT_SECTIONS[key], {
    views: [{ state: "frozen", ySplit: 8 }],
    pageSetup: { orientation: "portrait", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "8:8" },
  });
  WIDTHS.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const lastCol = HEADERS.length;

  // Các dòng đầu — giống file nhà cung cấp thật (dòng 1-2: tên + địa chỉ NCC; 4: tiêu đề tháng; 5-6: nơi nhận; 7: đơn vị tiền).
  const note = (cell: ExcelJS.Cell, text: string) => {
    cell.value = text;
    cell.font = { ...FONT, italic: true, color: { argb: "FF7F7F7F" } };
  };
  note(ws.getCell("A1"), "Tên nhà cung cấp");
  note(ws.getCell("A2"), "Địa chỉ nhà cung cấp");
  ws.getCell("A4").value = "BẢNG KÊ CÔNG NỢ - THÁNG MM/YYYY";
  ws.getCell("A4").font = { ...FONT, bold: true, size: 14, color: { argb: "FF1F4E78" } };
  ws.getCell("A4").alignment = { horizontal: "center", vertical: "middle" };
  ws.mergeCells(4, 1, 4, lastCol);
  ws.getRow(4).height = 26;
  ws.getCell("A5").value = "Kính gửi: ";
  ws.getCell("A6").value = "Địa chỉ: ";
  ws.getCell("G7").value = "ĐVT: VNĐ";
  ws.getCell("G7").font = { ...FONT, italic: true };
  ws.getCell("G7").alignment = { horizontal: "right" };

  const header = ws.getRow(8);
  header.height = 28;
  HEADERS.forEach((h, i) => {
    const cell = header.getCell(i + 1);
    cell.value = h;
    cell.font = { ...FONT, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = BORDER;
  });

  const lastDataRow = FIRST_DATA_ROW + BLANK_ROWS[key] - 1;
  const align = ["center", "left", "left", "center", "center", "right", "right", "left"] as const;
  for (let r = FIRST_DATA_ROW; r <= lastDataRow; r++) {
    HEADERS.forEach((_, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.font = FONT;
      cell.border = BORDER;
      cell.alignment = { vertical: "top", horizontal: align[i], wrapText: i === 1 || i === 2 || i === 7 };
    });
    ws.getCell(`A${r}`).numFmt = "dd/mm/yyyy";
    ["F", "G"].forEach((col) => (ws.getCell(`${col}${r}`).numFmt = MONEY));
  }

  // Kiểm tra khi gõ — kiểu cảnh báo (vẫn cho gõ), để file cũ vẫn dùng được.
  const dv = (ws as unknown as { dataValidations: { add: (range: string, rule: object) => void } }).dataValidations;
  dv.add(`A${FIRST_DATA_ROW}:A${lastDataRow}`, {
    type: "date", operator: "between", allowBlank: true,
    formulae: [new Date(Date.UTC(2000, 0, 1)), new Date(Date.UTC(2100, 11, 31))],
    showErrorMessage: true, errorStyle: "warning", errorTitle: "Ngày CT", error: "Nhập ngày dạng dd/mm/yyyy, ví dụ 15/05/2026.",
  });
  dv.add(`E${FIRST_DATA_ROW}:G${lastDataRow}`, {
    type: "decimal", operator: "greaterThanOrEqual", allowBlank: true, formulae: [0],
    showErrorMessage: true, errorStyle: "warning", errorTitle: "Số", error: "Nhập số không âm, không gõ chữ \"VND\".",
  });

  // Dòng tổng (công thức SUM trên chính các dòng dữ liệu) + ô tổng gốc trên PDF + ô báo lệch.
  const totalRow = lastDataRow + 1;
  ws.mergeCells(`A${totalRow}:F${totalRow}`);
  ws.getCell(`A${totalRow}`).value = "Tổng cộng";
  ws.getCell(`G${totalRow}`).value = { formula: `SUM(G${FIRST_DATA_ROW}:G${lastDataRow})`, result: 0 };
  for (let c = 1; c <= lastCol; c++) {
    const cell = ws.getCell(totalRow, c);
    cell.font = { ...FONT, bold: true };
    cell.fill = SUMMARY_FILL;
    cell.border = BORDER;
  }
  ws.getCell(`A${totalRow}`).alignment = { horizontal: "right", vertical: "middle" };
  ws.getCell(`G${totalRow}`).numFmt = MONEY;
  ws.getCell(`G${totalRow}`).alignment = { horizontal: "right", vertical: "middle" };

  const pdfRow = totalRow + 2;
  const diffRow = pdfRow + 1;
  ws.getCell(`A${pdfRow}`).value = "Tổng cộng ghi trên PDF";
  ws.getCell(`A${diffRow}`).value = "Chênh lệch (Excel - PDF)";
  [pdfRow, diffRow].forEach((r) => (ws.getCell(`A${r}`).font = { ...FONT, bold: true }));
  ws.getCell(`G${pdfRow}`).numFmt = MONEY;
  ws.getCell(`G${pdfRow}`).fill = INPUT_FILL; // ô PHẢI tự nhập
  ws.getCell(`G${pdfRow}`).border = BORDER;
  ws.getCell(`G${pdfRow}`).font = { ...FONT, bold: true };
  note(ws.getCell(`H${pdfRow}`), "← gõ tổng tiền ghi trên bản gốc");
  ws.getCell(`G${diffRow}`).value = { formula: `G${totalRow}-G${pdfRow}`, result: 0 };
  ws.getCell(`G${diffRow}`).numFmt = MONEY;
  ws.getCell(`G${diffRow}`).font = { ...FONT, bold: true };
  const verdict = `IF(G${pdfRow}="","Chưa nhập tổng trên PDF",IF(G${diffRow}=0,"Khớp","LỆCH - cần kiểm tra"))`;
  ws.getCell(`H${diffRow}`).value = { formula: verdict, result: "Chưa nhập tổng trên PDF" };
  ws.getCell(`H${diffRow}`).font = { ...FONT, bold: true };
  ws.addConditionalFormatting({
    ref: `H${diffRow}`,
    rules: [
      { type: "expression", priority: 1, formulae: [`H${diffRow}="Khớp"`], style: { font: { color: { argb: "FF00803C" }, bold: true } } },
      { type: "expression", priority: 2, formulae: [`LEFT(H${diffRow},4)="LỆCH"`], style: { font: { color: { argb: "FFC00000" }, bold: true } } },
    ],
  });
}

/** File mẫu trống (2 sheet dữ liệu + 1 sheet hướng dẫn). */
export async function buildSupplierStatementTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  addDataSheet(workbook, "VPP");
  addDataSheet(workbook, "LINH_KIEN");

  const guide = workbook.addWorksheet("Hướng dẫn", {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    properties: { tabColor: { argb: "FF70AD47" } },
  });
  guide.getColumn(1).width = 120;
  INSTRUCTIONS.forEach((line, i) => {
    const row = guide.getRow(i + 1);
    row.height = line.height;
    const cell = row.getCell(1);
    cell.value = line.text;
    cell.font = { ...FONT, bold: line.bold, size: line.size ?? FONT.size, color: line.color ? { argb: line.color } : undefined };
    cell.alignment = { vertical: "middle", wrapText: true };
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export const SUPPLIER_STATEMENT_TEMPLATE_FILE_NAME = "Mau bang ke cong no.xlsx";

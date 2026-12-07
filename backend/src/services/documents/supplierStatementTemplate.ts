// services/documents/supplierStatementTemplate.ts
//
// DEV-130 (đợt 4, 2026-12-04) — file Excel mẫu TRỐNG để phòng KHTH chép bảng kê của nhà cung cấp vào. Đúng khuôn
// `supplierStatementReader.ts` đọc (DEV-130 mục 2): 2 sheet tên cố định, tiêu đề tháng ở dòng 4, tiêu đề cột ở
// dòng 8, dữ liệu từ dòng 9, rồi "Tổng cộng", "Tổng cộng ghi trên PDF", "Chênh lệch". Hướng dẫn để ở sheet RIÊNG:
// nếu ghi ví dụ "THÁNG 05/2026" trong sheet dữ liệu, bộ đọc có thể nhận nhầm làm tháng của bảng kê.

import ExcelJS from "exceljs";
import { Buffer } from "buffer";
import { STATEMENT_SECTIONS } from "../../shared/constants/supplierStatement.constants";

const HEADERS = ["Ngày CT", "Tên phòng", "Diễn giải", "Đvt", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"];
const WIDTHS = [12, 22, 45, 8, 10, 14, 16, 22];
const FIRST_DATA_ROW = 9;
const BLANK_ROWS = 40;

const INSTRUCTIONS = [
  "Cách dùng file mẫu bảng kê công nợ",
  "",
  "1. Mỗi file là 1 tháng, gồm 2 sheet: \"Bảng kê VPP và sửa chữa\" và \"Bảng kê linh kiện\". Không đổi tên sheet.",
  "2. Ở dòng 4 của CẢ 2 sheet, thay MM/YYYY bằng tháng và năm của bảng kê (2 chữ số tháng, 4 chữ số năm).",
  "3. Chép mỗi mặt hàng 1 dòng, bắt đầu từ dòng 9. Không gộp ô. Thiếu dòng thì chèn thêm dòng phía trên dòng \"Tổng cộng\".",
  "4. Cột \"Tên phòng\": ghi đúng như trên bảng kê gốc. Nhiều phòng thì cách nhau bằng dấu phẩy (hệ thống chia đều tiền).",
  "5. Cột \"Thành tiền\": số lượng × đơn giá, hoặc gõ đúng số trên bản gốc.",
  "6. Dòng \"Tổng cộng ghi trên PDF\": gõ tay đúng tổng tiền ghi trên bản gốc. Hệ thống chặn lưu nếu tổng các dòng khác số này.",
  "7. Sheet không có mặt hàng nào thì để trống các dòng và ghi 0 ở \"Tổng cộng ghi trên PDF\".",
  "8. Lưu file dạng .xlsx, tên nên là \"Bang ke cong no Thang MM-YYYY.xlsx\".",
];

function addDataSheet(workbook: ExcelJS.Workbook, name: string): void {
  const ws = workbook.addWorksheet(name);
  WIDTHS.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  ws.getCell("A1").value = "Tên nhà cung cấp";
  ws.getCell("A2").value = "Địa chỉ";
  ws.getCell("A4").value = "BẢNG KÊ CÔNG NỢ - THÁNG MM/YYYY";
  ws.getCell("A4").font = { bold: true, size: 14 };
  ws.getCell("A5").value = "Kính gửi: ";

  const header = ws.getRow(8);
  HEADERS.forEach((h, i) => {
    const cell = header.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
  });

  const lastDataRow = FIRST_DATA_ROW + BLANK_ROWS - 1;
  for (let r = FIRST_DATA_ROW; r <= lastDataRow; r++) {
    ws.getCell(`A${r}`).numFmt = "dd/mm/yyyy";
    ["E", "F", "G"].forEach((col) => (ws.getCell(`${col}${r}`).numFmt = "#,##0"));
  }

  const totalRow = lastDataRow + 1;
  ws.mergeCells(`A${totalRow}:F${totalRow}`);
  ws.getCell(`A${totalRow}`).value = "Tổng cộng";
  ws.getCell(`A${totalRow}`).font = { bold: true };
  ws.getCell(`G${totalRow}`).value = { formula: `SUM(G${FIRST_DATA_ROW}:G${lastDataRow})`, result: 0 };
  ws.getCell(`G${totalRow}`).numFmt = "#,##0";
  ws.getCell(`G${totalRow}`).font = { bold: true };

  const pdfRow = totalRow + 2;
  ws.getCell(`A${pdfRow}`).value = "Tổng cộng ghi trên PDF";
  ws.getCell(`G${pdfRow}`).numFmt = "#,##0";
  ws.getCell(`A${pdfRow + 1}`).value = "Chênh lệch (Excel - PDF)";
  ws.getCell(`G${pdfRow + 1}`).value = { formula: `G${totalRow}-G${pdfRow}`, result: 0 };
  ws.getCell(`G${pdfRow + 1}`).numFmt = "#,##0";

  ws.views = [{ state: "frozen", ySplit: 8 }];
}

/** File mẫu trống (2 sheet dữ liệu + 1 sheet hướng dẫn). */
export async function buildSupplierStatementTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  addDataSheet(workbook, STATEMENT_SECTIONS.VPP);
  addDataSheet(workbook, STATEMENT_SECTIONS.LINH_KIEN);

  const guide = workbook.addWorksheet("Hướng dẫn");
  guide.getColumn(1).width = 120;
  INSTRUCTIONS.forEach((line, i) => {
    const cell = guide.getCell(`A${i + 1}`);
    cell.value = line;
    if (i === 0) cell.font = { bold: true, size: 13 };
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export const SUPPLIER_STATEMENT_TEMPLATE_FILE_NAME = "Mau bang ke cong no.xlsx";

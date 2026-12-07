// Dựng file Excel bảng kê mẫu (đúng khuôn mẫu 2 sheet của DEV-130 mục 2) cho test đợt 3 và đợt 4.
import ExcelJS from "exceljs";
import { Buffer } from "buffer";

export interface TestRow {
  date: Date | string | number | null;
  dept: string;
  desc: string;
  unit?: string;
  qty: number | string | null;
  price: number | string | null;
  /** undefined = công thức `E×F` có kết quả đã lưu; "noResult" = công thức chưa có kết quả; số = nhập tay. */
  amount?: number | "noResult" | string | null;
  note?: string;
}

export interface TestSheet {
  name: string;
  title?: string | null;
  rows: TestRow[];
  pdfTotal?: number | string | null;
  /** Bỏ qua dòng "Tổng cộng" (kiểm lỗi sai mẫu). */
  omitTotalRow?: boolean;
  headers?: string[];
}

export const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

const DEFAULT_HEADERS = ["Ngày CT", "Tên phòng", "Diễn giải", "Đvt", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"];

export async function buildStatementWorkbook(sheets: TestSheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name);
    ws.getCell("A1").value = "Công Ty TNHH TMDV Công Nghệ Kỹ Thuật Cường Thịnh";
    ws.getCell("A2").value = "ĐC: 117B/17 Hoàng Văn Thụ, Nha Trang";
    if (sheet.title !== null) ws.getCell("A4").value = sheet.title ?? "BẢNG KÊ CÔNG NỢ - THÁNG 05/2026";
    ws.getCell("A5").value = "Kính gửi: BV Y HỌC CỔ TRUYỀN VÀ PHỤC HỒI CHỨC NĂNG KH";
    (sheet.headers ?? DEFAULT_HEADERS).forEach((h, i) => (ws.getRow(8).getCell(i + 1).value = h));

    let r = 9;
    for (const row of sheet.rows) {
      const wsRow = ws.getRow(r);
      wsRow.getCell(1).value = row.date as ExcelJS.CellValue;
      wsRow.getCell(2).value = row.dept;
      wsRow.getCell(3).value = row.desc;
      wsRow.getCell(4).value = row.unit ?? "cái";
      wsRow.getCell(5).value = row.qty;
      wsRow.getCell(6).value = row.price;
      if (row.amount === undefined) {
        const q = typeof row.qty === "number" ? row.qty : 0;
        const p = typeof row.price === "number" ? row.price : 0;
        wsRow.getCell(7).value = { formula: `E${r}*F${r}`, result: q * p };
      } else if (row.amount === "noResult") {
        wsRow.getCell(7).value = { formula: `E${r}*F${r}` } as ExcelJS.CellFormulaValue;
      } else {
        wsRow.getCell(7).value = row.amount;
      }
      if (row.note) wsRow.getCell(8).value = row.note;
      r++;
    }
    if (!sheet.omitTotalRow) {
      ws.mergeCells(`A${r}:F${r}`);
      ws.getCell(`A${r}`).value = "Tổng cộng";
      ws.getCell(`G${r}`).value = { formula: `SUM(G9:G${r - 1})`, result: 0 };
    }
    r += 2;
    ws.getCell(`A${r}`).value = "Tổng cộng ghi trên PDF";
    if (sheet.pdfTotal !== null) ws.getCell(`G${r}`).value = sheet.pdfTotal as ExcelJS.CellValue;
    ws.getCell(`A${r + 1}`).value = "Chênh lệch (Excel - PDF)";
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const VPP = "Bảng kê VPP và sửa chữa";
export const LINH_KIEN = "Bảng kê linh kiện";

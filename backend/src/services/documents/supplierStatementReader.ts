// services/documents/supplierStatementReader.ts
//
// DEV-130 (đợt 3, 2026-12-04) — đọc file Excel bảng kê công nợ (mẫu 2 sheet, DEV-130 mục 2) thành dữ liệu
// thô. CHỈ đọc và kiểm kiểu ô; KHÔNG đối chiếu khoa, KHÔNG phân nhóm (việc của supplierStatementPreview).
//
// Đọc không phụ thuộc số dòng cố định: tìm dòng tiêu đề cột có ô A = "Ngày CT"; đọc đến dòng bắt đầu bằng
// "Tổng cộng"; lấy dòng "Tổng cộng ghi trên PDF" làm tổng gốc. Tháng/năm lấy từ tiêu đề "BẢNG KÊ CÔNG NỢ -
// THÁNG MM/YYYY", đối chiếu tên file.

import ExcelJS from "exceljs";
import { Buffer } from "buffer";
import {
  STATEMENT_SECTIONS,
  STATEMENT_SECTION_KEYS,
  type StatementSectionKey,
} from "../../shared/constants/supplierStatement.constants";
import { foldVietnamese } from "../../shared/utils/vietnameseText.util";

export interface StatementIssue {
  level: "error" | "warning";
  /** Phần (sheet) liên quan; bỏ trống = lỗi của cả file. */
  section?: StatementSectionKey;
  /** Số hàng trong sheet (từ 1) nếu lỗi gắn với 1 dòng. */
  rowNumber?: number;
  message: string;
}

export interface RawStatementRow {
  rowNumber: number;
  date: Date | null;
  rawDepartment: string;
  description: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  /** null = không đọc được số hợp lệ. */
  amount: number | null;
  note: string;
  /** Lỗi chặn lưu ở dòng này (đọc ô). */
  errors: string[];
  /** Cảnh báo đọc ô (VD thành tiền lẻ đồng đã làm tròn, công thức chưa có kết quả). */
  warnings: string[];
}

export interface RawStatementSection {
  key: StatementSectionKey;
  sheetName: string;
  rows: RawStatementRow[];
  /** "Tổng cộng ghi trên PDF"; null = không có/không đọc được (đã có lỗi trong `issues`). */
  totalOriginal: number | null;
}

export interface RawStatement {
  year: number | null;
  month: number | null;
  sections: RawStatementSection[];
  issues: StatementIssue[];
}

/* ------------------------------------------------------------------ */

const COLUMN = { date: 1, department: 2, description: 3, unit: 4, quantity: 5, unitPrice: 6, amount: 7, note: 8 } as const;
const HEADER_SCAN_ROWS = 30;
/** Tiêu đề cột bắt buộc theo thứ tự cột A→G (cột H "Ghi chú" không bắt buộc). */
const REQUIRED_HEADERS = ["ngay ct", "ten phong", "dien giai", "dvt", "so luong", "don gia", "thanh tien"];

type CellRead = { kind: "empty" } | { kind: "noResult" } | { kind: "value"; value: string | number | boolean | Date };

const readCell = (cell: ExcelJS.Cell): CellRead => {
  const raw = cell.value as unknown;
  if (raw === null || raw === undefined || raw === "") return { kind: "empty" };
  if (raw instanceof Date) return { kind: "value", value: raw };
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if ("formula" in obj || "sharedFormula" in obj) {
      const result = obj.result;
      if (result === undefined || result === null) return { kind: "noResult" };
      if (typeof result === "object" && !(result instanceof Date)) return { kind: "noResult" }; // lỗi công thức (#REF!...)
      return { kind: "value", value: result as string | number | boolean | Date };
    }
    if (Array.isArray(obj.richText)) {
      const text = (obj.richText as Array<{ text: string }>).map((t) => t.text).join("");
      return text === "" ? { kind: "empty" } : { kind: "value", value: text };
    }
    if (typeof obj.text === "string") return { kind: "value", value: obj.text }; // siêu liên kết
    return { kind: "noResult" };
  }
  return { kind: "value", value: raw as string | number | boolean };
};

const readText = (cell: ExcelJS.Cell): string => {
  const read = readCell(cell);
  if (read.kind !== "value") return "";
  const { value } = read;
  return typeof value === "string" ? value.normalize("NFC").replace(/\s+/g, " ").trim() : String(value);
};

type NumberParse = { ok: true; value: number | null } | { ok: false };

/** Số Excel, hoặc chuỗi số kiểu Việt ("1.200.000", "1,5"). Ô trống → null (hợp lệ). Khác → không đọc được. */
const parseNumberValue = (read: CellRead): NumberParse => {
  if (read.kind === "empty") return { ok: true, value: null };
  if (read.kind === "noResult") return { ok: false };
  const { value } = read;
  if (typeof value === "number") return Number.isFinite(value) ? { ok: true, value } : { ok: false };
  if (typeof value !== "string") return { ok: false };
  const text = value.trim().replace(/\s+/g, "");
  if (text === "") return { ok: true, value: null };
  if (/^-?\d+$/.test(text)) return { ok: true, value: Number(text) };
  if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) return { ok: true, value: Number(text.replace(/\./g, "")) };
  if (/^-?\d+,\d+$/.test(text)) return { ok: true, value: Number(text.replace(",", ".")) };
  return { ok: false };
};

/** Ngày UTC 00:00 (Excel lưu ngày không có múi giờ; dùng thành phần UTC để không lệch ngày theo máy chủ). */
const utcDate = (y: number, m: number, d: number): Date | null => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
};

const parseDateValue = (read: CellRead): Date | null => {
  if (read.kind !== "value") return null;
  const { value } = read;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return utcDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value === "number") {
    // Số thứ tự ngày Excel (ô chưa định dạng ngày): 1900-date-system, 25569 = 1970-01-01.
    if (value < 20000 || value > 80000) return null;
    const date = new Date(Math.round((value - 25569) * 86400000));
    return utcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) return utcDate(Number(m[3]), Number(m[2]), Number(m[1]));
  }
  return null;
};

const findSheet = (workbook: ExcelJS.Workbook, sheetName: string): ExcelJS.Worksheet | undefined => {
  const wanted = foldVietnamese(sheetName);
  return workbook.worksheets.find((ws) => foldVietnamese(ws.name) === wanted);
};

const TITLE_PATTERN = /TH[ÁA]NG\s*(\d{1,2})\s*\/\s*(\d{4})/i;

const findTitleMonth = (sheet: ExcelJS.Worksheet): { month: number; year: number } | null => {
  for (let r = 1; r < HEADER_SCAN_ROWS; r++) {
    const m = readText(sheet.getRow(r).getCell(1)).normalize("NFC").match(TITLE_PATTERN);
    if (m) {
      const month = Number(m[1]);
      const year = Number(m[2]);
      if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) return { month, year };
    }
  }
  return null;
};

const findHeaderRow = (sheet: ExcelJS.Worksheet): number | null => {
  for (let r = 1; r <= HEADER_SCAN_ROWS; r++) {
    if (foldVietnamese(readText(sheet.getRow(r).getCell(COLUMN.date))) === "ngay ct") return r;
  }
  return null;
};

const rowIsBlank = (row: ExcelJS.Row): boolean => {
  for (let c = COLUMN.date; c <= COLUMN.amount; c++) if (readCell(row.getCell(c)).kind !== "empty") return false;
  return true;
};

const readRow = (row: ExcelJS.Row, rowNumber: number): RawStatementRow => {
  const errors: string[] = [];
  const warnings: string[] = [];

  const dateRead = readCell(row.getCell(COLUMN.date));
  const date = parseDateValue(dateRead);
  if (!date) {
    errors.push(dateRead.kind === "empty" ? "Thiếu ngày chứng từ" : "Ngày chứng từ sai dạng (cần ngày/tháng/năm)");
  }

  const description = readText(row.getCell(COLUMN.description));
  if (!description) errors.push("Thiếu diễn giải");

  const readNumber = (column: number, label: string, allowFormulaFallback = false) => {
    const read = readCell(row.getCell(column));
    const parsed = parseNumberValue(read);
    if (!parsed.ok) {
      if (read.kind === "noResult" && allowFormulaFallback) return { value: null as number | null, noResult: true };
      errors.push(`${label} không phải số`);
      return { value: null as number | null, noResult: false };
    }
    if (parsed.value !== null && parsed.value < 0) errors.push(`${label} không được âm`);
    return { value: parsed.value, noResult: false };
  };

  const quantity = readNumber(COLUMN.quantity, "Số lượng").value;
  const unitPrice = readNumber(COLUMN.unitPrice, "Đơn giá").value;
  const amountRead = readNumber(COLUMN.amount, "Thành tiền", true);

  let amount = amountRead.value;
  if (amountRead.noResult) {
    // Công thức chưa có kết quả đã lưu (file do công cụ khác ghi ra): suy từ số lượng × đơn giá.
    if (quantity !== null && unitPrice !== null) {
      amount = quantity * unitPrice;
      warnings.push("Thành tiền là công thức chưa có kết quả trong file, đã tính bằng số lượng × đơn giá");
    } else {
      errors.push("Thành tiền là công thức chưa có kết quả và thiếu số lượng/đơn giá để tính");
    }
  } else if (amount === null && !errors.some((e) => e.startsWith("Thành tiền"))) {
    errors.push("Thiếu thành tiền");
  }
  if (amount !== null && amount >= 0 && !Number.isInteger(amount)) {
    const rounded = Math.round(amount);
    warnings.push(`Thành tiền lẻ đồng (${amount}), đã làm tròn thành ${rounded}`);
    amount = rounded;
  }

  return {
    rowNumber,
    date,
    rawDepartment: readText(row.getCell(COLUMN.department)),
    description,
    unit: readText(row.getCell(COLUMN.unit)),
    quantity,
    unitPrice,
    amount,
    note: readText(row.getCell(COLUMN.note)),
    errors,
    warnings,
  };
};

const readSection = (
  sheet: ExcelJS.Worksheet,
  key: StatementSectionKey,
  issues: StatementIssue[],
): RawStatementSection | null => {
  const headerRow = findHeaderRow(sheet);
  if (!headerRow) {
    issues.push({ level: "error", section: key, message: `Sheet "${sheet.name}" sai mẫu: không thấy dòng tiêu đề cột (ô A "Ngày CT")` });
    return null;
  }
  const headerCells = REQUIRED_HEADERS.map((_, i) => foldVietnamese(readText(sheet.getRow(headerRow).getCell(i + 1))));
  const missing = REQUIRED_HEADERS.filter((expected, i) => headerCells[i] !== expected);
  if (missing.length) {
    issues.push({
      level: "error",
      section: key,
      message: `Sheet "${sheet.name}" sai mẫu: tiêu đề cột A→G phải là Ngày CT, Tên phòng, Diễn giải, Đvt, Số lượng, Đơn giá, Thành tiền`,
    });
    return null;
  }

  const rows: RawStatementRow[] = [];
  let totalRow: number | null = null;
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    if (foldVietnamese(readText(row.getCell(COLUMN.date))).startsWith("tong cong")) {
      totalRow = r;
      break;
    }
    if (rowIsBlank(row)) continue;
    rows.push(readRow(row, r));
  }
  if (totalRow === null) {
    issues.push({ level: "error", section: key, message: `Sheet "${sheet.name}" sai mẫu: không thấy dòng "Tổng cộng" sau các dòng dữ liệu` });
    return { key, sheetName: sheet.name, rows, totalOriginal: null };
  }

  let totalOriginal: number | null = null;
  for (let r = totalRow + 1; r <= sheet.rowCount; r++) {
    const label = foldVietnamese(readText(sheet.getRow(r).getCell(COLUMN.date)));
    if (label.startsWith("tong cong") && label.includes("pdf")) {
      const parsed = parseNumberValue(readCell(sheet.getRow(r).getCell(COLUMN.amount)));
      if (parsed.ok && parsed.value !== null && Number.isInteger(parsed.value) && parsed.value >= 0) totalOriginal = parsed.value;
      break;
    }
  }
  if (totalOriginal === null) {
    issues.push({
      level: "error",
      section: key,
      message: `Sheet "${sheet.name}": thiếu hoặc không đọc được số ở dòng "Tổng cộng ghi trên PDF" (cột Thành tiền)`,
    });
  }
  return { key, sheetName: sheet.name, rows, totalOriginal };
};

export async function readSupplierStatementWorkbook(fileBuffer: Buffer, fileName: string): Promise<RawStatement> {
  const issues: StatementIssue[] = [];
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(fileBuffer as any);
  } catch {
    return { year: null, month: null, sections: [], issues: [{ level: "error", message: "Không đọc được file: cần file Excel .xlsx hợp lệ" }] };
  }

  const sections: RawStatementSection[] = [];
  const titles = new Map<StatementSectionKey, { month: number; year: number } | null>();
  for (const key of STATEMENT_SECTION_KEYS) {
    const sheet = findSheet(workbook, STATEMENT_SECTIONS[key]);
    if (!sheet) {
      issues.push({ level: "error", section: key, message: `Thiếu sheet "${STATEMENT_SECTIONS[key]}"` });
      continue;
    }
    titles.set(key, findTitleMonth(sheet));
    const section = readSection(sheet, key, issues);
    if (section) sections.push(section);
  }

  // Tháng/năm: lấy từ tiêu đề; 2 sheet phải cùng tháng.
  const found = [...titles.values()].filter((t): t is { month: number; year: number } => t !== null);
  let month: number | null = null;
  let year: number | null = null;
  if (found.length === 0) {
    if (titles.size > 0) issues.push({ level: "error", message: 'Không đọc được tháng/năm: cần dòng tiêu đề "BẢNG KÊ CÔNG NỢ - THÁNG MM/YYYY"' });
  } else if (found.some((t) => t.month !== found[0].month || t.year !== found[0].year)) {
    issues.push({ level: "error", message: "Hai sheet ghi tháng/năm khác nhau trong tiêu đề" });
  } else if (found.length < titles.size) {
    issues.push({ level: "error", message: 'Một sheet không có dòng tiêu đề "BẢNG KÊ CÔNG NỢ - THÁNG MM/YYYY"' });
  } else {
    ({ month, year } = found[0]);
  }

  // Đối chiếu tên file (chỉ cảnh báo: tiêu đề trong file là nguồn chính).
  if (month !== null && year !== null) {
    const fromName = fileName.match(/(\d{1,2})\s*[-_.\/]\s*(\d{4})/);
    if (fromName && (Number(fromName[1]) !== month || Number(fromName[2]) !== year)) {
      issues.push({
        level: "warning",
        message: `Tên file ghi tháng ${fromName[1]}/${fromName[2]} nhưng tiêu đề trong file là tháng ${String(month).padStart(2, "0")}/${year} (lấy theo tiêu đề)`,
      });
    }
  }

  return { year, month, sections, issues };
}

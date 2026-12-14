import ApiError from "../errors/ApiError";
import { toVnDateKey } from "./paperDate.util";

/**
 * Ngày trong Excel là NGÀY LỊCH (không có múi giờ). Mọi dạng ô (Date, số serial, chuỗi dd/mm/yyyy) được đưa về cùng một thời
 * điểm: 00:00 UTC của ngày đó = 07:00 giờ Việt Nam (cùng quy ước giấy DEV-133). DEV-150 (L3-02): trước đây số serial đổi bằng
 * `new Date(1899, 11, 30)` (giờ địa phương) nên lệch ngày vì múi giờ VN năm 1899 là +7:06:30; chuỗi "5/9/2026" và "05/09/2026"
 * cho hai giờ khác nhau.
 */
const calendarDay = (year: number, month: number, day: number): Date | null => {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d : null;
};

/** Số serial Excel (ngày, phần thập phân là giờ — bỏ) → 00:00 UTC của ngày đó; `null` nếu không hợp lệ. */
const fromExcelSerial = (serial: number): Date | null => {
  if (!Number.isFinite(serial)) return null;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000);
  return isNaN(d.getTime()) ? null : d;
};

/** Ô kiểu ngày: exceljs trả `Date` ở UTC nên lấy thành phần UTC; chuỗi/ngày khác lấy NGÀY theo giờ VN của thời điểm đó. */
const fromDateCell = (value: Date): Date | null => {
  if (isNaN(value.getTime())) return null;
  return calendarDay(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
};

/** "dd/mm/yyyy" (cho phép thiếu số 0 ở ngày/tháng); `undefined` nếu không có dạng dd/mm/yyyy, `null` nếu có dạng nhưng ngày không có thật. */
const fromSlashString = (value: string): Date | null | undefined => {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(value);
  if (!m) return undefined;
  return calendarDay(Number(m[3]), Number(m[2]), Number(m[1]));
};

/** Chuỗi khác dd/mm/yyyy (vd ISO "2026-09-05"): lấy ngày theo giờ VN. */
const fromOtherString = (value: string): Date | null => {
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) return null;
  const [y, m, d] = toVnDateKey(parsed).split("-").map(Number);
  return calendarDay(y, m, d);
};

/**
 * Hàm dùng chung format định dạng ngày dùng chung khi import excel.
 *
 * GIỮ NGUYÊN hành vi lenient (không throw, fallback về `new Date()`) — đây
 * là quyết định có chủ đích để không phá vỡ các nơi khác trong codebase có
 * thể đang phụ thuộc vào hành vi "luôn trả về 1 Date hợp lệ" của hàm này.
 *
 * Dùng `parseExcelDateStrict` (bên dưới) cho luồng IMPORT — nơi 1 ngày sai
 * định dạng nên được báo lỗi ngay cho người nhập liệu thay vì âm thầm trở
 * thành "hôm nay" (Sửa #7, DOCUMENT_ERROR_ANALYSIS.md).
 */
export function parseExcelDate(value: any): Date {
  if (!value) return new Date();
  if (value instanceof Date) return fromDateCell(value) ?? new Date();
  if (typeof value === "number") return fromExcelSerial(value) ?? new Date();
  if (typeof value === "string") {
    const slash = fromSlashString(value);
    if (slash) return slash;
    if (slash === undefined) {
      const other = fromOtherString(value);
      if (other) return other;
    }
  }
  return new Date();
}

/**
 * Biến thể STRICT cho luồng import — throw `ApiError.badRequest` khi
 * `value` không parse được thành ngày hợp lệ, thay vì âm thầm trả về
 * `new Date()` (thời điểm hiện tại). Dùng hàm này ở bất kỳ đâu đang xử lý
 * dữ liệu Excel do người dùng nhập tay (rủi ro sai format cao).
 *
 * `fieldLabel` dùng để message lỗi chỉ rõ ngày nào/dòng nào sai (caller nên
 * truyền tên cột + số dòng, ví dụ `"Ngày kiểm tra (dòng 5)"`).
 */
export function parseExcelDateStrict(value: any, fieldLabel = "Ngày"): Date {
  if (value === undefined || value === null || value === "") {
    throw ApiError.badRequest(`${fieldLabel} không được để trống`);
  }

  if (value instanceof Date) {
    const parsed = fromDateCell(value);
    if (!parsed) throw ApiError.badRequest(`${fieldLabel} không hợp lệ`);
    return parsed;
  }

  if (typeof value === "number") {
    const parsed = fromExcelSerial(value);
    if (!parsed) throw ApiError.badRequest(`${fieldLabel} không hợp lệ (serial date: ${value})`);
    return parsed;
  }

  if (typeof value === "string") {
    const slash = fromSlashString(value);
    if (slash) return slash;
    if (slash === null) throw ApiError.badRequest(`${fieldLabel} không có thật: "${value}" (cần dd/mm/yyyy)`);

    const other = fromOtherString(value);
    if (other) return other;

    throw ApiError.badRequest(`${fieldLabel} sai định dạng: "${value}" (cần dd/mm/yyyy)`);
  }

  throw ApiError.badRequest(`${fieldLabel} có kiểu dữ liệu không hỗ trợ: ${typeof value}`);
}

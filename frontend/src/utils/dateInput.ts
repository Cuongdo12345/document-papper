/**
 * Hàm thuần cho `components/shared/DateInput` — đổi qua lại giữa chuỗi ISO `yyyy-mm-dd`
 * (giá trị API/state) và chuỗi hiển thị `dd/mm/yyyy` (người dùng gõ).
 * Ô `<input type="date">` gốc KHÔNG ép được định dạng (trình duyệt tự theo ngôn ngữ hệ điều hành,
 * VD `mm/dd/yyyy`) nên phải tự xử lý chuỗi.
 */

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DISPLAY_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

function isRealDate(year: number, month: number, day: number): boolean {
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** `2026-01-05` → `05/01/2026`. Chuỗi rỗng hoặc không phải ngày thật → `""`. */
export function isoToDisplay(iso: string): string {
  const m = ISO_RE.exec(iso);
  if (!m || !isRealDate(Number(m[1]), Number(m[2]), Number(m[3]))) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** `05/01/2026` → `2026-01-05`. Chưa gõ đủ hoặc không phải ngày thật (VD 31/02/2026) → `null`. */
export function displayToIso(text: string): string | null {
  const m = DISPLAY_RE.exec(text);
  if (!m || !isRealDate(Number(m[3]), Number(m[2]), Number(m[1]))) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Mặt nạ khi gõ: chỉ giữ chữ số (tối đa 8) và tự chèn `/` sau ngày, sau tháng.
 * Dán chuỗi ISO (`2026-01-05`) thì đổi sang `05/01/2026`.
 */
export function maskDateText(raw: string): string {
  const pasted = isoToDisplay(raw.trim());
  if (pasted) return pasted;
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  let out = digits.slice(0, 2);
  if (digits.length > 2) out += `/${digits.slice(2, 4)}`;
  if (digits.length > 4) out += `/${digits.slice(4)}`;
  return out;
}

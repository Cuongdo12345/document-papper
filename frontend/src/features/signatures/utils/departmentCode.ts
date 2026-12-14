/**
 * [DEV-150/FE-76, F3-02] Chuẩn hoá mã khoa/phòng như backend (`isPrintedAsKhth`): bỏ khoảng trắng + in hoa.
 * Mã khoa trong DB có thể là "PKHTH - VTTBYT" (có khoảng trắng) trong khi code so sánh là "PKHTH-VTTBYT".
 */
export const normalizeDepartmentCode = (code: string | null | undefined): string => (code ?? "").replace(/\s+/g, "").toUpperCase();

/** Mã (đã chuẩn hoá) in ở ô "Phòng KHTH-VTTBYT" — khớp `DEPARTMENT_CODES_PRINTED_AS_KHTH` của backend. */
export const KHTH_DEPARTMENT_CODES = ["PKHTH-VTTBYT", "CNTT"] as const;

/** Tìm khoa/phòng KHTH trong danh sách, ưu tiên theo thứ tự `KHTH_DEPARTMENT_CODES` (Phòng KHTH-VTTBYT trước CNTT). */
export function findKhthDepartment<T extends { code?: string | null }>(departments: readonly T[]): T | undefined {
  for (const code of KHTH_DEPARTMENT_CODES) {
    const found = departments.find((d) => normalizeDepartmentCode(d.code) === code);
    if (found) return found;
  }
  return undefined;
}

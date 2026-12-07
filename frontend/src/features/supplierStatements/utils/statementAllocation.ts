/**
 * FE-52 — xem trước cách chia tiền khi chọn nhiều khoa. CÙNG quy tắc backend
 * `backend/src/services/documents/supplierStatementRules.ts#splitAmountEvenly` (DEV-130 mục 3.2): chia đến đồng,
 * phần lẻ cộng vào khoa ĐẦU TIÊN, tổng luôn bằng thành tiền. Chỉ để hiển thị — số lưu thật do backend tính.
 */
export function splitAmountPreview(amount: number, parts: number): number[] {
  if (parts <= 0) return [];
  const base = Math.floor(amount / parts);
  const shares = Array<number>(parts).fill(base);
  shares[0] += amount - base * parts;
  return shares;
}

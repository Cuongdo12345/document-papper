// services/assets/assetValidation.helper.ts
//
// DEV-152 (L5-11) — quy tắc giá trị hợp lý của tài sản, dùng chung cho DTO (tạo), service (sửa) và nhập Excel.
// Không import model/service nào để DTO và test mock model không bị kéo theo.

/** Trần giá mua (1.000 tỷ đồng) — chặn gõ nhầm thừa số 0. */
export const ASSET_MAX_PRICE = 1_000_000_000_000;

/** Ngày không ở tương lai (chừa 1 ngày bù lệch múi giờ). */
export const isNotFutureDate = (d: Date | null | undefined): boolean => !d || d.getTime() <= Date.now() + 24 * 60 * 60 * 1000;

/**
 * Kiểm chéo ngày mua / hạn bảo hành. Trả về câu lỗi tiếng Việt, hoặc `undefined` nếu hợp lệ.
 * - `purchaseDate` không ở tương lai.
 * - `warrantyExpiredAt` không trước `purchaseDate`.
 */
export const assertAssetDatesCoherent = (
  purchaseDate: Date | null | undefined,
  warrantyExpiredAt: Date | null | undefined,
): string | undefined => {
  if (!isNotFutureDate(purchaseDate)) return "Ngày mua không được ở tương lai";
  if (purchaseDate && warrantyExpiredAt && warrantyExpiredAt.getTime() < purchaseDate.getTime()) {
    return "Hạn bảo hành không được trước ngày mua";
  }
  return undefined;
};

/**
 * assets.constants.ts — whitelist field cho phép sửa ở Asset/AssetCategory.
 *
 * Cùng pattern phòng thủ 2 lớp đã dùng ở `documents.constants.ts`
 * (DOCUMENT_UPDATE_WHITELIST) và `rbac.constants.ts`: lớp 1 là DTO
 * (`assets.dto.ts`, Zod tự strip field lạ), lớp 2 là whitelist Ở TẦNG
 * SERVICE này — đảm bảo dù route lỡ gắn sai DTO/thiếu validate ở 1 điểm
 * nào đó trong tương lai, service vẫn tự chặn field ngoài whitelist.
 *
 * QUAN TRỌNG: `status`, `assignedTo`, `department` CỐ TÌNH KHÔNG có trong
 * ASSET_UPDATE_WHITELIST — đây là các field thay đổi vòng đời tài sản,
 * phải đi qua service/route riêng (cấp phát, thu hồi, thanh lý — Giai đoạn
 * 2) để đảm bảo ghi lại lịch sử luân chuyển và validate điều kiện chuyển
 * trạng thái, không cho phép PATCH thẳng qua update thông thường.
 *
 * DEV-010/IMP-014 (H-07=SEC-35=RV06-01, 2026-09-01): ĐÃ BỎ `isActive` khỏi
 * whitelist này — cùng lý do với `status`. `isActive` là field soft-delete,
 * trước đây cho phép user chỉ có `IT_ASSET_UPDATE` / `MEDICAL_ASSET_UPDATE` (không cần quyền xoá)
 * tự đặt `isActive:false` qua `PUT/PATCH /assets/:id`, bỏ qua HOÀN TOÀN
 * guard "không xoá asset đang IN_USE/UNDER_MAINTENANCE" và audit trail
 * `deletedAt`/`deletedBy` mà `deleteAssetService()` đang thực hiện đúng.
 * Muốn soft-delete/khôi phục Asset — dùng đúng endpoint xoá/khôi phục
 * (`IT_ASSET_DELETE` / `MEDICAL_ASSET_DELETE`), không PATCH thẳng field này nữa.
 */

export const ASSET_UPDATE_WHITELIST = [
  "category",
  "name",
  "serialNumber",
  "model",
  "manufacturer",
  "location",
  "purchaseDate",
  "purchasePrice",
  "warrantyExpiredAt",
  "supplier",
  "specs",
] as const;

export const ASSET_CATEGORY_UPDATE_WHITELIST = [
  "name",
  "parentCategory",
  "defaultWarrantyMonths",
  // DEV-152 (L5-04): ĐÃ BỎ `isActive` khỏi whitelist (cùng lý do RV06-01/DEV-010 cho tài sản).
  // DEV-112: chỉ hợp lệ khi danh mục là (hoặc trở thành) danh mục gốc — xem
  // `updateAssetCategoryService`.
  "assetType",
] as const;

/**
 * MEDICAL_DEVICE_PROFILE_UPDATE_WHITELIST — module Quản lý Thiết bị Y tế
 * (mở rộng đồng hành với Asset). CỐ TÌNH KHÔNG có `lastCalibrationDate`,
 * `nextCalibrationDueDate`, `calibrationAlertSentAt` — các field này chỉ
 * đổi qua hành động "ghi nhận kiểm định mới" (Giai đoạn 2), không cho PUT
 * thường sửa trực tiếp — cùng nguyên tắc với `ASSET_UPDATE_WHITELIST`.
 */
export const MEDICAL_DEVICE_PROFILE_UPDATE_WHITELIST = [
  "deviceClass",
  "registrationNumber",
  "licenseExpiredAt",
  "requiresCalibration",
  "calibrationIntervalMonths",
  "operatorCertificateRequired",
] as const;

/**
 * pickWhitelisted — chỉ lấy field nằm trong whitelist từ `payload`, bỏ qua
 * mọi field khác (không throw — DTO đã throw 400 cho field lạ trước khi
 * tới đây; ở service chỉ lọc âm thầm cho chắc).
 */
export const pickWhitelisted = <T extends readonly string[]>(
  payload: Record<string, any>,
  whitelist: T,
): Record<string, any> => {
  const result: Record<string, any> = {};
  for (const key of whitelist) {
    if (key in payload) result[key] = payload[key];
  }
  return result;
};

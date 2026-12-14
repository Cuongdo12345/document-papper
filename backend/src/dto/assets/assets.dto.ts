// dto/assets.dto.ts
import { z } from "zod";
import { objectId } from "../common.dto";
import { AssetStatus, AssetType } from "../../models/assets/asset.model";
import { ASSET_MAX_PRICE, assertAssetDatesCoherent, isNotFutureDate } from "../../services/assets/assetValidation.helper";

/* =====================================================================
   ASSET CATEGORY
===================================================================== */

export const CreateAssetCategoryDTO = z.object({
  code: z.string().trim().min(1, "Mã danh mục không được để trống"),
  name: z.string().trim().min(1, "Tên danh mục không được để trống"),
  parentCategory: objectId("parentCategory không hợp lệ").optional(),
  defaultWarrantyMonths: z.coerce.number().int().min(0).optional(),
  // DEV-112: bắt buộc với danh mục gốc, cấm với danh mục con (kiểm ở service).
  assetType: z.nativeEnum(AssetType).optional(),
});

export const UpdateAssetCategoryDTO = z.object({
  name: z.string().trim().min(1).optional(),
  // DEV-080: `null` = gỡ danh mục cha (đưa lên cấp gốc) — xem `updateAssetCategoryService`.
  parentCategory: objectId("parentCategory không hợp lệ").nullable().optional(),
  defaultWarrantyMonths: z.coerce.number().int().min(0).optional(),
  // DEV-152 (L5-04): ĐÃ BỎ `isActive` — field xoá mềm, phải đi qua DELETE/restore (có chốt chặn + deletedAt/deletedBy).
  // DEV-112: chỉ hợp lệ khi danh mục là/trở thành gốc (kiểm ở service).
  assetType: z.nativeEnum(AssetType).optional(),
});

export const QueryAssetCategoryDTO = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // DEV-144 (A2): trần 500 — giao diện xin tối đa 300 (ô chọn danh mục tải hết).
  limit: z.coerce.number().int().min(1).max(500).default(10),
  keyword: z.string().trim().optional(),
  // ⚠️ THÊM (Asset Categories UI, 2026-09-09): trước đây KHÔNG có field này —
  // `getAllAssetCategoriesService` HARD-CODE `filter.isActive = true`, không
  // có cách nào liệt kê lại danh mục đã xoá mềm để khôi phục — mất hẳn đường
  // vào `PATCH /:id/restore` (endpoint có sẵn nhưng không ai gọi tới được qua
  // UI). Cùng pattern CHÍNH XÁC với `QueryAssetDTO.isActive` (fix DEV-035).
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  // DEV-081: lọc theo cây — `group` = chỉ danh mục thuộc nhánh của nhóm này
  // (mọi cấp con cháu, không gồm chính nó); `level` = chỉ danh mục lá
  // (không có con active) hoặc chỉ danh mục nhóm. Không truyền → như cũ.
  group: objectId("group không hợp lệ").optional(),
  level: z.enum(["leaf", "group"]).optional(),
});

/* =====================================================================
   ASSET
===================================================================== */

/**
 * DEV-152 (L5-10/L5-11) — dùng chung cho tạo/sửa tài sản.
 * - `ASSET_MAX_PRICE`: trần giá mua (1.000 tỷ) chặn gõ nhầm thừa số 0.
 * - `purchaseDate` không ở tương lai (chừa 1 ngày bù lệch múi giờ).
 * - `warrantyExpiredAt` không trước `purchaseDate`.
 */
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const clearableText = z.preprocess(emptyToNull, z.string().trim().nullable().optional());
const clearableDate = z.preprocess(emptyToNull, z.coerce.date().nullable().optional());
const clearablePrice = z.preprocess(
  emptyToNull,
  z.coerce.number().nonnegative().max(ASSET_MAX_PRICE, "Giá mua quá lớn").nullable().optional(),
);


export const CreateAssetDTO = z.object({
  category: objectId("category không hợp lệ"),
  department: objectId("department không hợp lệ"),

  name: z.string().trim().min(1, "Tên tài sản không được để trống"),
  serialNumber: z.string().trim().optional(),
  model: z.string().trim().optional(),
  manufacturer: z.string().trim().optional(),
  location: z.string().trim().optional(),

  purchaseDate: z.coerce.date().optional(),
  purchasePrice: z.coerce.number().nonnegative().max(ASSET_MAX_PRICE, "Giá mua quá lớn").optional(),
  warrantyExpiredAt: z.coerce.date().optional(),
  supplier: z.string().trim().optional(),

  specs: z.record(z.string(), z.any()).optional(),
}).superRefine((data, ctx) => {
  const msg = assertAssetDatesCoherent(data.purchaseDate, data.warrantyExpiredAt);
  if (msg) ctx.addIssue({ code: "custom", message: msg, path: [data.purchaseDate && !isNotFutureDate(data.purchaseDate) ? "purchaseDate" : "warrantyExpiredAt"] });
});

/**
 * UpdateAssetDTO — CHỦ Ý KHÔNG cho sửa `status`/`assignedTo`/`department`
 * qua route update thông thường. Các trường này thay đổi trạng thái vòng
 * đời tài sản (cấp phát/thu hồi/thanh lý) nên phải đi qua endpoint/luồng
 * nghiệp vụ riêng (Giai đoạn 2 — assign/transfer) để còn ghi lại
 * `AssetAssignmentHistory` và validate điều kiện chuyển trạng thái, thay vì
 * cho phép client tự PATCH thẳng field nhạy cảm này — cùng tinh thần
 * whitelist đã áp dụng ở `documents.constants.ts` / `rbac.constants.ts`.
 *
 * DEV-010/IMP-014: `isActive` cũng ĐÃ BỎ khỏi đây (cùng lý do với
 * `status` — đây là field soft-delete, phải đi qua endpoint xoá/khôi phục
 * riêng, không PATCH thẳng qua update thông thường). Xem
 * `assets.constants.ts` (`ASSET_UPDATE_WHITELIST`).
 */
/**
 * DEV-152 (L5-10): các trường mô tả nhận `""` hoặc `null` = XOÁ giá trị đã nhập (service `$unset`) — giống DTO hồ sơ CNTT/bản quyền.
 * Kiểm chéo ngày (mua/bảo hành) làm ở service vì cần giá trị đang lưu khi chỉ gửi 1 trong 2 ngày.
 */
export const UpdateAssetDTO = z.object({
  category: objectId("category không hợp lệ").optional(),
  name: z.string().trim().min(1).optional(),
  serialNumber: clearableText,
  model: clearableText,
  manufacturer: clearableText,
  location: clearableText,

  purchaseDate: clearableDate,
  purchasePrice: clearablePrice,
  warrantyExpiredAt: clearableDate,
  supplier: clearableText,

  specs: z.record(z.string(), z.any()).optional(),
});

// DEV-144 (A1): trường được phép sắp xếp danh sách tài sản (trước đây `z.string()` — tên lạ như "$x" làm Mongo lỗi 500).
export const ASSET_SORT_FIELDS = [
  "createdAt",
  "updatedAt",
  "name",
  "assetCode",
  "status",
  "purchaseDate",
  "purchasePrice",
  "warrantyExpiredAt",
] as const;

export const QueryAssetDTO = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // DEV-144 (A2): trần 200 dòng/trang (giao diện dùng ≤ 100).
  limit: z.coerce.number().int().min(1).max(200).default(10),
  keyword: z.string().trim().optional(),
  department: objectId("department không hợp lệ").optional(),
  category: objectId("category không hợp lệ").optional(),
  status: z.nativeEnum(AssetStatus).optional(),
  // ⚠️ THÊM (FE-06 follow-up, 2026-09-07): trước đây KHÔNG có field này —
  // `getAllAssetsService` HARD-CODE `filter.isActive = true`, không có cách
  // nào (kể cả ADMIN) liệt kê lại tài sản đã xoá mềm để khôi phục — mất hẳn
  // đường vào `PATCH /:id/restore` (endpoint có sẵn nhưng không ai gọi tới
  // được qua UI). Cùng pattern CHÍNH XÁC với `QueryDocumentDTO.isActive`
  // (`documents.dto.ts`): string "true"/"false" → boolean, hoặc `undefined`
  // nếu client không truyền (để service tự quyết định mặc định).
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  sortBy: z.enum(ASSET_SORT_FIELDS).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

/**
 * Tra cứu tài sản dùng chung (ô chọn tài sản ở Tài liệu / Hợp đồng) — GĐ 6. Chỉ tài sản đang hoạt động,
 * trần 100 dòng/trang.
 */
export const QueryAssetLookupDTO = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  keyword: z.string().trim().max(100).optional(),
  assetType: z.nativeEnum(AssetType).optional(),
  department: objectId("department không hợp lệ").optional(),
});

/* =====================================================================
   ASSET ASSIGNMENT (Giai đoạn 2 — cấp phát / luân chuyển / thu hồi)
===================================================================== */
 
/**
 * AssignAssetDTO — cấp phát tài sản từ kho (IN_STOCK/RESERVED) cho 1
 * khoa/phòng, kèm theo tuỳ chọn gán cho 1 user cụ thể trong khoa đó.
 * `toDepartment` bắt buộc vì cấp phát luôn phải xác định rõ tài sản
 * thuộc quản lý của khoa/phòng nào.
 */
export const AssignAssetDTO = z.object({
  toDepartment: objectId("toDepartment không hợp lệ"),
  toUser: objectId("toUser không hợp lệ").optional(),
  reason: z.string().trim().optional(),
});
 
/**
 * TransferAssetDTO — luân chuyển tài sản ĐANG SỬ DỤNG (IN_USE) sang
 * khoa/phòng khác và/hoặc người dùng khác.
 *
 * `toUser` cho phép truyền chuỗi rỗng `""` để CHỦ Ý gỡ user hiện tại
 * (tài sản chuyển về do khoa quản lý chung, không gắn cá nhân cụ thể) —
 * khác với KHÔNG truyền field này (giữ nguyên user đang gán). Xem thêm
 * comment trong `assetAssignment.service.ts`.
 */
export const TransferAssetDTO = z
  .object({
    toDepartment: objectId("toDepartment không hợp lệ").optional(),
    toUser: z
      .union([objectId("toUser không hợp lệ"), z.literal("")])
      .optional(),
    reason: z.string().trim().optional(),
  })
  .refine((data) => data.toDepartment !== undefined || data.toUser !== undefined, {
    message: "Phải cung cấp ít nhất toDepartment hoặc toUser để luân chuyển",
  });
 
/**
 * ReturnAssetDTO — thu hồi tài sản về kho (IN_STOCK), gỡ `assignedTo`.
 * `toDepartment` tuỳ chọn — nếu không truyền thì giữ nguyên `department`
 * hiện tại của asset (kho mặc định là chính khoa đang quản lý).
 */
export const ReturnAssetDTO = z.object({
  toDepartment: objectId("toDepartment không hợp lệ").optional(),
  reason: z.string().trim().optional(),
});

export const QueryAssetAssignmentHistoryDTO = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // DEV-144 (A2): trần 100 dòng/trang.
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
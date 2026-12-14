import mongoose from "mongoose";
import { Asset, AssetStatus } from "../../../models/assets/asset.model";
import { AssetCategory } from "../../../models/assets/assetCategory.model";
import Department from "../../../models/departments/department.model";
import { MedicalDeviceProfile } from "../../../models/medicalDevices/medicalDeviceProfile.model";
import { Document } from "../../../models/documents/document.model";
import { AssetMaintenancePlan } from "../../../models/assets/assetMaintenancePlan.model";
import { Contract } from "../../../models/vendors/contract.model";
import { assertAssetDatesCoherent } from "../assetValidation.helper";
import ApiError from "../../../shared/errors/ApiError";
import { generateAssetCode } from "../../../shared/helpers/generateAssetCode";
import { ASSET_UPDATE_WHITELIST, pickWhitelisted } from "../assets.constants";
import { escapeRegex } from "../../../shared/utils/regex.util";
import { runBulkDelete } from "../../../shared/utils/bulkDelete.util";
import { assertDepartmentNotDeleted } from "../../../shared/helpers/departmentLookup.helper";
import {
  assertLeafCategory,
  getCategoryWithDescendantIds,
} from "./assetCategory.service";
import {
  ASSET_TYPE_LABELS,
  assertAssetOfType,
  requireCategoryRootType,
  resolveAssetType,
} from "../assetType.helper";
import type { AssetType } from "../../../interfaces/assets/asset.interface";
import { deleteItDeviceProfileOfAsset, releaseAssetFromSoftwareLicenses } from "../../itDevices/assetLifecycle.hooks";

const ASSET_POPULATE = [
  { path: "category", select: "code name" },
  { path: "department", select: "code name" },
  { path: "assignedTo", select: "username fullName email" },
];
 
/**
 * 📌 CREATE ASSET
 * Tài sản mới luôn khởi tạo ở trạng thái IN_STOCK (trong kho) — việc cấp
 * phát (chuyển sang IN_USE, gắn assignedTo) là nghiệp vụ riêng của Giai
 * đoạn 2 (AssetAssignmentHistory), không set trực tiếp lúc tạo.
 *
 * DEV-115: `expectedType` (chỉ route `/api/it-assets`, `/api/medical-assets` truyền) —
 * danh mục phải thuộc nhánh của module đó, nếu không → 400.
 */
export const createAssetService = async (payload: any, userId?: any, expectedType?: AssetType) => {
  const { category, department } = payload;
 
  const [categoryExists, departmentExists] = await Promise.all([
    AssetCategory.findOne({ _id: category, isActive: true }),
    Department.findById(department),
  ]);
 
  if (!categoryExists) {
    throw ApiError.badRequest("Danh mục tài sản không tồn tại");
  }
  if (!departmentExists) {
    throw ApiError.badRequest("Khoa/phòng không tồn tại");
  }
  // BR-06 (DEV-100): khoa đã xoá mềm không nhận dữ liệu mới.
  assertDepartmentNotDeleted(departmentExists);
  await assertLeafCategory(category);
  // DEV-112: loại tài sản lấy từ gốc danh mục (danh mục ngoài 2 nhánh -> 400).
  // Đặt SAU `...payload` để client không tự gửi được loại.
  const assetType = await requireCategoryRootType(category);
  if (expectedType && assetType !== expectedType) {
    throw ApiError.badRequest(`Danh mục không thuộc nhánh "${ASSET_TYPE_LABELS[expectedType]}" của module này`);
  }

  const assetCode = await generateAssetCode(department);
 
  const asset = await Asset.create({
    ...payload,
    assetType,
    assetCode,
    status: AssetStatus.IN_STOCK,
    createdBy: userId,
    updatedBy: userId,
  });
 
  return asset;
};
 
/**
 * 📌 GET ALL ASSETS — filter + search + pagination
 */
export const getAllAssetsService = async (query: any, assetType?: AssetType) => {
  const {
    keyword,
    department,
    category,
    status,
    isActive,
    page = 1,
    limit = 10,
    sortBy = "createdAt",
    order = "desc",
  } = query;

  // ⚠️ SỬA (FE-06 follow-up, 2026-09-07): trước đây `filter.isActive` HARD-CODE
  // `true`, không đọc query — không ai (kể cả ADMIN) liệt kê lại được tài sản
  // đã xoá mềm để khôi phục. Đọc đúng biến `isActive` đã destructure (qua
  // `QueryAssetDTO`, boolean hoặc `undefined`), mặc định `true` CHỈ khi client
  // không truyền field này — cùng pattern đã sửa ở `getAllDocumentsService`.
  const filter: any = { isActive: isActive === undefined ? true : isActive };
  // DEV-115: module theo loại chỉ thấy tài sản của loại mình.
  if (assetType) filter.assetType = assetType;

  // DEV-010/IMP-015 (SEC-36/RV06-02): escape trước khi đưa vào $regex.
  if (keyword) {
    const safeKeyword = escapeRegex(keyword);
    filter.$or = [
      { name: { $regex: safeKeyword, $options: "i" } },
      { assetCode: { $regex: safeKeyword, $options: "i" } },
      { serialNumber: { $regex: safeKeyword, $options: "i" } },
    ];
  }
 
  if (department) filter.department = department;
  // DEV-080: lọc theo danh mục nhóm → gồm tài sản của mọi danh mục con cháu.
  if (category) filter.category = { $in: await getCategoryWithDescendantIds(category) };
  if (status) filter.status = status;
 
  const pageNumber = Math.max(parseInt(page, 10), 1);
  const pageSize = Math.max(parseInt(limit, 10), 1);
  const skip = (pageNumber - 1) * pageSize;
 
  const sortOption: any = { [sortBy]: order === "asc" ? 1 : -1 };
 
  const [assets, total] = await Promise.all([
    Asset.find(filter)
      .populate(ASSET_POPULATE)
      .sort(sortOption)
      .skip(skip)
      .limit(pageSize),
    Asset.countDocuments(filter),
  ]);
 
  return {
    data: assets,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};
 
/**
 * 📌 GET ASSET BY ID
 */
export const getAssetByIdService = async (id: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }
 
  const asset = await Asset.findOne({ _id: id, isActive: true }).populate(
    ASSET_POPULATE,
  );
 
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }
 
  return asset;
};
 
/**
 * 📌 UPDATE ASSET
 * CHỈ cho phép sửa các field thông tin mô tả (whitelist) — KHÔNG cho sửa
 * status/assignedTo/department qua đây, xem giải thích ở `assets.constants.ts`.
 */
export const updateAssetService = async (
  id: any,
  payload: any,
  userId?: any,
) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }
 
  const safePayload = pickWhitelisted(payload, ASSET_UPDATE_WHITELIST);
 
  if (safePayload.category) {
    const categoryExists = await AssetCategory.findOne({
      _id: safePayload.category,
      isActive: true,
    });
    if (!categoryExists) {
      throw ApiError.badRequest("Danh mục tài sản không tồn tại");
    }
    await assertLeafCategory(safePayload.category);

    // DEV-112: đổi danh mục KHÔNG được đổi loại tài sản (CNTT <-> y tế); hồ sơ
    // y tế, hiệu chuẩn, chứng chỉ gắn theo loại. Muốn đổi loại phải xử lý riêng.
    const current = await Asset.findOne({ _id: id, isActive: true }).select("assetType category");
    if (!current) {
      throw ApiError.notFound("Không tìm thấy tài sản");
    }
    const currentType = await resolveAssetType(current);
    const nextType = await requireCategoryRootType(safePayload.category);
    if (currentType && nextType !== currentType) {
      throw ApiError.badRequest(
        `Không thể chuyển tài sản loại "${ASSET_TYPE_LABELS[currentType]}" sang danh mục thuộc nhánh "${ASSET_TYPE_LABELS[nextType]}"`,
      );
    }
    safePayload.assetType = nextType;
  }

   // 🔗 Giai đoạn 4 — đổi hạn bảo hành thì phải cho phép cron cảnh báo lại
  // từ đầu cho ngày hạn MỚI, không được giữ "đã gửi cảnh báo" từ ngày hạn
  // CŨ. Dùng `null` (không phải `undefined`) vì driver MongoDB bỏ qua
  // key có giá trị `undefined` khi update — chỉ `null` mới thực sự ghi đè
  // field về rỗng.
  if ("warrantyExpiredAt" in safePayload) {
    safePayload.warrantyAlertSentAt = null;
  }

  // DEV-152 (L5-10): giá trị `null` (client gửi "" hoặc null) = XOÁ trường -> `$unset`, không `$set: null`.
  const unset: Record<string, ""> = {};
  for (const key of Object.keys(safePayload)) {
    if (safePayload[key] === null && key !== "warrantyAlertSentAt") {
      if (key === "name" || key === "category") continue; // DTO không cho null, phòng thủ lớp 2
      unset[key] = "";
      delete safePayload[key];
    }
  }

  // DEV-152 (L5-11): kiểm chéo ngày mua / hạn bảo hành theo giá trị SAU khi sửa (có thể chỉ gửi 1 trong 2 ngày).
  if ("purchaseDate" in safePayload || "warrantyExpiredAt" in safePayload || "purchaseDate" in unset || "warrantyExpiredAt" in unset) {
    const stored = await Asset.findOne({ _id: id, isActive: true }).select("purchaseDate warrantyExpiredAt").lean();
    if (!stored) {
      throw ApiError.notFound("Không tìm thấy tài sản");
    }
    const nextPurchase = "purchaseDate" in unset ? undefined : (safePayload.purchaseDate ?? stored.purchaseDate);
    const nextWarranty = "warrantyExpiredAt" in unset ? undefined : (safePayload.warrantyExpiredAt ?? stored.warrantyExpiredAt);
    // Chỉ kiểm "ngày mua tương lai" khi ngày mua nằm trong lần sửa này (không làm kẹt tài sản cũ đã có ngày mua sai).
    const msg = assertAssetDatesCoherent("purchaseDate" in safePayload ? nextPurchase : undefined, nextWarranty);
    if (msg) throw ApiError.badRequest(msg);
    if (nextPurchase && nextWarranty && nextWarranty.getTime() < nextPurchase.getTime()) {
      throw ApiError.badRequest("Hạn bảo hành không được trước ngày mua");
    }
  }

  const updateDoc: any = { $set: { ...safePayload, updatedBy: userId } };
  if (Object.keys(unset).length) updateDoc.$unset = unset;

  const asset = await Asset.findOneAndUpdate(
    { _id: id, isActive: true },
    updateDoc,
    { new: true },
  ).populate(ASSET_POPULATE);
 
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }
 
  return asset;
};
 
/**
 * 📌 DELETE ASSET (soft delete)
 * Không cho xoá tài sản đang IN_USE/UNDER_MAINTENANCE — phải thu hồi/hoàn
 * tất sửa chữa trước, tránh mất dấu vết 1 tài sản đang có người dùng/đang
 * chạy quy trình duyệt lại "biến mất" khỏi hệ thống.
 */
export const deleteAssetService = async (id: any, userId?: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }
 
  const asset = await Asset.findOne({ _id: id, isActive: true });
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }
 
  if (
    asset.status === AssetStatus.IN_USE ||
    asset.status === AssetStatus.UNDER_MAINTENANCE
  ) {
    throw ApiError.badRequest(
      "Không thể xoá tài sản đang sử dụng hoặc đang sửa chữa — vui lòng thu hồi/hoàn tất trước",
    );
  }
 
  // DEV-116: xoá mềm trả slot bản quyền phần mềm (user chốt). Gỡ TRƯỚC khi lưu để nếu lưu lỗi thì chỉ mất gán
  // (gán lại được), không để máy đã xoá chiếm slot; hàm gỡ idempotent nên thử xoá lại vẫn đúng.
  await releaseAssetFromSoftwareLicenses(asset._id as any);

  asset.isActive = false;
  asset.deletedAt = new Date();
  asset.deletedBy = userId;
  await asset.save();

  return true;
};

/**
 * 📌 BULK DELETE ASSET (xoá mềm hàng loạt — DEV-060, 2026-09-16)
 * Gọi lại NGUYÊN VẸN `deleteAssetService` cho từng id — giữ đúng mọi
 * validate hiện có (không cho xoá tài sản IN_USE/UNDER_MAINTENANCE), 1 item
 * lỗi không chặn các item còn lại.
 */
export const bulkDeleteAssetService = async (ids: string[], userId?: any, assetType?: AssetType) => {
  return runBulkDelete(ids, async (id) => {
    // DEV-115: id thuộc loại khác báo "Không tìm thấy tài sản", như id không tồn tại.
    if (assetType) await assertAssetOfType(id, assetType);
    return deleteAssetService(id, userId);
  });
};

/**
 * 📌 HARD DELETE ASSET (xoá vĩnh viễn — KHÁC với DELETE ở trên)
 *
 * Đây là thao tác RỦI RO CAO nên bắt buộc 2 bước:
 *   1. Asset phải đã được soft-delete trước (`isActive: false`, gọi qua
 *      `deleteAssetService`/API DELETE thường) — không cho hard-delete
 *      thẳng 1 tài sản đang active, tránh xoá nhầm do gọi sai endpoint.
 *   2. Endpoint hard-delete dùng permission RIÊNG (`IT_ASSET_DELETE_PERMANENT` / `MEDICAL_ASSET_DELETE_PERMANENT`,
 *      không gán cho role USER) — theo đúng tinh thần tách permission
 *      thanh lý/xoá vĩnh viễn ra khỏi permission xoá thường đã đề cập ở
 *      phần phân tích thiết kế ban đầu (IT_ASSET_DISPOSE / MEDICAL_ASSET_DISPOSE).
 *
 * Ghi chú cho Giai đoạn 3: khi đã có field liên kết Document↔Asset
 * (`relatedAsset`), cần bổ sung thêm điều kiện chặn hard-delete nếu vẫn
 * còn Document (đề xuất sửa chữa/thanh lý...) tham chiếu tới asset này —
 * hiện tại (Giai đoạn 1) chưa có field đó nên chưa check được.
 *
 * DEV-012/IMP-018: bổ sung chặn hard-delete nếu Asset còn gắn
 * `MedicalDeviceProfile` (hồ sơ pháp lý/kiểm định thiết bị y tế) — dữ liệu
 * kiểm định (lịch sử hiệu chuẩn, số đăng ký lưu hành...) KHÔNG THỂ khôi
 * phục sau khi Asset bị xoá vĩnh viễn (Mongo xoá cứng document, không có
 * cascade). Yêu cầu xoá `MedicalDeviceProfile` (qua nghiệp vụ riêng của
 * module Medical Device, nếu có) trước khi hard-delete Asset.
 */
export const hardDeleteAssetService = async (id: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }

  const asset = await Asset.findById(id);
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }

  if (asset.isActive) {
    throw ApiError.badRequest(
      "Chỉ có thể xoá vĩnh viễn tài sản đã được xoá mềm trước đó — vui lòng gọi xoá thường (soft delete) trước",
    );
  }

  const medicalProfileExists = await MedicalDeviceProfile.exists({ asset: id });
  if (medicalProfileExists) {
    throw ApiError.badRequest(
      "Không thể xoá vĩnh viễn tài sản vì vẫn còn hồ sơ thiết bị y tế (kiểm định/hiệu chuẩn) gắn với tài sản này",
    );
  }

  // DEV-152 (L5-05c / RV06-03): không xoá vĩnh viễn khi còn giấy tờ, kế hoạch bảo trì hoặc hợp đồng tham chiếu (sẽ thành tham chiếu chết).
  const [docRef, planRef, contractRef] = await Promise.all([
    Document.exists({ relatedAsset: id }),
    AssetMaintenancePlan.exists({ asset: id }),
    Contract.exists({ assets: id }),
  ]);
  if (docRef) {
    throw ApiError.badRequest("Không thể xoá vĩnh viễn tài sản vì vẫn còn tài liệu (đề xuất/biên bản) liên kết với tài sản này");
  }
  if (planRef) {
    throw ApiError.badRequest("Không thể xoá vĩnh viễn tài sản vì vẫn còn kế hoạch bảo trì của tài sản này");
  }
  if (contractRef) {
    throw ApiError.badRequest("Không thể xoá vĩnh viễn tài sản vì vẫn còn hợp đồng áp dụng cho tài sản này");
  }

  // DEV-116: xoá vĩnh viễn -> trả slot bản quyền (thường đã trả từ lúc xoá mềm; gọi lại cho chắc, idempotent)
  // và xoá hồ sơ CNTT đi kèm để không còn hồ sơ mồ côi.
  await releaseAssetFromSoftwareLicenses(id);
  await deleteItDeviceProfileOfAsset(id);

  await Asset.deleteOne({ _id: id });

  return true;
};
 
/**
 * 📌 RESTORE ASSET — khôi phục tài sản đã soft-delete (tiện dùng kèm hard
 * delete: cho phép sửa sai trước khi xoá vĩnh viễn thật sự).
 */
export const restoreAssetService = async (id: any, userId?: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }
 
  const asset = await Asset.findById(id);
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }
 
  if (asset.isActive) {
    throw ApiError.badRequest("Tài sản này chưa bị xoá");
  }

  // DEV-152 (L5-05b): danh mục / khoa của tài sản phải còn hoạt động, nếu không tài sản "sống lại" trong danh mục ẩn hoặc trỏ tới khoa đã xoá.
  const [categoryAlive, departmentDoc] = await Promise.all([
    AssetCategory.exists({ _id: asset.category, isActive: true }),
    Department.findById(asset.department),
  ]);
  if (!categoryAlive) {
    throw ApiError.badRequest("Không thể khôi phục: danh mục của tài sản đã bị xoá — hãy khôi phục danh mục trước hoặc đổi danh mục");
  }
  if (!departmentDoc) {
    throw ApiError.badRequest("Không thể khôi phục: khoa/phòng của tài sản không còn tồn tại");
  }
  assertDepartmentNotDeleted(departmentDoc);

  asset.isActive = true;
  asset.deletedAt = undefined;
  asset.deletedBy = undefined;
  asset.updatedBy = userId;
  await asset.save();

  return asset;
};

/**
 * 📌 BULK RESTORE ASSET (khôi phục hàng loạt — DEV-062, 2026-09-17)
 * Gọi lại NGUYÊN VẸN `restoreAssetService` cho từng id, cùng pattern
 * `bulkDeleteAssetService` ở trên.
 */
export const bulkRestoreAssetService = async (ids: string[], userId?: any, assetType?: AssetType) => {
  return runBulkDelete(
    ids,
    async (id) => {
      if (assetType) await assertAssetOfType(id, assetType);
      return restoreAssetService(id, userId);
    },
    "Khôi phục thất bại",
  );
};
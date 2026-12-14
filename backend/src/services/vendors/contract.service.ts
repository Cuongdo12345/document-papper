// services/vendors/contract.service.ts
//
// Roadmap B4 (2026-09-16) — CRUD hợp đồng bảo trì/bảo hành, xem giải thích
// thiết kế đầy đủ ở `interfaces/vendors/contract.interface.ts`.

import mongoose from "mongoose";
import { Vendor } from "../../models/vendors/vendor.model";
import { Contract } from "../../models/vendors/contract.model";
import { Asset } from "../../models/assets/asset.model";
import { ContractStatus } from "../../interfaces/vendors/contract.interface";
import ApiError from "../../shared/errors/ApiError";
import { runBulkDelete } from "../../shared/utils/bulkDelete.util";
import { startOfVnToday } from "../../shared/utils/paperDate.util";

const CONTRACT_POPULATE = [
  { path: "vendor", select: "name contactPerson phone email" },
  { path: "assets", select: "assetCode name assetType department", populate: { path: "department", select: "code name" } },
  { path: "createdBy", select: "username fullName" },
  { path: "cancelledBy", select: "username fullName" },
];

/**
 * `isExpired` — TÍNH THÊM (không lưu DB), cùng pattern `isOverdue`/`isLowStock` ở B2/B3.
 * DEV-153 (L6-09): ngày kết thúc lưu 00:00Z (= 07:00 VN) nên hợp đồng "hết hạn ngày X" phải còn hiệu lực HẾT ngày X (giờ VN) — so với
 * 00:00 VN của hôm nay chứ không so với `now` (trước đây báo "đã hết hạn" từ 07:00 sáng ngày X, kèm cảnh báo/email hết hạn).
 */
const withIsExpired = (contract: any) => {
  const obj = contract.toObject ? contract.toObject() : contract;
  return {
    ...obj,
    isExpired: obj.status === ContractStatus.ACTIVE && obj.endDate < startOfVnToday(),
  };
};

/** Kiểm tra vendor tồn tại + đang hoạt động — dùng cho create. */
const validateVendorActive = async (vendorId: any) => {
  const vendor = await Vendor.findOne({ _id: vendorId, isActive: true });
  if (!vendor) {
    throw ApiError.notFound("Không tìm thấy nhà cung cấp, hoặc nhà cung cấp đã ngừng hợp tác");
  }
};

/** DEV-153 (L6-06): khử trùng danh sách tài sản (giữ thứ tự) — trước đây lưu nguyên `[a, a]` nên cột "Số tài sản" đếm 2. */
const uniqueAssetIds = (assetIds: any[]): string[] => [...new Set(assetIds.map((id) => String(id)))];

/**
 * Kiểm tra TOÀN BỘ asset trong danh sách đều tồn tại + đang active — 1 query duy nhất, không N+1.
 * DEV-153 (L6-02): báo rõ TÀI SẢN nào không còn hoạt động (trước đây chỉ nói chung chung).
 */
const validateAssetsActive = async (assetIds: string[]) => {
  const uniqueIds = uniqueAssetIds(assetIds);
  const found = await Asset.find({ _id: { $in: uniqueIds }, isActive: true }).select("_id");
  if (found.length !== uniqueIds.length) {
    const okIds = new Set(found.map((a) => String(a._id)));
    const bad = uniqueIds.filter((id) => !okIds.has(id));
    const named = await Asset.find({ _id: { $in: bad } }).select("assetCode name");
    const labels = bad.map((id) => {
      const a = named.find((n) => String(n._id) === id);
      return a ? `${a.assetCode} - ${a.name}` : id;
    });
    throw ApiError.badRequest(
      `Có tài sản không tồn tại hoặc không còn hoạt động trong danh sách đã chọn: ${labels.join("; ")}`,
    );
  }
};

/** DEV-153 (L6-05): ngày kết thúc phải sau ngày bắt đầu — như DTO tạo, nhưng DTO sửa chỉ kiểm khi gửi CẢ hai ngày nên phải so lại với giá trị đã lưu. */
const assertDateRange = (startDate: any, endDate: any) => {
  if (new Date(endDate).getTime() <= new Date(startDate).getTime()) {
    throw ApiError.badRequest("Ngày kết thúc phải sau ngày bắt đầu");
  }
};

/** 📌 CREATE — tạo hợp đồng mới, áp dụng cho 1 hoặc nhiều tài sản. */
export const createContractService = async (payload: any, userId?: any) => {
  await validateVendorActive(payload.vendor);
  await validateAssetsActive(payload.assets);
  assertDateRange(payload.startDate, payload.endDate);

  const contract = await Contract.create({
    vendor: payload.vendor,
    assets: uniqueAssetIds(payload.assets),
    contractNumber: payload.contractNumber,
    title: payload.title,
    description: payload.description,
    startDate: payload.startDate,
    endDate: payload.endDate,
    status: ContractStatus.ACTIVE,
    createdBy: userId,
  });

  return withIsExpired(await contract.populate(CONTRACT_POPULATE));
};

/**
 * 📌 LIST — danh sách hợp đồng, phân trang. Filter tuỳ chọn theo
 * `vendor`/`asset` (hợp đồng có chứa asset này trong `assets[]`)/`status`/
 * `expiringWithinDays` (còn hiệu lực VÀ hết hạn trong N ngày tới).
 */
export const getAllContractsService = async (query: any) => {
  const { page = 1, limit = 20, vendor, asset, status, expiringWithinDays } = query;

  const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
  const pageSize = Math.max(parseInt(limit, 10) || 20, 1);
  const skip = (pageNumber - 1) * pageSize;

  const filter: Record<string, unknown> = {};
  if (vendor) filter.vendor = vendor;
  if (asset) filter.assets = asset; // Mongoose tự match "asset nằm trong mảng assets[]"
  // "expired" KHÔNG phải giá trị enum thật của `Contract.status` — dịch sang
  // đúng 2 field DB thật (status="active" VÀ endDate đã qua), khớp chính xác
  // định nghĩa `isExpired` ở `withIsExpired()`. "active" ở đây cũng đổi nghĩa
  // thành "còn hiệu lực thật sự" (loại trừ luôn phần đã hết hạn), khớp đúng
  // badge "Còn hiệu lực" hiển thị trên UI — KHÔNG còn trả về hợp đồng đã hết
  // hạn khi lọc "active" như trước (2026-09-16, user báo lọc bị lẫn dữ liệu).
  // DEV-153 (L6-09): mốc "hết hạn" là 00:00 giờ VN của hôm nay (xem `withIsExpired`).
  const startOfToday = startOfVnToday();
  if (status === "expired") {
    filter.status = ContractStatus.ACTIVE;
    filter.endDate = { $lt: startOfToday };
  } else if (status === ContractStatus.ACTIVE) {
    filter.status = ContractStatus.ACTIVE;
    filter.endDate = { $gte: startOfToday };
  } else if (status) {
    filter.status = status;
  }
  if (expiringWithinDays) {
    const threshold = new Date();
    threshold.setDate(threshold.getDate() + parseInt(expiringWithinDays, 10));
    filter.status = ContractStatus.ACTIVE;
    filter.endDate = { $lte: threshold };
  }

  const [contracts, total] = await Promise.all([
    Contract.find(filter)
      .populate(CONTRACT_POPULATE)
      .sort({ endDate: 1 })
      .skip(skip)
      .limit(pageSize),
    Contract.countDocuments(filter),
  ]);

  return {
    data: contracts.map(withIsExpired),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/** 📌 THEO ASSET — mọi hợp đồng (mọi trạng thái) có chứa asset này, dùng cho section trong `AssetDetailPage`. */
export const getContractsForAssetService = async (assetId: any) => {
  if (!mongoose.Types.ObjectId.isValid(assetId)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }

  const contracts = await Contract.find({ assets: assetId })
    .populate(CONTRACT_POPULATE)
    .sort({ endDate: -1 });

  return contracts.map(withIsExpired);
};

/** Tìm 1 contract theo ID hoặc throw — dùng chung cho getById/update/cancel. */
const findContractOrFail = async (contractId: any) => {
  if (!mongoose.Types.ObjectId.isValid(contractId)) {
    throw ApiError.badRequest("ID hợp đồng không hợp lệ");
  }

  const contract = await Contract.findById(contractId);
  if (!contract) {
    throw ApiError.notFound("Không tìm thấy hợp đồng");
  }
  return contract;
};

export const getContractByIdService = async (contractId: any) => {
  const contract = await findContractOrFail(contractId);
  return withIsExpired(await contract.populate(CONTRACT_POPULATE));
};

/**
 * 📌 UPDATE — sửa thông tin hợp đồng CÒN "active". KHÔNG cho sửa hợp đồng
 * đã "cancelled" — giữ đúng lịch sử (cùng triết lý `AssetMaintenancePlan`).
 * KHÔNG cho sửa `vendor` (đổi NCC = ký hợp đồng khác, tạo mới thay vì sửa).
 */
export const updateContractService = async (contractId: any, payload: any, userId?: any) => {
  const contract = await findContractOrFail(contractId);
  if (contract.status !== ContractStatus.ACTIVE) {
    throw ApiError.badRequest(
      `Hợp đồng đã ở trạng thái "${contract.status}", không thể sửa — hợp đồng đã huỷ được giữ nguyên làm lịch sử.`,
    );
  }

  if (payload.assets !== undefined) {
    // DEV-153 (L6-02): chỉ kiểm tài sản MỚI thêm vào. Tài sản đã nằm trong hợp đồng mà sau đó bị xoá mềm không được chặn việc sửa
    // các thông tin khác (trước đây form Sửa gửi cả danh sách nên mọi lần lưu đều 400). Muốn gỡ tài sản đó thì bỏ khỏi danh sách.
    const nextIds = uniqueAssetIds(payload.assets);
    const currentIds = new Set(contract.assets.map((a: any) => String(a)));
    const added = nextIds.filter((id) => !currentIds.has(id));
    if (added.length > 0) await validateAssetsActive(added);
    contract.assets = nextIds as any;
  }
  if (payload.contractNumber !== undefined) contract.contractNumber = payload.contractNumber;
  if (payload.title !== undefined) contract.title = payload.title;
  if (payload.description !== undefined) contract.description = payload.description;
  if (payload.startDate !== undefined) contract.startDate = payload.startDate;
  if (payload.endDate !== undefined) {
    contract.endDate = payload.endDate;
    // Đổi ngày hết hạn → reset cờ cảnh báo, cùng pattern `warrantyAlertSentAt`.
    contract.expiryAlertSentAt = null;
  }
  if (payload.startDate !== undefined || payload.endDate !== undefined) {
    assertDateRange(contract.startDate, contract.endDate);
  }
  contract.updatedBy = userId;

  await contract.save();
  return withIsExpired(await contract.populate(CONTRACT_POPULATE));
};

/** 📌 CANCEL — huỷ hợp đồng trước hạn (VD chấm dứt hợp tác với NCC). */
export const cancelContractService = async (contractId: any, userId?: any, cancelReason?: string) => {
  const contract = await findContractOrFail(contractId);
  if (contract.status !== ContractStatus.ACTIVE) {
    throw ApiError.badRequest(`Hợp đồng đã ở trạng thái "${contract.status}", không thể huỷ lại.`);
  }

  contract.status = ContractStatus.CANCELLED;
  contract.cancelledAt = new Date();
  contract.cancelledBy = userId;
  contract.cancelReason = cancelReason;

  await contract.save();
  return withIsExpired(await contract.populate(CONTRACT_POPULATE));
};

/**
 * 📌 RESTORE — khôi phục hợp đồng đã huỷ nhầm về "active" (DEV-058,
 * 2026-09-16, user yêu cầu). Xoá (unset) `cancelledAt/cancelledBy/
 * cancelReason` — mirror đúng UX Vendor/ConsumableItem "khôi phục sau khi
 * xoá mềm". CHỈ áp dụng cho hợp đồng đang "cancelled" — không có tác dụng
 * (và không cần) với hợp đồng "active".
 */
export const restoreContractService = async (contractId: any, userId?: any) => {
  const contract = await findContractOrFail(contractId);
  if (contract.status !== ContractStatus.CANCELLED) {
    throw ApiError.badRequest(`Hợp đồng đang ở trạng thái "${contract.status}", không thể khôi phục.`);
  }

  contract.status = ContractStatus.ACTIVE;
  contract.cancelledAt = undefined;
  contract.cancelledBy = undefined;
  contract.cancelReason = undefined;
  contract.updatedBy = userId;

  await contract.save();
  return withIsExpired(await contract.populate(CONTRACT_POPULATE));
};

/**
 * 📌 BULK CANCEL (DEV-087) — "xoá nhiều" của domain Contract: Contract không
 * có xoá, thao tác tương đương là huỷ (status CANCELLED, khôi phục được). Tái
 * dùng nguyên `cancelContractService` qua `runBulkDelete` — 1 hợp đồng không
 * còn "active" không chặn các hợp đồng còn lại. `cancelReason` áp chung.
 */
export const bulkCancelContractService = async (ids: string[], userId?: any, cancelReason?: string) => {
  return runBulkDelete(ids, (id) => cancelContractService(id, userId, cancelReason), "Huỷ thất bại");
};

/** 📌 BULK RESTORE (DEV-087) — khôi phục hàng loạt hợp đồng đã huỷ. */
export const bulkRestoreContractService = async (ids: string[], userId?: any) => {
  return runBulkDelete(ids, (id) => restoreContractService(id, userId), "Khôi phục thất bại");
};

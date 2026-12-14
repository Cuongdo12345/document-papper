// services/assets/assetDevice/assetMaintenancePlan.service.ts
//
// Roadmap B2 (Lịch bảo trì chủ động, 2026-09-15, user chỉ định implement
// sau khi xác nhận đây LÀ nhu cầu thật, khác lựa chọn nhẹ hơn "chỉ xem lại
// hạn kiểm định đã có sẵn dạng calendar"). Xem giải thích thiết kế đầy đủ ở
// `interfaces/assets/assetMaintenancePlan.interface.ts` — ĐỘC LẬP hoàn
// toàn với `assetMaintenance.service.ts` (luồng PHẢN ỨNG qua Document
// PROPOSE_REPAIR) — 2 khái niệm "bảo trì" khác nhau, không dùng chung field
// `Asset.maintenanceStartedAt`/`status`.

import mongoose from "mongoose";
import { Asset, AssetStatus } from "../../../models/assets/asset.model";
import type { AssetType } from "../../../interfaces/assets/asset.interface";
import {
  AssetMaintenancePlan,
} from "../../../models/assets/assetMaintenancePlan.model";
import { MaintenancePlanStatus } from "../../../interfaces/assets/assetMaintenancePlan.interface";
import ApiError from "../../../shared/errors/ApiError";

const PLAN_POPULATE = [
  { path: "createdBy", select: "username fullName" },
  { path: "completedBy", select: "username fullName" },
  { path: "cancelledBy", select: "username fullName" },
];

/** Gắn `isOverdue` (TÍNH THÊM, không lưu DB) — kế hoạch còn "planned" nhưng đã qua `scheduledDate`. Dùng cho cả lịch sử theo asset lẫn calendar, để FE không phải tự tính lại. */
/**
 * DEV-152 (L5-09a): ngày hẹn lưu ở 00:00Z của NGÀY hẹn (= 07:00 giờ VN), nên so với `new Date()` làm kế hoạch hẹn ĐÚNG HÔM NAY bị gắn "quá hạn" từ 07:00 sáng.
 * Quá hạn chỉ khi ngày hẹn trước NGÀY HÔM NAY (tính theo giờ VN, UTC+7).
 */
const startOfTodayVnAsUtc = (): Date => {
  const vn = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
};

const withIsOverdue = (plan: any) => {
  const obj = plan.toObject ? plan.toObject() : plan;
  return {
    ...obj,
    isOverdue: obj.status === MaintenancePlanStatus.PLANNED && obj.scheduledDate < startOfTodayVnAsUtc(),
  };
};

/**
 * 📌 CREATE — lên lịch bảo trì mới cho 1 Asset. Không giới hạn số lượng
 * plan "planned" cùng lúc cho 1 asset (có thể lên kế hoạch cho nhiều hạng
 * mục khác nhau, VD "Bảo trì định kỳ quý 1" + "Vệ sinh bộ lọc").
 */
export const createMaintenancePlanService = async (
  assetId: any,
  payload: any,
  userId?: any,
) => {
  if (!mongoose.Types.ObjectId.isValid(assetId)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }

  const asset = await Asset.findOne({ _id: assetId, isActive: true });
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }

  // DEV-152 (L5-09c): không lên kế hoạch cho tài sản đã thanh lý / mất.
  if (asset.status === AssetStatus.DISPOSED || asset.status === AssetStatus.LOST) {
    throw ApiError.badRequest(`Không thể lên kế hoạch bảo trì cho tài sản đã ${asset.status === AssetStatus.DISPOSED ? "thanh lý" : "mất"}`);
  }

  const plan = await AssetMaintenancePlan.create({
    asset: assetId,
    title: payload.title,
    description: payload.description,
    scheduledDate: payload.scheduledDate,
    status: MaintenancePlanStatus.PLANNED,
    createdBy: userId,
  });

  return withIsOverdue(await plan.populate(PLAN_POPULATE));
};

/**
 * 📌 GET — lịch sử kế hoạch bảo trì theo 1 asset, mới nhất trước, có phân
 * trang. Mirror đúng pattern `getCalibrationHistoryService`.
 */
export const getMaintenancePlansForAssetService = async (
  assetId: any,
  query: any,
) => {
  if (!mongoose.Types.ObjectId.isValid(assetId)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }

  const asset = await Asset.findOne({ _id: assetId, isActive: true });
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }

  const { page = 1, limit = 20 } = query;
  const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
  const pageSize = Math.max(parseInt(limit, 10) || 20, 1);
  const skip = (pageNumber - 1) * pageSize;

  const filter = { asset: assetId };

  const [plans, total] = await Promise.all([
    AssetMaintenancePlan.find(filter)
      .populate(PLAN_POPULATE)
      .sort({ scheduledDate: -1 })
      .skip(skip)
      .limit(pageSize),
    AssetMaintenancePlan.countDocuments(filter),
  ]);

  return {
    data: plans.map(withIsOverdue),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

const conflictPlanChanged = () =>
  ApiError.conflict("Kế hoạch bảo trì vừa được người khác hoàn tất hoặc huỷ — vui lòng tải lại");

/** Tìm 1 plan còn "planned" — dùng chung cho update/complete/cancel (đều chỉ áp dụng khi còn planned). */
const findPlannedPlanOrFail = async (planId: any) => {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    throw ApiError.badRequest("ID kế hoạch bảo trì không hợp lệ");
  }

  const plan = await AssetMaintenancePlan.findById(planId);
  if (!plan) {
    throw ApiError.notFound("Không tìm thấy kế hoạch bảo trì");
  }
  if (plan.status !== MaintenancePlanStatus.PLANNED) {
    throw ApiError.badRequest(
      `Kế hoạch đã ở trạng thái "${plan.status}", không thể sửa/xử lý tiếp — kế hoạch đã hoàn tất/huỷ được giữ nguyên làm lịch sử.`,
    );
  }
  return plan;
};

/**
 * 📌 UPDATE — sửa thông tin (tên/mô tả/ngày dự kiến) khi CÒN "planned".
 * KHÔNG cho sửa plan đã completed/cancelled — giữ đúng lịch sử đã xảy ra
 * (cùng triết lý `CalibrationRecord`/`DocumentVersion` trong dự án: bản ghi
 * đã đóng thì bất biến).
 */
export const updateMaintenancePlanService = async (
  planId: any,
  payload: any,
  userId?: any,
) => {
  const plan = await findPlannedPlanOrFail(planId);

  if (payload.title !== undefined) plan.title = payload.title;
  if (payload.description !== undefined) plan.description = payload.description;
  if (payload.scheduledDate !== undefined) plan.scheduledDate = payload.scheduledDate;
  plan.updatedBy = userId;

  await plan.save();
  return withIsOverdue(await plan.populate(PLAN_POPULATE));
};

/** 📌 COMPLETE — đánh dấu đã thực hiện xong. */
export const completeMaintenancePlanService = async (
  planId: any,
  userId?: any,
  resolutionNote?: string,
) => {
  await findPlannedPlanOrFail(planId);

  // DEV-152 (L5-09b): điều kiện trạng thái nằm NGAY trong lệnh ghi — hoàn tất và huỷ cùng lúc chỉ một bên thắng.
  const plan = await AssetMaintenancePlan.findOneAndUpdate(
    { _id: planId, status: MaintenancePlanStatus.PLANNED },
    { $set: { status: MaintenancePlanStatus.COMPLETED, completedAt: new Date(), completedBy: userId, resolutionNote } },
    { new: true },
  );
  if (!plan) throw conflictPlanChanged();
  return withIsOverdue(await plan.populate(PLAN_POPULATE));
};

/** 📌 CANCEL — huỷ kế hoạch (VD thiết bị đã thanh lý, kế hoạch không còn cần thiết). */
export const cancelMaintenancePlanService = async (
  planId: any,
  userId?: any,
  resolutionNote?: string,
) => {
  await findPlannedPlanOrFail(planId);

  const plan = await AssetMaintenancePlan.findOneAndUpdate(
    { _id: planId, status: MaintenancePlanStatus.PLANNED },
    { $set: { status: MaintenancePlanStatus.CANCELLED, cancelledAt: new Date(), cancelledBy: userId, resolutionNote } },
    { new: true },
  );
  if (!plan) throw conflictPlanChanged();
  return withIsOverdue(await plan.populate(PLAN_POPULATE));
};

/**
 * 📌 CALENDAR — TOÀN BỘ kế hoạch (mọi trạng thái — FE tự phân biệt qua
 * `status`/`isOverdue` để tô màu) có `scheduledDate` rơi trong 1 tháng cụ
 * thể, xuyên suốt MỌI asset (không department-scope, cùng nguyên tắc RBAC
 * đơn giản đã áp dụng cho toàn bộ domain Asset — xem `asset.routes.ts`,
 * không có nhánh ABAC nào). `department` filter TUỲ CHỌN lọc theo khoa của
 * asset — filter TRONG BỘ NHỚ sau khi populate (số lượng plan/tháng dự
 * kiến nhỏ, không cần `$lookup` aggregation).
 */
export const getMaintenanceCalendarService = async (query: any, assetType?: AssetType) => {
  const { month, year, department } = query;

  const monthStart = new Date(year, month - 1, 1);
  const monthEnd = new Date(year, month, 1); // đầu tháng kế tiếp — dùng $lt, tránh lỗi timezone khi tính "cuối tháng"

  const plans = await AssetMaintenancePlan.find({
    scheduledDate: { $gte: monthStart, $lt: monthEnd },
  })
    .populate({
      path: "asset",
      select: "assetCode name department assetType",
      populate: { path: "department", select: "code name" },
    })
    .populate(PLAN_POPULATE)
    .sort({ scheduledDate: 1 });

  // DEV-115: module theo loại chỉ thấy kế hoạch của tài sản thuộc loại mình.
  const byType = assetType ? plans.filter((p: any) => p.asset?.assetType === assetType) : plans;
  const filtered = department
    ? byType.filter((p: any) => p.asset?.department?._id?.toString() === department)
    : byType;

  return filtered.map(withIsOverdue);
};

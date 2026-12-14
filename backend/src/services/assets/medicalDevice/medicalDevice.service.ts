// services/assets/medicalDevice.service.ts
//
// MODULE MỚI — Quản lý Thiết bị Y tế, Giai đoạn 1: gắn/xem/sửa thông tin
// tuân thủ pháp lý cho 1 Asset đã tồn tại. KHÔNG có createAsset/deleteAsset
// riêng ở đây — Asset vẫn tạo/xoá qua API `Asset` sẵn có (module này chỉ
// "đính kèm" thêm 1 profile, đúng quan hệ 1-1 đã thiết kế).

import mongoose from "mongoose";
import { Asset } from "../../../models/assets/asset.model";
import { MedicalDeviceProfile } from "../../../models/medicalDevices/medicalDeviceProfile.model";
import ApiError from "../../../shared/errors/ApiError";
import { AssetType } from "../../../interfaces/assets/asset.interface";
import { resolveAssetType } from "../assetType.helper";
import {
  MEDICAL_DEVICE_PROFILE_UPDATE_WHITELIST,
  pickWhitelisted,
} from "../assets.constants";

const PROFILE_POPULATE = {
  path: "asset",
  select: "assetCode name category department status",
  populate: [
    { path: "category", select: "code name" },
    { path: "department", select: "code name" },
  ],
};

/**
 * 📌 CREATE — gắn profile thiết bị y tế cho 1 Asset đã tồn tại.
 * Validate: Asset phải tồn tại (isActive), CHƯA có profile nào khác (unique
 * 1-1), và nếu `requiresCalibration = true` thì `calibrationIntervalMonths`
 * bắt buộc phải có (ràng buộc phụ thuộc field khác — không diễn đạt được
 * gọn ở Zod, validate ở đây, cùng nguyên tắc `relatedAsset` bắt buộc theo
 * `subType` ở `document.service.ts`).
 */
export const createMedicalDeviceProfileService = async (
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
  // DEV-112: hồ sơ thiết bị y tế chỉ cho tài sản thuộc nhánh Thiết bị y tế
  // (trước đây gắn được vào cả máy CNTT — vd máy quét mã vạch TB-KD-2023-0003).
  if ((await resolveAssetType(asset)) !== AssetType.MEDICAL) {
    throw ApiError.badRequest("Chỉ tạo hồ sơ thiết bị y tế cho tài sản thuộc nhánh Thiết bị y tế");
  }

  const existed = await MedicalDeviceProfile.findOne({ asset: assetId });
  if (existed) {
    throw ApiError.badRequest(
      "Tài sản này đã có profile thiết bị y tế — dùng API cập nhật (PUT) thay vì tạo mới",
    );
  }

  if (payload.requiresCalibration && !payload.calibrationIntervalMonths) {
    throw ApiError.badRequest(
      "calibrationIntervalMonths bắt buộc khi requiresCalibration = true",
    );
  }

  const profile = await MedicalDeviceProfile.create({
    ...payload,
    asset: assetId,
    createdBy: userId,
    updatedBy: userId,
  });

  return profile.populate(PROFILE_POPULATE);
};

/**
 * 📌 GET — xem profile theo assetId.
 *
 * ⚠️ SỬA (theo yêu cầu đồng bộ khi review lại Giai đoạn 2): trước đây hàm
 * này KHÔNG kiểm tra `Asset.isActive` — khác với `createMedicalDeviceProfileService`
 * (có check). Nay đồng bộ: Asset đã bị vô hiệu hoá/xoá mềm thì coi như
 * không xem được profile qua đây nữa.
 */
export const getMedicalDeviceProfileService = async (assetId: any) => {
  if (!mongoose.Types.ObjectId.isValid(assetId)) {
    throw ApiError.badRequest("ID tài sản không hợp lệ");
  }

  const asset = await Asset.findOne({ _id: assetId, isActive: true });
  if (!asset) {
    throw ApiError.notFound("Không tìm thấy tài sản");
  }

  const profile = await MedicalDeviceProfile.findOne({
    asset: assetId,
  }).populate(PROFILE_POPULATE);

  if (!profile) {
    throw ApiError.notFound(
      "Tài sản này chưa có profile thiết bị y tế — dùng API tạo (POST) trước",
    );
  }

  return profile;
};

/**
 * 📌 UPDATE — chỉ nhận field trong whitelist (xem giải thích ở
 * `assets.constants.ts`). Không cho sửa `nextCalibrationDueDate` và các
 * field liên quan lịch kiểm định qua đây.
 *
 * ⚠️ SỬA (theo yêu cầu đồng bộ khi review lại Giai đoạn 2): bổ sung check
 * `Asset.isActive`, cùng lý do đã sửa ở `getMedicalDeviceProfileService`.
 */
export const updateMedicalDeviceProfileService = async (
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

  const safePayload = pickWhitelisted(
    payload,
    MEDICAL_DEVICE_PROFILE_UPDATE_WHITELIST,
  );

  // [MỚI] Đổi hạn giấy phép lưu hành thì phải cho phép cron cảnh báo lại từ
  // đầu cho ngày hạn MỚI, không giữ "đã gửi cảnh báo" của ngày hạn CŨ — cùng
  // lý do `warrantyAlertSentAt` ở `asset.service.ts::updateAssetService`.
  // Dùng `null` tường minh (khác `undefined`) để `Object.assign` bên dưới
  // ghi đè hẳn giá trị cũ, không chỉ bỏ qua key này.
  if ("licenseExpiredAt" in safePayload) {
    safePayload.licenseAlertSentAt = null;
  }

  const profile = await MedicalDeviceProfile.findOne({ asset: assetId });
  if (!profile) {
    throw ApiError.notFound(
      "Tài sản này chưa có profile thiết bị y tế — dùng API tạo (POST) trước",
    );
  }

  // Tính lại điều kiện requiresCalibration dựa trên giá trị SAU KHI update
  // (không chỉ dựa vào payload) — tránh trường hợp chỉ gửi
  // `calibrationIntervalMonths` mà không gửi lại `requiresCalibration`
  // (đã true từ trước) rồi tưởng nhầm là không cần validate.
  const nextRequiresCalibration =
    "requiresCalibration" in safePayload
      ? safePayload.requiresCalibration
      : profile.requiresCalibration;

  const nextCalibrationIntervalMonths =
    "calibrationIntervalMonths" in safePayload
      ? safePayload.calibrationIntervalMonths
      : profile.calibrationIntervalMonths;

  if (nextRequiresCalibration && !nextCalibrationIntervalMonths) {
    throw ApiError.badRequest(
      "calibrationIntervalMonths bắt buộc khi requiresCalibration = true",
    );
  }

  // DEV-152 (L5-10): `null` (client gửi "" hoặc null) = xoá giá trị đã nhập -> bỏ trường khỏi hồ sơ.
  for (const key of ["registrationNumber", "licenseExpiredAt"] as const) {
    if (safePayload[key] === null) {
      profile.set(key, undefined);
      delete safePayload[key];
    }
  }

  Object.assign(profile, safePayload);
  profile.updatedBy = userId;
  await profile.save();

  return profile.populate(PROFILE_POPULATE);
};

// models/assets/asset.model.ts
import { Schema, model, Types } from "mongoose";
import { AssetType, type IAsset } from "../../interfaces/assets/asset.interface";

export { AssetType };
/* ===== ENUM ===== */

export enum AssetStatus {
  IN_STOCK = "IN_STOCK", // trong kho, chưa cấp phát
  IN_USE = "IN_USE", // đang sử dụng
  UNDER_MAINTENANCE = "UNDER_MAINTENANCE", // đang sửa chữa/bảo trì
  RESERVED = "RESERVED", // đã duyệt cấp nhưng chưa bàn giao
  DISPOSED = "DISPOSED", // đã thanh lý
  LOST = "LOST", // thất lạc / mất
}


/* ===== SCHEMA ===== */

const AssetSchema = new Schema<IAsset>(
  {
    assetCode: {
      type: String,
      unique: true,
      index: true,
    },

    category: {
      type: Schema.Types.ObjectId,
      ref: "AssetCategory",
      required: true,
    },

    name: { type: String, required: true, trim: true },

    serialNumber: { type: String, trim: true },
    model: { type: String, trim: true },
    manufacturer: { type: String, trim: true },

    department: {
      type: Schema.Types.ObjectId,
      ref: "Department",
      required: true,
    },

    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },

    location: { type: String, trim: true },

    purchaseDate: { type: Date },
    purchasePrice: { type: Number, min: 0 },
    warrantyExpiredAt: { type: Date, index: true },
    supplier: { type: String, trim: true },

    // 🔗 Giai đoạn 4 — xem giải thích ở interface IAsset phía trên.
    maintenanceStartedAt: { type: Date },
    // DEV-152 (L5-02): trạng thái ngay trước khi vào bảo trì (IN_STOCK/IN_USE) để trả đúng chỗ khi sửa xong. Không có default: dữ liệu cũ (không có trường) coi như IN_USE, đúng hành vi cũ.
    statusBeforeMaintenance: { type: String, enum: [AssetStatus.IN_STOCK, AssetStatus.IN_USE] },
    warrantyAlertSentAt: { type: Date },

    // 🔗 Giai đoạn 5 — kiểm kê bằng QR code.
    lastInventoryCheckAt: { type: Date },
    lastInventoryCheckBy: { type: Schema.Types.ObjectId, ref: "User" },

    status: {
      type: String,
      enum: Object.values(AssetStatus),
      default: AssetStatus.IN_STOCK,
      index: true,
    },

    // DEV-112 (tách module, GĐ 1): bắt buộc. Dữ liệu cũ được gán bằng
    // `scripts/migrate-asset-type.ts` (chạy TRƯỚC khi deploy bản này).
    assetType: {
      type: String,
      enum: Object.values(AssetType),
      required: true,
    },

    isActive: { type: Boolean, default: true },

    specs: {
      type: Schema.Types.Mixed,
      default: {},
    },

    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User" },
    deletedAt: { type: Date, default: undefined },
  },
  // DEV-152 (L5-01): bật khoá phiên bản cho cả `save()` trên trường thường — nếu không Mongoose chỉ kiểm `__v` khi sửa MẢNG, nên 2 thao tác cấp phát/thu hồi đồng thời đều thành công và ghi trùng lịch sử.
  { timestamps: true, optimisticConcurrency: true },
);

/* ===== INDEX ===== */

AssetSchema.index({ department: 1, status: 1 });
AssetSchema.index({ category: 1, status: 1 });
AssetSchema.index({ assignedTo: 1 });
AssetSchema.index({ name: "text", assetCode: "text", serialNumber: "text" });

/**
 * DEV-018/IMP-024 (PERF-03 mở rộng phạm vi bởi RV07-02): Phase 10 gốc chỉ
 * ghi nhận `Document` thiếu index `isActive` cho dashboard — RV07-02 xác
 * nhận `Asset` có CÙNG gap (`assetDashboard.service.ts` lọc `{isActive:
 * true}` ở nhiều aggregate) mà trước đây KHÔNG có index nào chứa
 * `isActive`/`deletedAt`. Cùng shape với index tương ứng trên `Document`
 * (`document.model.ts`) cho nhất quán.
 */
AssetSchema.index({ isActive: 1, deletedAt: 1, createdAt: -1 });

// DEV-112: danh sách theo module (lọc loại + trạng thái, sắp mới nhất).
AssetSchema.index({ assetType: 1, status: 1, createdAt: -1 });

export const Asset = model<IAsset>("Asset", AssetSchema);

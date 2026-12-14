// models/signatures/signature.model.ts
//
// DEV-145 (2026-12-11) — một chữ ký tay (kèm tên in dưới chữ ký) cắt từ bản scan giấy đề xuất, thuộc một khoa/phòng.
// Một khoa/phòng có nhiều chữ ký (nhiều trưởng khoa, nhiều người lập); cùng một người có thể có nhiều ảnh (mỗi lần ký
// một khác) — trùng ảnh y hệt bị chặn bằng `imageSha256`.
//
// Ảnh lưu thẳng trong MongoDB (PNG ≤ 400 KB, `select: false`) thay vì thư mục `uploads/`: không có URL tĩnh để lộ,
// chỉ phục vụ qua API có xác thực. Ảnh nhỏ nên không cần object storage.
import { Schema, model } from "mongoose";
import type { ISignature } from "../../interfaces/signatures/signature.interface";
import { SIGNATURE_ROLES } from "../../shared/constants/signatureSlots";

const SignatureSchema = new Schema<ISignature>(
  {
    department: { type: Schema.Types.ObjectId, ref: "Department", required: true },
    role: { type: String, enum: SIGNATURE_ROLES, required: true },
    // Chức danh in trên giấy gốc ("Trưởng khoa", "Phụ trách khoa", "Phòng KHTH"...) — chỉ để tra cứu.
    roleLabel: { type: String, trim: true },
    signerName: { type: String, required: true, trim: true },

    image: {
      type: new Schema(
        {
          data: { type: Buffer, required: true },
          contentType: { type: String, default: "image/png" },
        },
        { _id: false },
      ),
      select: false,
    },
    imageSha256: { type: String, required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    imageBytes: { type: Number, required: true },

    // Truy ngược bản scan đã dùng.
    sourceFile: { type: String, trim: true },
    sourcePage: { type: Number },

    // `isActive=false`: không chọn được cho giấy MỚI, nhưng giấy đã gắn chữ ký này vẫn in đúng (không mất lịch sử).
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

// Danh sách chọn khi lập giấy: lọc theo khoa + vai trò + còn hiệu lực.
SignatureSchema.index({ department: 1, role: 1, isActive: 1 });
// Chặn trùng ảnh y hệt trong cùng khoa.
SignatureSchema.index({ department: 1, imageSha256: 1 }, { unique: true });

export const Signature = model<ISignature>("Signature", SignatureSchema);

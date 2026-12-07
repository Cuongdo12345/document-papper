// models/supplierStatements/supplierStatementMatch.model.ts
//
// DEV-133 (đợt 2) — kết quả đối chiếu: 1 phần chia (dòng bảng kê × khoa) ↔ các giấy đề xuất tương ứng.
// origin: AUTO (máy gợi ý), MANUAL (người sửa tay), GENERATED (giấy tạo từ chính dòng này — đợt 4).
// Chưa có service dùng ở đợt 2; API đối chiếu làm ở đợt 6.

import { Schema, model } from "mongoose";
import type { ISupplierStatementMatch } from "../../interfaces/supplierStatements/supplierStatement.interface";

const SupplierStatementMatchSchema = new Schema<ISupplierStatementMatch>(
  {
    statement: { type: Schema.Types.ObjectId, ref: "SupplierStatement", required: true },
    line: { type: Schema.Types.ObjectId, ref: "SupplierStatementLine", required: true },
    department: { type: Schema.Types.ObjectId, ref: "Department", required: true },
    documents: { type: [{ type: Schema.Types.ObjectId, ref: "Document" }], default: [] },
    origin: { type: String, enum: ["AUTO", "MANUAL", "GENERATED"], required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

SupplierStatementMatchSchema.index({ statement: 1, line: 1, department: 1 }, { unique: true });
SupplierStatementMatchSchema.index({ documents: 1 });

export const SupplierStatementMatch = model<ISupplierStatementMatch>("SupplierStatementMatch", SupplierStatementMatchSchema);

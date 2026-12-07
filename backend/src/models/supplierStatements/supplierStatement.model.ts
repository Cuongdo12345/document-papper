// models/supplierStatements/supplierStatement.model.ts
//
// DEV-133 (đợt 2) — đầu bảng kê công nợ nhà cung cấp, tách khỏi `documents`. Xem `interfaces/supplierStatements/`.

import { Schema, model } from "mongoose";
import type { ISupplierStatement } from "../../interfaces/supplierStatements/supplierStatement.interface";
import { STATEMENT_SECTION_KEYS, STATEMENT_STATUSES } from "../../shared/constants/supplierStatement.constants";

const SectionSchema = new Schema(
  {
    key: { type: String, enum: STATEMENT_SECTION_KEYS, required: true },
    sheetName: { type: String, required: true, trim: true },
    lineCount: { type: Number, required: true, min: 0 },
    totalComputed: { type: Number, required: true, min: 0 },
    totalOriginal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const SupplierStatementSchema = new Schema<ISupplierStatement>(
  {
    documentCode: { type: String, required: true },
    vendor: { type: Schema.Types.ObjectId, ref: "Vendor", required: true },
    vendorName: { type: String, required: true, trim: true },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    month: { type: Number, required: true, min: 1, max: 12 },
    status: { type: String, enum: STATEMENT_STATUSES, required: true, default: "DRAFT" },
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    confirmedAt: { type: Date, default: null },
    sourceFileName: { type: String, required: true, trim: true },
    sourceFile: { type: Schema.Types.ObjectId, ref: "Upload", default: null },
    sections: { type: [SectionSchema], required: true },
    totalAmount: { type: Number, required: true, min: 0 },
    ownerDepartment: { type: Schema.Types.ObjectId, ref: "Department", required: true },
    reconciliation: {
      status: { type: String, enum: ["OPEN", "LOCKED"], default: "OPEN" },
      lockedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
      lockedAt: { type: Date, default: null },
    },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

SupplierStatementSchema.index({ documentCode: 1 }, { unique: true });
// Mỗi (nhà cung cấp, năm, tháng) chỉ 1 bảng kê ĐANG HOẠT ĐỘNG (bản đã xoá mềm không chặn nhập lại) — thay index
// `statement_vendor_month_unique` trên `documents` (DEV-130 đợt 4).
SupplierStatementSchema.index(
  { vendor: 1, year: 1, month: 1 },
  { unique: true, name: "supplier_statement_vendor_month_unique", partialFilterExpression: { isActive: true } },
);
SupplierStatementSchema.index({ year: -1, month: -1 });

export const SupplierStatement = model<ISupplierStatement>("SupplierStatement", SupplierStatementSchema);

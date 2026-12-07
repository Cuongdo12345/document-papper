// models/supplierStatements/supplierStatementLine.model.ts
//
// DEV-133 (đợt 2) — 1 dòng bảng kê công nợ (trước nằm trong `Document.meta.lines`). Index phục vụ đối chiếu cuối
// tháng theo khoa / nhóm mặt hàng (DEV-133 mục 3.2, 6).

import { Schema, model } from "mongoose";
import type { ISupplierStatementLine } from "../../interfaces/supplierStatements/supplierStatement.interface";
import { STATEMENT_ITEM_GROUP_KEYS, STATEMENT_SECTION_KEYS } from "../../shared/constants/supplierStatement.constants";

const AllocationSchema = new Schema(
  {
    department: { type: Schema.Types.ObjectId, ref: "Department", required: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const SupplierStatementLineSchema = new Schema<ISupplierStatementLine>(
  {
    statement: { type: Schema.Types.ObjectId, ref: "SupplierStatement", required: true },
    vendor: { type: Schema.Types.ObjectId, ref: "Vendor", required: true },
    year: { type: Number, required: true },
    month: { type: Number, required: true },
    section: { type: String, enum: STATEMENT_SECTION_KEYS, required: true },
    rowNumber: { type: Number, required: true, min: 1 },
    date: { type: Date, required: true },
    rawDepartment: { type: String, default: "", trim: true },
    allocations: { type: [AllocationSchema], default: [] },
    description: { type: String, required: true, trim: true },
    unit: { type: String, default: "", trim: true },
    quantity: { type: Number, default: null },
    unitPrice: { type: Number, default: null },
    amount: { type: Number, required: true, min: 0 },
    note: { type: String, default: "" },
    group: { type: String, enum: STATEMENT_ITEM_GROUP_KEYS, required: true },
    warnings: { type: [String], default: [] },
  },
  { timestamps: true },
);

// Khoá dòng ổn định = (bảng kê, phần, hàng Excel) — giống `lineRowKey` ("VPP-18").
SupplierStatementLineSchema.index({ statement: 1, section: 1, rowNumber: 1 }, { unique: true });
SupplierStatementLineSchema.index({ year: 1, month: 1, "allocations.department": 1 });
SupplierStatementLineSchema.index({ year: 1, month: 1, group: 1 });

export const SupplierStatementLine = model<ISupplierStatementLine>("SupplierStatementLine", SupplierStatementLineSchema);

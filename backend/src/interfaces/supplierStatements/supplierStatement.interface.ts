import type { Types } from "mongoose";
import type {
  StatementItemGroup,
  StatementSectionKey,
  StatementStatus,
} from "../../shared/constants/supplierStatement.constants";

/**
 * DEV-133 (đợt 2, 2026-12-05) — bảng kê công nợ nhà cung cấp TÁCH khỏi `documents` (trước: `Document` category
 * STATEMENT, dữ liệu trong `meta` — DEV-130). User đổi quyết định để đối chiếu giấy ↔ bảng kê cuối tháng: mỗi dòng
 * cần chỗ riêng có index theo tháng/khoa/nhóm. Khuôn dữ liệu GIỮ ĐÚNG khuôn `meta` cũ (`statementMeta.validator.ts`)
 * để chuyển 1-1 và giữ nguyên hợp đồng API `/api/supplier-statements`.
 */

export type ReconciliationStatus = "OPEN" | "LOCKED";
export type StatementMatchOrigin = "AUTO" | "MANUAL" | "GENERATED";

export interface IStatementSection {
  key: StatementSectionKey;
  sheetName: string;
  lineCount: number;
  totalComputed: number;
  /** "Tổng cộng ghi trên PDF". */
  totalOriginal: number;
}

/** Đầu bảng kê — mỗi (nhà cung cấp, năm, tháng) 1 bản đang hoạt động. */
export interface ISupplierStatement {
  /** Mã `BK-…` (giữ dãy số cũ: Counter `STATEMENT-<khoa>-<năm>`). */
  documentCode: string;
  vendor: Types.ObjectId;
  vendorName: string;
  year: number;
  month: number;
  status: StatementStatus;
  confirmedBy?: Types.ObjectId | null;
  confirmedAt?: Date | null;
  sourceFileName: string;
  /** File Excel gốc (bản ghi `Upload`). */
  sourceFile?: Types.ObjectId | null;
  sections: IStatementSection[];
  totalAmount: number;
  /** Phòng quản lý bảng kê (KHTH-VTTBYT) — trước là `Document.department`. */
  ownerDepartment: Types.ObjectId;
  /** Đối chiếu giấy ↔ dòng của tháng (DEV-133 mục 6): OPEN = còn sửa, LOCKED = đã chốt. */
  reconciliation: {
    status: ReconciliationStatus;
    lockedBy?: Types.ObjectId | null;
    lockedAt?: Date | null;
  };
  isActive: boolean;
  deletedAt?: Date | null;
  deletedBy?: Types.ObjectId | null;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

/** 1 dòng bảng kê. `vendor`/`year`/`month` chép từ đầu bảng kê để lọc/đối chiếu nhanh không cần join. */
export interface ISupplierStatementLine {
  statement: Types.ObjectId;
  vendor: Types.ObjectId;
  year: number;
  month: number;
  section: StatementSectionKey;
  rowNumber: number;
  date: Date;
  rawDepartment: string;
  /** 1 phần tử = 1 khoa; nhiều = chia đều; rỗng = chưa gán (chỉ khi còn nháp). */
  allocations: { department: Types.ObjectId; amount: number }[];
  description: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string;
  group: StatementItemGroup;
  warnings: string[];
  createdAt?: Date;
  updatedAt?: Date;
}

/** Liên kết 1 phần chia (dòng × khoa) ↔ các giấy đề xuất tương ứng — kết quả đối chiếu (DEV-133 mục 3.3, 6). */
export interface ISupplierStatementMatch {
  statement: Types.ObjectId;
  line: Types.ObjectId;
  department: Types.ObjectId;
  documents: Types.ObjectId[];
  origin: StatementMatchOrigin;
  createdBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * FE-52 (DEV-130 đợt 5) — bảng kê công nợ nhà cung cấp. Khớp response của `/api/supplier-statements`
 * (`backend/src/services/documents/supplierStatement.service.ts`, `supplierStatementPreview.ts`), không suy đoán field.
 * Mã phần/nhóm/trạng thái mirror `backend/src/shared/constants/supplierStatement.constants.ts`.
 */

export type StatementSectionKey = "VPP" | "LINH_KIEN";
export type StatementStatus = "DRAFT" | "CONFIRMED";
export type StatementItemGroup =
  | "PRINT_SUPPLIES"
  | "REPAIR"
  | "NETWORK_ELECTRICAL"
  | "CAMERA_PHONE"
  | "PC_COMPONENTS"
  | "PERIPHERALS"
  | "OTHER";

export interface StatementAllocation {
  department: string;
  amount: number;
}

export interface StatementLine {
  /** `<phần>-<số hàng Excel>`, VD `VPP-12` — chỉ có ở chi tiết. */
  rowKey?: string;
  section: StatementSectionKey;
  rowNumber: number;
  date: string | null;
  rawDepartment: string;
  /** 1 phần tử = 1 khoa; nhiều = chia đều; rỗng = chưa gán khoa. */
  allocations: StatementAllocation[];
  description: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string;
  group: StatementItemGroup;
  warnings: string[];
}

export interface StatementSection {
  key: StatementSectionKey;
  sheetName: string;
  lineCount: number;
  totalComputed: number;
  totalOriginal: number | null;
}

export interface StatementSummary {
  id: string;
  documentCode: string;
  title: string;
  vendor: string | null;
  vendorName: string;
  year: number;
  month: number;
  status: StatementStatus;
  confirmedBy: string | null;
  confirmedAt: string | null;
  sourceFileName: string;
  hasSourceFile: boolean;
  sections: StatementSection[];
  totalAmount: number;
  lineCount: number;
  warningCount: number;
  unassignedCount: number;
  /** FE-53 (DEV-133 đợt 6): trạng thái đối chiếu tháng. */
  reconciliationStatus?: ReconciliationStatus;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Chỉ có ở kết quả `POST /import`: true khi ghi đè bản nháp cùng tháng. */
  replaced?: boolean;
}

export interface StatementDepartmentInfo {
  code: string;
  name: string;
  shortName: string | null;
  isActive: boolean;
}

export interface StatementDetail extends StatementSummary {
  updatedBy: string | null;
  lines: (StatementLine & { rowKey: string })[];
  departmentTotals: { department: string; amount: number }[];
  groupTotals: { group: StatementItemGroup; amount: number }[];
  unassignedAmount: number;
  departments: Record<string, StatementDepartmentInfo>;
  users: Record<string, { fullName: string | null; username: string }>;
}

export interface StatementIssue {
  level: "error" | "warning";
  section?: StatementSectionKey;
  message: string;
}

export interface StatementPreviewSection extends StatementSection {
  /** Tổng tính − tổng PDF (null khi không có tổng PDF). */
  difference: number | null;
  matched: boolean;
}

export interface StatementPreview {
  fileName: string;
  year: number | null;
  month: number | null;
  sections: StatementPreviewSection[];
  lines: (StatementLine & { errors: string[] })[];
  totalAmount: number;
  issues: StatementIssue[];
  errorCount: number;
  warningCount: number;
  unassignedCount: number;
  canSave: boolean;
  canConfirm: boolean;
  vendor: { id: string; name: string } | null;
  /** `linkCount`: số liên kết đối chiếu đang có của bản cũ — > 0 thì nhập đè bị chặn (DEV-151). */
  existing: { id: string; documentCode: string; status: StatementStatus; linkCount: number } | null;
}

export interface GetStatementsParams {
  year?: number;
  vendor?: string;
}

export interface GetStatementDetailParams {
  section?: StatementSectionKey;
  department?: string;
  group?: StatementItemGroup;
}

export interface UpdateStatementLineRequest {
  departmentIds?: string[];
  group?: StatementItemGroup;
  note?: string;
  rememberAlias?: boolean;
}

/* ===== FE-53 (DEV-133 đợt 6) — đối chiếu bảng kê ↔ giấy tờ. Khớp `reconciliationView` của
   `backend/src/services/documents/supplierStatementReconciliation.service.ts`. ===== */

export type ReconciliationStatus = "OPEN" | "LOCKED";
export type ReconcileGroupStatus = "MATCHED" | "AMOUNT_MISMATCH" | "LINE_ONLY" | "DOCUMENT_ONLY";
export type ReconcileKind = "INK_REFILL" | "INK_PART" | "REPAIR_SERVICE" | "REPAIR_PART" | "PROCUREMENT";
/** GENERATED: giấy tạo từ dòng; MANUAL: ghép tay; AUTO: máy ghép, đã lưu khi chốt; SUGGESTED: máy gợi ý (chưa lưu); null: chưa có giấy. */
export type ReconcileOrigin = "GENERATED" | "MANUAL" | "AUTO" | "SUGGESTED";

export interface ReconcilePart {
  key: string;
  lineId: string;
  rowKey: string;
  department: string;
  date: string;
  rawDepartment: string;
  description: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  lineAmount: number;
  amount: number;
  splitCount: number;
  group: StatementItemGroup;
  kind: ReconcileKind;
  kindLabel: string;
  expectedSubType: string;
  documents: string[];
  origin: ReconcileOrigin | null;
}

export interface ReconcileGroup {
  id: string;
  department: string;
  status: ReconcileGroupStatus;
  statementAmount: number;
  documentAmount: number;
  difference: number;
  parts: ReconcilePart[];
  documents: string[];
}

export interface ReconcileDepartmentRow {
  department: string;
  statementAmount: number;
  documentAmount: number;
  difference: number;
  partCount: number;
  unmatchedPartCount: number;
  mismatchedGroupCount: number;
  unmatchedDocumentCount: number;
}

export interface ReconcileDocument {
  id: string;
  documentCode: string;
  category: string;
  subType: string;
  title: string;
  department: string;
  date: string;
  content: string;
  amount: number;
  workflowStatus: string | null;
  referenceTo: string[];
}

export interface StatementReconciliation {
  statement: { id: string; documentCode: string; vendorName: string; year: number; month: number; status: StatementStatus; totalAmount: number };
  reconciliation: { status: ReconciliationStatus; lockedBy: string | null; lockedAt: string | null; canEdit: boolean };
  windowDays: number;
  summary: {
    statementAmount: number;
    documentAmount: number;
    difference: number;
    partCount: number;
    matchedPartCount: number;
    mismatchedPartCount: number;
    unmatchedPartCount: number;
    unmatchedDocumentCount: number;
    suggestedPartCount: number;
  };
  departments: ReconcileDepartmentRow[];
  groups: ReconcileGroup[];
  documents: Record<string, ReconcileDocument>;
  departmentsInfo: Record<string, { code: string; name: string; shortName: string | null }>;
  users: Record<string, { fullName: string | null; username: string }>;
}

export interface ReconcileMatchInput {
  rowKey: string;
  department: string;
  /** `[id…]` ghép tay; `[]` xác nhận không có giấy; `null` trả về cho máy gợi ý. */
  documents: string[] | null;
}

export interface UpdateStatementLineResult {
  line: StatementLine & { rowKey: string };
  rememberedAliases: string[];
  autoAssignedRowKeys: string[];
  summary: StatementSummary;
}

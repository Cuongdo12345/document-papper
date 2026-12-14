/**
 * Khớp `document.model.ts`/`document.interface.ts` thật (xác nhận qua source,
 * FE-04, 2026-09-05). `GET /documents` (list) VÀ `GET /documents/:id` (detail)
 * CÙNG populate `department`/`createdBy`/`referenceTo` (khác Users/Departments
 * — xem `documents.query.ts:findDocuments/getDocumentDetailService`).
 * `relatedAsset` KHÔNG được populate ở cả 2 endpoint — chỉ là ObjectId string.
 */

export const DOCUMENT_CATEGORIES = ["PROPOSAL", "REPORT", "REFERENCE"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_SUB_TYPES = [
  "PROPOSE_REPAIR",
  "PROPOSE_INK",
  "PROPOSE_PROCUREMENT",
  "CHECK_DAMAGE",
  "CONFIRM_STATUS",
  "MANUAL",
] as const;
export type DocumentSubType = (typeof DOCUMENT_SUB_TYPES)[number];

/** `subType` hợp lệ theo từng `category` — DOCUMENT_DOMAIN_MAP.md Mục 1 (CONFIRMED). */
export const SUB_TYPES_BY_CATEGORY: Record<DocumentCategory, DocumentSubType[]> = {
  PROPOSAL: ["PROPOSE_REPAIR", "PROPOSE_INK", "PROPOSE_PROCUREMENT"],
  REPORT: ["CHECK_DAMAGE", "CONFIRM_STATUS"],
  REFERENCE: ["MANUAL"],
};

/** `POST /documents/proposal` — endpoint hiện tại CHỈ tạo được PROPOSAL (DOCUMENT_DOMAIN_MAP.md Mục 3). */
export const CREATABLE_SUB_TYPES: DocumentSubType[] = SUB_TYPES_BY_CATEGORY.PROPOSAL;

export type WorkflowStatus = "pending" | "approved" | "rejected" | "cancelled" | "completed";
export const WORKFLOW_STATUSES: WorkflowStatus[] = ["pending", "approved", "rejected", "cancelled", "completed"];

export interface DocumentReferenceRef {
  _id: string;
  subType: string;
  title: string;
  documentCode: string;
  /** [DEV-142/FE-65] Chỉ có ở trang chi tiết (list không populate field này) — biên bản cần biết giấy đề xuất đã duyệt xong chưa. */
  workflowStatus?: WorkflowStatus;
}

/** Meta shape THEO SUBTYPE — CONFIRMED bằng dữ liệu thật (GET /documents?subType=...), KHÔNG suy đoán. */
/** Dạng CŨ của PROPOSE_REPAIR (trước FE-48); nay mọi giấy đề xuất dùng `ProcurementMeta` (bảng thiết bị). */
export interface RepairMeta {
  issue?: string;
  repairResult?: "REPAIRED" | "UNREPAIRABLE";
  [key: string]: unknown;
}
/** [FE-82] `deviceName`/`description` đều tuỳ chọn: giấy người dùng lập có `deviceName`; giấy sinh từ bảng kê (DEV-133) có thể chỉ có `description`. */
export interface ProcurementItem {
  deviceName?: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  note?: string;
}
/** Giấy đề xuất (sửa chữa, thay mực, dự trù) — khuôn A, FE-48. `note` in ở cột "Tình trạng"/"Ghi chú". */
export interface ProcurementMeta {
  /** [FE-48] Đơn vị trong câu dẫn khi khác tên khoa/phòng (VD "Bộ phận công nghệ thông tin"). */
  reportingUnit?: string;
  items: ProcurementItem[];
  totalAmount: number;
  [key: string]: unknown;
}
export interface InspectionItem {
  description?: string;
  deviceName?: string;
  quantity: number;
  unitPrice: number;
  totalPrice?: number;
  [key: string]: unknown;
}
/** Biên bản — khuôn B, FE-48. `items` là linh kiện/vật tư thay thế kèm chi phí (không in lên biên bản). */
export interface InspectionMeta {
  location?: string;
  participants?: { salutation?: string; fullName: string; position?: string }[];
  inspectedDevices?: string[];
  inspectionResult?: string;
  remedy?: string;
  /** [DEV-135] "Họ và tên người sử dụng" — chỉ in ở biên bản của khoa/phòng. */
  deviceUser?: string;
  /** Do API đặt, form không sửa: quyết định tài sản "sửa xong" hay "thanh lý" khi biên bản kiểm tra hư hỏng được duyệt. */
  repairResult?: "REPAIRED" | "UNREPAIRABLE";
  items?: InspectionItem[];
  [key: string]: unknown;
}
/** `meta` DTO là `z.record()` tự do — không có schema cứng, giữ index signature cho subType chưa có mẫu thật (MANUAL). */
export type DocumentMeta = RepairMeta | ProcurementMeta | InspectionMeta | Record<string, unknown>;

export interface Document {
  _id: string;
  documentCode: string;
  category: DocumentCategory;
  subType: DocumentSubType;
  title: string;
  isActive: boolean;
  /** `shortName` + người đại diện chỉ có ở trang chi tiết (DEV-134/135): form "Lập biên bản" dùng để tự điền địa điểm và người đại diện. */
  department: { _id: string; code: string; name: string; shortName?: string; representativeSalutation?: string; representativeName?: string } | null;
  createdBy: { _id: string; username: string; fullName: string } | null;
  workflowStatus: WorkflowStatus;
  workflowInstanceId?: string;
  relatedAsset?: string;
  referenceTo: DocumentReferenceRef[];
  meta: DocumentMeta;
  serviceDate?: string;
  actualCost?: number;
  signedBy: { role: string; user?: string; signedAt?: string }[];
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

/** Khớp `QueryDocumentDTO`. */
export interface GetDocumentsParams {
  page?: number;
  limit?: number;
  sortBy?: "createdAt" | "updatedAt" | "title" | "documentCode" | "serviceDate" | "actualCost";
  order?: "asc" | "desc";
  keyword?: string;
  /** [MỚI 2026-09-18, DEV-063] Tìm toàn văn (title+documentCode+nội dung/ghi chú trong `meta`) — tách riêng khỏi `keyword`, khi truyền field này backend BỎ QUA `sortBy`/`order` (sort theo mức độ liên quan). */
  fullTextSearch?: string;
  isActive?: boolean;
  category?: DocumentCategory;
  subType?: DocumentSubType;
  department?: string;
  createdBy?: string;
  relatedAsset?: string;
  workflowStatus?: WorkflowStatus;
  fromDate?: string;
  toDate?: string;
}

/**
 * Roadmap A4 (Document versioning) — 1 bản ghi lịch sử nội dung ĐÃ BỊ thay
 * thế (KHÔNG bao gồm nội dung hiện tại — dùng `Document.title`/`meta` cho
 * cái đó). `editedBy` = người đã TẠO RA nội dung này, KHÔNG PHẢI người đã
 * thay thế nó (xem comment gốc backend `updateDocumentService`).
 */
export interface DocumentVersion {
  _id: string;
  document: string;
  versionNumber: number;
  title: string;
  meta: DocumentMeta;
  editedBy: { _id: string; username: string; fullName: string } | null;
  editedAt: string;
  createdAt: string;
}

/**
 * Khớp `CreateDocumentDTO` — route `/documents/proposal` (tên route là lịch sử, nhận cả hai loại).
 * Trang tạo đề xuất gửi `PROPOSAL` (xem CREATABLE_SUB_TYPES); nút "Lập biên bản" (DEV-127/FE-50) gửi `REPORT`
 * kèm `referenceTo` = id giấy đề xuất.
 */
export interface CreateDocumentRequest {
  category: "PROPOSAL" | "REPORT";
  subType: DocumentSubType;
  title: string;
  department: string;
  meta?: Record<string, unknown>;
  relatedAsset?: string;
  /** Chỉ biên bản: id giấy đề xuất được lập biên bản. */
  referenceTo?: string;
  /** [DEV-139] Ngày ghi trên giấy `YYYY-MM-DD` (giờ VN), quá khứ được, tương lai bị từ chối. Không gửi = hôm nay. */
  createdAt?: string;
  /** [DEV-139] Giấy đã ký ngoài đời, ghi nhận hoàn tất ngay — chỉ ADMIN hoặc người có quyền nhập bù Excel. */
  markCompleted?: boolean;
}

/** Khớp `UpdateDocumentDTO` — `DOCUMENT_UPDATE_WHITELIST = ["title","meta"]`, KHÔNG field nào khác. */
export interface UpdateDocumentRequest {
  title?: string;
  meta?: Record<string, unknown>;
}

/* =========================================================================
   EXCEL (FE-15, roadmap Mục 20) — xác nhận trực tiếp `excel.service.ts`/
   `excel.controller.ts`. `GET /export/*` KHÔNG có `validateQuery` (0 Zod DTO,
   cùng gap đã ghi nhận ở Dashboard) — FE tự validate month/year đi CÙNG NHAU
   trước khi gọi.
========================================================================= */

/** `subType` export chỉ chấp nhận 3 giá trị PROPOSAL (`VALID_PROPOSAL_SUBTYPES`), KHÔNG phải toàn bộ `DocumentSubType`. */
export type DocumentExportSubType = "PROPOSE_REPAIR" | "PROPOSE_INK" | "PROPOSE_PROCUREMENT";

/** Khớp query thật của `exportDocumentsExcelPRO` — `department` bị controller GHI ĐÈ theo `req.user.department` nếu không phải ADMIN, FE vẫn gửi lên bình thường (server tự xử lý). */
export interface ExportDocumentsExcelParams {
  month?: number;
  year?: number;
  department?: string;
  status?: WorkflowStatus;
  /** Nhiều subType nối bằng dấu phẩy — khớp `String(subType).split(",")` ở service. */
  subType?: DocumentExportSubType[];
}

/** Preview row của `importDocumentsExcel` khi `dryRun:true` — `action` luôn 1 trong 2 (Document là DOMAIN DUY NHẤT hỗ trợ update qua import, khác Asset). */
export interface DocumentImportPreviewRow {
  row: number;
  action: "create" | "update";
  department: string;
  title: string;
  deviceName: string;
  willCreateReport: boolean;
}

/**
 * [DEV-128/FE-51] Chú thích "ô điền" của một dòng (khớp backend `PaperEdit`): câu in = `prefix` + giá trị + `suffix`.
 * Web dùng để cho gõ thẳng lên bản giấy mà không giữ câu chữ của mẫu.
 */
export type PaperEdit =
  | { field: "location"; prefix: string; suffix: string; value: string }
  | { field: "participant"; index: number; prefix: string; suffix: string; value: { salutation: string; fullName: string; position: string } }
  | { field: "device"; index: number; prefix: string; value: string }
  | { field: "inspectionResult"; prefix: string; value: string }
  | { field: "remedy"; prefix: string; value: string }
  | { field: "deviceUser"; prefix: string; value: string }
  | { field: "reportingUnit"; prefix: string; suffix: string; value: string };

/** [DEV-126/FE-49] Một khối nội dung của bản giấy (khớp backend `PaperBlock`). */
export type PaperBlock =
  | { type: "line"; text: string; indent: 0 | 1 | 2 | 3; spaceBefore?: boolean; edit?: PaperEdit }
  | { type: "table"; headers: string[]; rows: string[][]; editable?: boolean };

/** [DEV-126/FE-49] Mô hình bản giấy theo mẫu giấy của bệnh viện — `GET /documents/:id/paper`. */
export interface PaperModel {
  kind: "proposal" | "report";
  headerLeft: { org: string; unit: string };
  headerRight: { national: string; motto: string; placeDate?: string };
  title: string;
  subtitle?: string;
  /** [DEV-141] Gạch ngắn dưới tiêu đề phụ (biên bản): từ–đến theo tỉ lệ bề ngang chữ (0–1). */
  subtitleRule?: { from: number; to: number };
  blocks: PaperBlock[];
  /** Chuỗi rỗng = ô trống để căn ô kế tiếp sang phải. */
  signers: string[];
  signersBold: boolean;
  /** [DEV-145/FE-72] Chỉ giấy đề xuất. Song song với `signers`: ô ký chọn được chữ ký trong thư viện (`null` = không có). */
  signerSlots?: (SignatureSlot | null)[];
  /** [DEV-145/FE-72] Song song với `signers`: ảnh chữ ký đã gắn ở ô đó (`null` = chưa gắn, in chỗ trống để ký tay). */
  signatures?: (PaperSignatureImage | null)[];
}

/** [DEV-145/FE-72] Ô ký của giấy đề xuất, lưu ở `meta.signatures`. */
export type SignatureSlot = "khth" | "head" | "preparer";

/** [DEV-145/FE-72] Ảnh chữ ký nhúng trong `PaperModel` (data URI, đúng ảnh PDF sẽ in). */
export interface PaperSignatureImage {
  signatureId: string;
  signerName: string;
  width: number;
  height: number;
  dataUri: string;
}

/* =========================================================================
   [DEV-139/FE-56] Tạo giấy bằng bản giấy — `POST /documents/paper-draft` (khớp backend `paperDraft.service.ts`)
========================================================================= */

/** Nhắc chọn loại giấy của backend (`proposalTypeHints.ts`): chỉ nhắc, người nhập tự quyết. */
export interface ProposalHint {
  code: "LOOKS_LIKE_INK" | "LOOKS_LIKE_REPAIR" | "LOOKS_LIKE_PROCUREMENT" | "PRINTER_PART" | "COMPUTER_PART";
  level: "info" | "warning";
  message: string;
  /** Loại giấy nên dùng (khi nhắc đổi loại). */
  suggestedSubType?: DocumentSubType;
  /** Biên bản nên lập sau khi lưu giấy. */
  suggestedReportSubType?: DocumentSubType;
  /** Số thứ tự (từ 1) các dòng gây ra nhắc. */
  rows: number[];
}

export interface DraftDocumentRef {
  id: string;
  documentCode: string;
  title: string;
}

export interface PaperDraftRequest {
  category: "PROPOSAL" | "REPORT";
  subType: DocumentSubType;
  department: string;
  createdAt?: string;
  referenceTo?: string;
  /** [DEV-140] `meta` của giấy đề xuất CHƯA LƯU, dùng dựng biên bản lập cùng lúc (khi chưa có `referenceTo`). */
  referenceMeta?: Record<string, unknown>;
  meta?: Record<string, unknown>;
}

/** [DEV-140] Khoa/phòng của giấy nháp (điền sẵn địa điểm + người đại diện cho biên bản). */
export interface PaperDraftDepartment {
  name: string;
  code: string;
  shortName: string | null;
  representativeSalutation: string | null;
  representativeName: string | null;
}

export interface PaperDraftResult {
  department: PaperDraftDepartment;
  paper: PaperModel;
  hints: ProposalHint[];
  /** Giấy đã lưu cùng khoa + loại + ngày + trùng tên thiết bị. */
  duplicates: DraftDocumentRef[];
  /** Giấy thay mực cùng khoa + ngày (chỉ khi đang lập giấy thay mực có linh kiện máy in). */
  sameDayInkProposals: Array<DraftDocumentRef & { hasReport: boolean }>;
  /** Biên bản: giấy đề xuất đã có biên bản đang hoạt động. */
  existingReport: DraftDocumentRef | null;
}

/** Khớp `BulkFillReportsDTO` — điền hàng loạt thông tin biên bản. */
export interface BulkFillReportsRequest {
  ids: string[];
  location?: string;
  participants?: { salutation?: string; fullName: string; position?: string }[];
  remedy?: string;
  /** [DEV-134] Không gửi `location` + `true`: địa điểm từng biên bản tự lấy theo khoa/phòng của biên bản. */
  locationFromDepartment?: boolean;
  /** [DEV-135] `true`: biên bản của khoa/phòng được thêm dòng người đại diện (nếu khoa đã nhập) + "người sử dụng". */
  representativeFromDepartment?: boolean;
  /** Mặc định `true` ở backend: chỉ điền chỗ còn trống. */
  fillBlankOnly?: boolean;
}

export interface BulkFillReportsResult {
  updatedIds: string[];
  /** Hợp lệ nhưng không có gì để điền. */
  unchangedIds: string[];
  failed: { id: string; message: string }[];
}

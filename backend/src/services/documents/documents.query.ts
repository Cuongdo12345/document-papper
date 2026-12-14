import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import ApiError from "../../shared/errors/ApiError";
import type { ClientSession } from "mongoose";

export const createDocument = async (data: any, session?: ClientSession) => {
  const [doc] = await Document.create([data], { session });
  return doc;
};

export const findDocumentById = (id: any) => {
  return Document.findById(id);
};

export const findActiveDocument = (id: any) => {
  return Document.findOne({ _id: id, isActive: true });
};

/**
 * 🔗 GIAI ĐOẠN 3 (module Asset) — kiểm tra 1 asset có đang tồn tại đề xuất
 * sửa chữa (`PROPOSE_REPAIR`) nào CHƯA DUYỆT XONG (`workflowStatus: "pending"`)
 * hay không. Dùng để chặn tạo đề xuất sửa chữa TRÙNG LẶP cho cùng 1 asset
 * khi đề xuất trước còn đang chờ duyệt — tránh 2 luồng workflow độc lập
 * cùng tranh nhau đổi trạng thái 1 asset (VD: đề xuất A duyệt xong trước,
 * chuyển asset sang UNDER_MAINTENANCE, rồi đề xuất B duyệt xong sau đó lại
 * cố set UNDER_MAINTENANCE lần nữa — vô nghĩa và dễ gây nhầm lẫn báo cáo).
 *
 * `session` MỚI (DEV-045, 2026-09-12 — RV05-07 TOCTOU): tham số optional để
 * gọi được TỪ BÊN TRONG 1 transaction (`createDocumentService`), cùng
 * pattern `createDocument()` ở trên + ARCH-21 (`excelImport.service.ts`) — đọc qua
 * đúng `session` của transaction đang tạo document, thay vì đọc rời rạc
 * ngoài transaction (window TOCTOU rộng hơn).
 */
export const findPendingRepairProposalForAsset = (assetId: any, session?: ClientSession) => {
  return Document.findOne({
    relatedAsset: assetId,
    subType: DocumentSubType.PROPOSE_REPAIR,
    workflowStatus: "pending",
    isActive: true,
  }).session(session ?? null);
};

/**
 * DEV-127 (2026-12-03) — biên bản ĐANG HOẠT ĐỘNG cùng loại đã tham chiếu 1 giấy đề xuất chưa?
 * Dùng để chặn lập biên bản thứ 2 cho cùng đề xuất (user chốt: 1 biên bản đang hoạt động / đề xuất,
 * khớp cách nhập Excel ở `excelImport.service.ts`). Gọi TRONG transaction (cùng pattern với
 * `findPendingRepairProposalForAsset`).
 */
export const findActiveReportForProposal = (
  proposalId: any,
  subType: DocumentSubType,
  session?: ClientSession,
) => {
  return Document.findOne({
    category: DocumentCategory.REPORT,
    subType,
    referenceTo: proposalId,
    isActive: true,
  })
    .select("documentCode")
    .session(session ?? null);
};

/**
 * Gộp pattern lặp lại giữa Update/Delete (Duplicate Logic #1):
 * findDocumentById → check `!document || !document.isActive` → throw
 * notFound. Gọi hàm này SAU khi đã `validateObjectId(id)` ở service.
 */
export const getActiveDocumentOrFail = async (id: any) => {
  const document = await findDocumentById(id);

  if (!document || !document.isActive) {
    throw ApiError.notFound("Không tìm thấy");
  }

  return document;
};

export const countDocuments = (filter: any) => {
  return Document.countDocuments(filter);
};

/**
 * `options.projection` MỚI (DEV-063, tuỳ chọn) — chỉ dùng khi search toàn
 * văn (`$text`) cần project thêm field ảo `score: {$meta:"textScore"}` để
 * `.sort()` theo mức độ liên quan (MongoDB yêu cầu field điểm phải nằm
 * trong projection mới sort theo `$meta:"textScore"` được). Không truyền →
 * `.find(filter)` giữ nguyên hành vi cũ (mọi field, không đổi so với trước).
 */
export const findDocuments = (filter: any, options: any) => {
  return Document.find(filter, options.projection)
    .populate("department", "code name")
    .populate("createdBy", "username fullName")
    // Sửa Duplicate/Inconsistent Logic #3: giới hạn field populate
    // `referenceTo` giống hệt Detail (`getDocumentDetailService`) — trước
    // đây List chỉ lấy `subType`, Detail lấy full document con, không rõ chủ
    // đích. Nay đồng bộ 1 mức chi tiết cho cả 2 API.
    .populate("referenceTo", "subType title documentCode")
    .sort(options.sort)
    .skip(options.skip)
    .limit(options.limit)
    .lean();
};

/* ===============================
   SOFT-DELETE MANY BY FILTER
=============================== */
/**
 * DEV-006/IMP-006 (H-06=ISS-02=RV05-05): thay `deleteDocumentsByFilter`
 * (hard `deleteMany`) cũ — hard-delete để lại dangling reference vĩnh viễn ở
 * WorkflowInstance.documentId/Document.referenceTo/Notification.resourceId
 * vì row Document biến mất hoàn toàn. Nay soft-delete hàng loạt, ĐỒNG BỘ 3
 * field với `deleteDocumentService()` (xoá đơn lẻ) — document vẫn tồn tại
 * trong DB nên các reference trên KHÔNG còn dangling (populate vẫn trả về
 * document, chỉ `isActive=false` thay vì null).
 */
// BR-11 (DEV-098): thêm `session` (optional) để xoá theo tháng ghi Document +
// UserAudit trong CÙNG 1 transaction.
export const softDeleteDocumentsByFilter = (query: any, deletedBy: any, session?: ClientSession) => {
  return Document.updateMany(
    query,
    { $set: { isActive: false, deletedAt: new Date(), deletedBy } },
    { session },
  );
};

/**
 * BR-11 (DEV-098, 2026-09-29) — "tài liệu đang có workflow CHỜ DUYỆT THẬT".
 *
 * ⚠️ KHÔNG dùng riêng `workflowStatus === "pending"`: field này có
 * `default: "pending"` trong schema nên tài liệu CHƯA TỪNG gửi duyệt cũng là
 * "pending" (DB dev: 270/278 tài liệu, không cái nào có workflow thật). Trước
 * đây xoá đơn lẻ dùng điều kiện đó nên MỌI tài liệu chưa gửi duyệt đều bị
 * chặn xoá với thông báo sai. Chỉ tài liệu ĐÃ gửi duyệt mới có
 * `workflowInstanceId` (`submitWorkflow` gán cùng transaction với việc tạo
 * WorkflowInstance; approve/reject/cancel/complete cập nhật `workflowStatus`
 * cùng transaction) → 2 field này đủ xác định, không cần query WorkflowInstance.
 */
export const PENDING_WORKFLOW_FILTER = {
  workflowStatus: "pending",
  workflowInstanceId: { $ne: null },
} as const;

export const hasPendingWorkflow = (document: { workflowStatus?: string; workflowInstanceId?: unknown }) =>
  document.workflowStatus === "pending" && document.workflowInstanceId != null;

/**
 * BR-11 (DEV-098): trong số `proposalIds`, trả về các đề xuất đang có ÍT NHẤT
 * 1 REPORT active tham chiếu — 1 truy vấn `distinct` duy nhất thay vì gọi
 * `countReportsByProposal` tuần tự cho từng đề xuất (N+1). Cùng điều kiện với
 * `countReportsByProposal` (REPORT, isActive, `referenceTo` chứa proposal).
 */
export const findProposalIdsWithActiveReports = async (proposalIds: any[], session?: ClientSession) => {
  if (proposalIds.length === 0) return [];
  const referenced = await Document.distinct(
    "referenceTo",
    { category: DocumentCategory.REPORT, isActive: true, referenceTo: { $in: proposalIds } },
  ).session(session ?? null);
  const inScope = new Set(proposalIds.map(String));
  return referenced.filter((id: any) => inScope.has(String(id)));
};

/**
 * Lấy `_id` của các Document khớp filter — dùng để xác định phần nào trong
 * batch "xoá theo tháng" cần loại trừ (xem `findProposalIdsWithActiveReports`
 * ở `document.service.ts`).
 */
export const findDocumentIdsByFilter = (query: any, session?: ClientSession) => {
  return Document.distinct("_id", query).session(session ?? null);
};

/* ===============================
   FIND PROPOSAL
=============================== */
export const findProposalById = (id: any) => {
  return Document.findOne({
    _id: id,
    category: DocumentCategory.PROPOSAL,
    isActive: true,
  })
    .populate("department", "name code")
    .populate("createdBy", "fullName username")
    .lean();
};

/* ===============================
   FIND REPORTS BY PROPOSAL
=============================== */
export const findReportsByProposal = (proposalId: any) => {
  return Document.find({
    referenceTo: proposalId,
    category: DocumentCategory.REPORT,
    subType: { $in: [DocumentSubType.CHECK_DAMAGE, DocumentSubType.CONFIRM_STATUS] }, // bỏ hardcode 1 giá trị
    isActive: true,
  })
    .populate("department", "name code")
    .populate("createdBy", "fullName username")
    .sort({ createdAt: 1 })
    .lean();
};

/**
 * Đếm số REPORT còn đang active tham chiếu tới 1 PROPOSAL — dùng để chặn xoá
 * PROPOSAL khi vẫn còn REPORT tham chiếu (Missing Validation #5, lỗ hổng
 * nghiêm trọng nhất module theo phân tích Business), tránh để lại dữ liệu mồ
 * côi (`Document.referenceTo` trỏ tới 1 document đã bị soft-delete).
 */
export const countReportsByProposal = (proposalId: any) => {
  return Document.countDocuments({
    referenceTo: proposalId,
    category: DocumentCategory.REPORT,
    isActive: true,
  });
};

/* ===============================
   FIND DOCUMENT (INCLUDING DELETED)
=============================== */
export const findDocumentIncludeDeleted = (id: any) => {
  return Document.findOne({ _id: id }).select("+deletedAt +deletedBy");
};


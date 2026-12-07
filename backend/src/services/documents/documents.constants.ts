import { DocumentCategory } from "../../models/documents/document.model";

/**
 * DEV-130 (đợt 1) — các category là GIẤY TỜ NGHIỆP VỤ (đề xuất, biên bản, tài
 * liệu tham khảo). Mọi chỗ liệt kê/thống kê tài liệu dùng hằng số này thay vì
 * tự lọc, để thêm loại mới (như `STATEMENT` — bảng kê công nợ, DEV-130; đã chuyển ra
 * bảng riêng ở DEV-133) KHÔNG tự lọt vào
 * danh sách, dashboard, xuất Excel của giấy tờ. Muốn một loại mới hiện ở các
 * nơi đó thì thêm vào ĐÚNG MỘT chỗ này.
 */
export const OPERATIONAL_DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  DocumentCategory.PROPOSAL,
  DocumentCategory.REPORT,
  DocumentCategory.REFERENCE,
];

export const DOCUMENT_UPDATE_WHITELIST = [
  "title",
  "meta"
] as const;

/**
 * Danh sách field được phép filter trực tiếp (exact-match) ở API List
 * (`getAllDocumentsService`) và Delete theo tháng (`deleteDocumentsByMonthService`).
 * Dùng chung qua `buildDocumentFilter` (documents.mapper.ts) để tránh:
 *  - Duplicate Logic #2 (2 nơi tự viết lại filter tương tự nhau)
 *  - Missing Validation #1 (`Object.assign(filter, filters)` đưa thẳng query
 *    param lạ vào MongoDB filter — rủi ro NoSQL injection)
 */
export const FILTERABLE_DOCUMENT_FIELDS = [
  "category",
  "subType",
  "department",
  "workflowStatus",
  "createdBy",
  "relatedAsset",  // ← nếu không có dòng này, filter sẽ bị bỏ qua dù truyền query
] as const;
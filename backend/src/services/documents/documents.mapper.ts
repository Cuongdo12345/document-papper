import { Types } from "mongoose";
import ApiError from "../../shared/errors/ApiError";
import {
  FILTERABLE_DOCUMENT_FIELDS,
  OPERATIONAL_DOCUMENT_CATEGORIES,
} from "./documents.constants";
// DEV-010 — di chuyển sang shared/utils để Departments/RBAC/Assets dùng
// chung; re-export tại đây để không phải sửa import ở nơi khác đang dùng
// `escapeRegex` từ file này (`document.service.ts`).
export { escapeRegex } from "../../shared/utils/regex.util";

/**
 * Chuẩn hoá `referenceTo` thành mảng ObjectId để khớp schema DB
 * (`Document.referenceTo: [ObjectId]`).
 *
 * QUYẾT ĐỊNH NGHIỆP VỤ đã chốt (theo ghi chú để ngỏ ở `documents.dto.ts` +
 * phân tích Business trước): mỗi REPORT chỉ tham chiếu ĐÚNG 1 PROPOSAL (quan
 * hệ 1-1). DB vẫn giữ kiểu mảng (`[ObjectId]`) để không phải migrate schema
 * ngay, nhưng ở tầng application, hàm này CHỈ chấp nhận 1 giá trị đơn hoặc
 * mảng đúng 1 phần tử — nếu nhận mảng nhiều phần tử, throw lỗi rõ ràng thay
 * vì âm thầm xử lý sai (Logic Bug #4 gốc: `validateReference` gọi
 * `Document.findById(referenceTo)` với cả mảng, hành vi không xác định).
 */
export const buildReferenceArray = (referenceTo: any): Types.ObjectId[] => {
  if (!referenceTo) return [];

  if (Array.isArray(referenceTo)) {
    if (referenceTo.length > 1) {
      throw ApiError.badRequest(
        "Chỉ được tham chiếu tối đa 1 document (referenceTo)"
      );
    }
    if (referenceTo.length === 0) return [];
    return [new Types.ObjectId(referenceTo[0])];
  }

  return [new Types.ObjectId(referenceTo)];
};

/**
 * Build filter MongoDB cho Document CHỈ từ danh sách field đã whitelist
 * (`FILTERABLE_DOCUMENT_FIELDS`) — thay cho `Object.assign(filter, filters)`
 * (Missing Validation #1 — NoSQL injection risk) và thay cho việc mỗi nơi
 * (`getAllDocumentsService`, `deleteDocumentsByMonthService`) tự viết lại
 * cùng 1 logic filter tương tự (Duplicate Logic #2).
 */
export const buildDocumentFilter = (
  input: Record<string, any>
): Record<string, any> => {
  const filter: Record<string, any> = {};

  for (const field of FILTERABLE_DOCUMENT_FIELDS) {
    const value = input?.[field];
    if (value !== undefined && value !== null && value !== "") {
      filter[field] = value;
    }
  }

  // DEV-130 (đợt 1): không chọn category thì CHỈ lấy giấy tờ nghiệp vụ — để loại
  // mới thêm vào enum sau này không tự lọt vào danh sách tài liệu và nhất là KHÔNG
  // bị `deleteDocumentsByMonthService` xoá nhầm. Chọn rõ category thì giữ nguyên
  // giá trị đó (DTO đã kiểm thuộc enum). [DEV-133 đợt 5] Bảng kê công nợ đã ra bảng riêng.
  if (filter.category === undefined) {
    filter.category = { $in: [...OPERATIONAL_DOCUMENT_CATEGORIES] };
  }

  return filter;
};
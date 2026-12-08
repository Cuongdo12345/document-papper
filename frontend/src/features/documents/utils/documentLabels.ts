import type { DocumentCategory, DocumentSubType, WorkflowStatus } from "@/types/document.types";

/** Nhãn tiếng Việt dùng ở danh sách Tài liệu + khung xem nhanh (trước đây khai báo cục bộ trong `DocumentsListPage`). */
export const CATEGORY_LABEL: Record<DocumentCategory, string> = {
  PROPOSAL: "Đề xuất",
  REPORT: "Biên bản",
  REFERENCE: "Tham khảo",
};

export const SUB_TYPE_LABEL: Record<DocumentSubType, string> = {
  PROPOSE_REPAIR: "Đề xuất sửa chữa",
  PROPOSE_INK: "Đề xuất thay mực",
  PROPOSE_PROCUREMENT: "Đề xuất mua sắm/dự trù",
  CHECK_DAMAGE: "Kiểm tra hư hỏng",
  CONFIRM_STATUS: "Xác nhận tình trạng",
  MANUAL: "Hướng dẫn",
};

export const WORKFLOW_STATUS_LABEL: Record<WorkflowStatus, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Từ chối",
  cancelled: "Đã huỷ",
  completed: "Hoàn tất",
};

// services/dashboard/workflowDashboard.service.ts
//
// Roadmap B1 — "Dashboard riêng Đề xuất trễ hạn" cho quản lý theo dõi. Chỉ
// PHÂN TRANG lại kết quả của `findOverdueWorkflowInstances()`
// (`workflowSlaAlerts.service.ts`) — không tính toán lại "cái gì quá hạn"
// lần thứ 2 (logic đó đã dùng chung cho cả cron VÀ dashboard này).

import { findOverdueWorkflowInstances } from "../documents/workflowSlaAlerts.service";

// BR-05 (DEV-094): `page`/`limit` đã parse + clamp ở controller
// (`parsePaginationQuery`, tối đa 100) — trước đây nhận `req.query` thô,
// `limit` không có trần.
export const getOverdueApprovalsListService = async ({
  page: pageNumber,
  limit: pageSize,
  departmentId,
}: {
  page: number;
  limit: number;
  /**
   * DEV-154 (L7-01): chỉ lấy tài liệu của khoa này. Bỏ trống = mọi khoa (chỉ dành cho người có
   * `DASHBOARD_VIEW_ALL_DEPARTMENTS`/ADMIN — controller quyết định). Truyền chuỗi rỗng nghĩa là "người xem không có khoa" → không có gì.
   */
  departmentId?: string;
}) => {
  const all = await findOverdueWorkflowInstances();
  const overdue = departmentId === undefined ? all : all.filter((o) => !!departmentId && o.info.documentDepartmentId === departmentId);
  const total = overdue.length;
  const skip = (pageNumber - 1) * pageSize;
  const data = overdue.slice(skip, skip + pageSize).map((o) => o.info);

  return {
    data,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize) || 1,
    },
  };
};

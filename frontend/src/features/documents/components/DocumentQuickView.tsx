import type { ReactNode } from "react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { WorkflowStatusBadge } from "@/features/documents/components/WorkflowStatusBadge";
import { CATEGORY_LABEL, SUB_TYPE_LABEL } from "@/features/documents/utils/documentLabels";
import type { Document } from "@/types/document.types";

interface DocumentQuickViewProps {
  document: Document;
  /** Nút bên dưới (vd "Mở chi tiết", "Sửa") — trang tự bọc PermissionGuard, component này không quyết quyền. */
  actions?: ReactNode;
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");

/**
 * [FE-58 GĐ7] Nội dung khung xem nhanh 1 tài liệu ở trang danh sách. Chỉ dùng dữ liệu dòng đã có
 * (`GET /documents` đã populate khoa + người tạo) — không gọi API thêm, nên không có quyền/endpoint mới.
 */
export function DocumentQuickView({ document: doc, actions }: DocumentQuickViewProps) {
  const rows: [string, ReactNode][] = [
    ["Loại", `${CATEGORY_LABEL[doc.category]} · ${SUB_TYPE_LABEL[doc.subType]}`],
    ["Khoa/Phòng", doc.department?.name ?? "—"],
    ["Người tạo", doc.createdBy?.fullName ?? "—"],
    ["Ngày tạo", formatDate(doc.createdAt)],
    ["Cập nhật", formatDate(doc.updatedAt)],
  ];
  if (doc.serviceDate) rows.push(["Ngày thực hiện", formatDate(doc.serviceDate)]);
  if (typeof doc.actualCost === "number") rows.push(["Chi phí thực tế", `${doc.actualCost.toLocaleString("vi-VN")} đ`]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <WorkflowStatusBadge status={doc.workflowStatus} />
        {!doc.isActive && <StatusBadge variant="default">Đã ẩn</StatusBadge>}
      </div>
      <div>
        <h3 className="text-base font-semibold leading-snug text-foreground">{doc.title}</h3>
        <p className="mt-1 font-mono text-xs text-muted-foreground">{doc.documentCode}</p>
      </div>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

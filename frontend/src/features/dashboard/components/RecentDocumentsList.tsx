import { Link } from "react-router-dom";
import { DataTable, type DataTableColumn } from "@/components/shared/DataTable";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TwoLineCell } from "@/components/shared/TwoLineCell";
import { WorkflowStatusBadge } from "@/features/documents/components/WorkflowStatusBadge";
import type { Document, DocumentCategory } from "@/types/document.types";

interface RecentDocumentsListProps {
  documents: Document[];
  /** [FE-67] Ẩn cột Khoa/Phòng khi danh sách đã thuộc đúng 1 khoa (cột chỉ lặp một giá trị — và backend khoa chưa trả tên khoa). */
  hideDepartment?: boolean;
}

/** Chỉ 3 giá trị, ổn định (`DOCUMENT_CATEGORIES`) — không cần import label map đầy đủ từ `DocumentsListPage.tsx` (không export) cho widget gọn này. */
const CATEGORY_LABEL: Record<DocumentCategory, string> = {
  PROPOSAL: "Đề xuất",
  REPORT: "Biên bản",
  REFERENCE: "Tham khảo",
};

/** FE-09 — "5 tài liệu mới nhất", dùng cho cả Admin Summary lẫn Department Summary (cùng shape `recentDocuments: Document[]`). */
export function RecentDocumentsList({ documents, hideDepartment }: RecentDocumentsListProps) {
  // [FE-58] Ô "Tài liệu" 2 dòng (tiêu đề + mã) và nhãn trạng thái duyệt có chấm — cùng kiểu bảng danh sách Tài liệu (GĐ7).
  const columns: DataTableColumn<Document>[] = [
    {
      key: "title",
      header: "Tài liệu",
      className: "max-w-80",
      render: (row) => (
        <TwoLineCell
          title={
            <Link to={`/app/documents/${row._id}`} className="hover:text-primary link-hover" title={row.title}>
              {row.title}
            </Link>
          }
          sub={row.documentCode}
        />
      ),
    },
    { key: "category", header: "Loại", render: (row) => <StatusBadge variant="default">{CATEGORY_LABEL[row.category]}</StatusBadge> },
    {
      key: "department",
      header: "Khoa/Phòng",
      className: "max-w-44 truncate",
      render: (row) => (
        <span className="block truncate" title={row.department?.name}>
          {row.department?.name ?? "—"}
        </span>
      ),
    },
    { key: "workflowStatus", header: "Trạng thái", render: (row) => <WorkflowStatusBadge status={row.workflowStatus} /> },
    {
      key: "createdBy",
      header: "Người tạo",
      className: "max-w-36 truncate",
      render: (row) => (
        <span className="block truncate" title={row.createdBy?.fullName}>
          {row.createdBy?.fullName ?? "—"}
        </span>
      ),
    },
    { key: "createdAt", header: "Ngày tạo", render: (row) => new Date(row.createdAt).toLocaleDateString("vi-VN") },
  ];

  const visibleColumns = hideDepartment ? columns.filter((c) => c.key !== "department") : columns;
  return <DataTable columns={visibleColumns} data={documents} keyExtractor={(row) => row._id} emptyTitle="Chưa có tài liệu nào" />;
}

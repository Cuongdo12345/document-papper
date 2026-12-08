import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download, Upload } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { FilterBar } from "@/components/shared/FilterBar";
import { DataTable, type DataTableColumn } from "@/components/shared/DataTable";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TableCard } from "@/components/shared/TableCard";
import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { PERMISSIONS } from "@/constants/permissions";
import { downloadSupplierStatementTemplate } from "@/api/supplierStatement.api";
import { useSupplierStatements } from "@/features/supplierStatements/hooks/useSupplierStatements";
import {
  STATUS_LABELS,
  formatMoney,
  formatMonth,
  sectionTotal,
} from "@/features/supplierStatements/utils/statementLabels";
import { parseBlobExportError, triggerBrowserDownload } from "@/utils/downloadBlob";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { StatementSummary } from "@/types/supplierStatement.types";

const FIRST_YEAR = 2024;
const SELECT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Năm hiện tại → FIRST_YEAR (mới nhất trước). */
function yearOptions(now = new Date()): number[] {
  const years: number[] = [];
  for (let y = now.getFullYear(); y >= FIRST_YEAR; y--) years.push(y);
  return years;
}

/** FE-52 phần 2 — `/app/supplier-statements`: danh sách bảng kê theo năm, mỗi tháng 1 dòng. */
export function SupplierStatementsListPage() {
  const navigate = useNavigate();
  const [year, setYear] = useState<number | "">(new Date().getFullYear());
  const [downloading, setDownloading] = useState(false);
  const query = useSupplierStatements({ year: year === "" ? undefined : year });
  const statements = query.data ?? [];
  const yearTotal = statements.reduce((a, s) => a + s.totalAmount, 0);

  async function handleDownloadTemplate() {
    setDownloading(true);
    try {
      const res = await downloadSupplierStatementTemplate();
      triggerBrowserDownload(res.data, "Mau bang ke cong no.xlsx");
    } catch (err) {
      toast.error(await parseBlobExportError(err));
    } finally {
      setDownloading(false);
    }
  }

  const columns: DataTableColumn<StatementSummary>[] = [
    {
      key: "month",
      header: "Tháng",
      // Mã bảng kê để dòng phụ dưới tháng (bảng đủ cột "Cần xem" ở màn 1280px — ảnh chụp FE-52 phần 5).
      render: (row) => (
        <div>
          <Link to={`/app/supplier-statements/${row.id}`} className="font-medium text-primary hover:underline">
            {formatMonth(row.month, row.year)}
          </Link>
          <div className="text-xs text-muted-foreground">{row.documentCode}</div>
        </div>
      ),
    },
    { key: "vendorName", header: "Nhà cung cấp", wrap: true, render: (row) => row.vendorName },
    // [FE-58 GĐ8] VPP/Linh kiện ẩn khi màn hẹp — số tiền từng phần xuống dòng phụ dưới "Tổng cộng".
    { key: "vpp", header: "VPP và sửa chữa", hideBelow: "xl", className: "text-right", render: (row) => formatMoney(sectionTotal(row.sections, "VPP")) },
    { key: "lk", header: "Linh kiện", hideBelow: "xl", className: "text-right", render: (row) => formatMoney(sectionTotal(row.sections, "LINH_KIEN")) },
    {
      key: "totalAmount",
      header: "Tổng cộng",
      className: "text-right",
      render: (row) => (
        <div>
          <span className="font-semibold">{formatMoney(row.totalAmount)}</span>
          <div className="mt-0.5 text-xs font-normal text-muted-foreground xl:hidden">
            VPP {formatMoney(sectionTotal(row.sections, "VPP"))} · LK {formatMoney(sectionTotal(row.sections, "LINH_KIEN"))}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      render: (row) => <StatusBadge variant={STATUS_LABELS[row.status].variant}>{STATUS_LABELS[row.status].label}</StatusBadge>,
    },
    {
      key: "checks",
      header: "Cần xem",
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.unassignedCount > 0 && (
            <StatusBadge variant="destructive" title="Dòng chưa gán khoa — chặn xác nhận">
              {row.unassignedCount} chưa gán khoa
            </StatusBadge>
          )}
          {row.warningCount > 0 && (
            <StatusBadge variant="warning" title="Cảnh báo không chặn lưu (đơn giá lệch, giá gộp...)">
              {row.warningCount} cảnh báo
            </StatusBadge>
          )}
          {row.unassignedCount === 0 && row.warningCount === 0 && <span className="text-xs text-muted-foreground">—</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bảng kê công nợ"
        description="Bảng kê hằng tháng của nhà cung cấp: đối chiếu tổng với bản gốc, chia tiền theo khoa/phòng."
        breadcrumb={[{ label: "Nhà cung cấp" }, { label: "Bảng kê công nợ" }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={handleDownloadTemplate} loading={downloading}>
              <Download /> Tải file mẫu
            </Button>
            <PermissionGuard permission={PERMISSIONS.SUPPLIER_STATEMENT_IMPORT}>
              <Button size="sm" onClick={() => navigate("/app/supplier-statements/import")}>
                <Upload /> Nhập bảng kê
              </Button>
            </PermissionGuard>
          </div>
        }
      />

      <TableCard>
        <FilterBar variant="embedded">
          <div className="min-w-36 space-y-1.5">
            <label htmlFor="ss-year" className="text-xs font-medium text-muted-foreground">
              Năm
            </label>
            <select
              id="ss-year"
              value={year}
              onChange={(e) => setYear(e.target.value === "" ? "" : Number(e.target.value))}
              className={SELECT_CLASS}
            >
              {yearOptions().map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
              <option value="">Tất cả các năm</option>
            </select>
          </div>
          {statements.length > 0 && (
            <p className="pb-2 text-sm text-muted-foreground" data-testid="statements-year-total">
              {statements.length} bảng kê · Tổng cộng <span className="font-semibold text-foreground">{formatMoney(yearTotal)}</span> đ
            </p>
          )}
        </FilterBar>

        <DataTable
          columns={columns}
          data={statements}
          keyExtractor={(row) => row.id}
          isLoading={query.isLoading}
          isError={query.isError}
          errorMessage={query.error ? parseApiError(query.error).message : undefined}
          onRetry={() => query.refetch()}
          emptyTitle="Chưa có bảng kê nào"
          emptyMessage="Tải file mẫu, chép bảng kê của nhà cung cấp vào rồi bấm “Nhập bảng kê”."
          // Không có cột "Hành động": `DataTable` rộng tối thiểu = tổng cột (min-w-max) nên cột cuối bị cắt ở màn 1280px;
          // việc mở chi tiết đã có link ở ô Tháng.
        />
      </TableCard>
    </div>
  );
}

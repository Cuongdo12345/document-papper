import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Download, Pencil, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { FilterBar } from "@/components/shared/FilterBar";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { TableCard } from "@/components/shared/TableCard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { PERMISSIONS } from "@/constants/permissions";
import { usePermission } from "@/hooks/usePermission";
import { useDepartments } from "@/features/departments/hooks/useDepartments";
import { downloadSupplierStatementSourceFile } from "@/api/supplierStatement.api";
import {
  useConfirmSupplierStatement,
  useDeleteSupplierStatement,
  useSupplierStatement,
  useUnconfirmSupplierStatement,
  useUpdateSupplierStatementLine,
} from "@/features/supplierStatements/hooks/useSupplierStatements";
import { AllocationSummary, StatementLinesTable, type StatementTableLine } from "@/features/supplierStatements/components/StatementLinesTable";
import { StatementSectionTotals } from "@/features/supplierStatements/components/StatementSectionTotals";
import { StatementLineEditModal } from "@/features/supplierStatements/components/StatementLineEditModal";
import { StatementReconciliationTab } from "@/features/supplierStatements/components/StatementReconciliationTab";
import {
  GROUP_KEYS,
  GROUP_LABELS,
  RECONCILIATION_STATUS_LABELS,
  SECTION_KEYS,
  SECTION_LABELS,
  STATUS_LABELS,
  departmentDisplayName,
  formatMoney,
  formatMonth,
} from "@/features/supplierStatements/utils/statementLabels";
import { parseBlobExportError, triggerBrowserDownload } from "@/utils/downloadBlob";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { GetStatementDetailParams, StatementItemGroup, StatementLine, StatementSectionKey } from "@/types/supplierStatement.types";

const SELECT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

const formatDateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("vi-VN") : "—");

/**
 * FE-52 phần 4 — `/app/supplier-statements/:id`: tóm tắt, tổng theo khoa/nhóm (cả tháng), lọc dòng, sửa dòng khi còn
 * nháp (quyền UPDATE), xác nhận (IMPORT), huỷ xác nhận (chỉ ADMIN — backend kiểm lại), xoá nháp (UPDATE), tải file gốc.
 * FE-53 (DEV-133 đợt 6): người có SUPPLIER_STATEMENT_RECONCILE thấy thêm tab "Đối chiếu giấy tờ"; không có quyền thì
 * trang giữ nguyên như FE-52 (không có tab).
 */
export function SupplierStatementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { hasPermission, isSystemRole } = usePermission();
  const [filters, setFilters] = useState<GetStatementDetailParams>({});
  const [editing, setEditing] = useState<(StatementLine & { rowKey: string }) | null>(null);
  const [dialog, setDialog] = useState<"confirm" | "unconfirm" | "delete" | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [tab, setTab] = useState<"lines" | "reconcile">("lines");

  const query = useSupplierStatement(id, filters);
  const departmentsQuery = useDepartments({ page: 1, limit: 100 });
  const confirmMutation = useConfirmSupplierStatement();
  const unconfirmMutation = useUnconfirmSupplierStatement();
  const deleteMutation = useDeleteSupplierStatement();
  const lineMutation = useUpdateSupplierStatementLine(id ?? "");

  const s = query.data;
  const activeDepartments = useMemo(
    () => (departmentsQuery.data?.data ?? []).filter((d) => d.isActive !== false),
    [departmentsQuery.data],
  );
  // Tên khoa: ưu tiên map trong response (có cả khoa đã xoá mềm), rồi danh sách khoa đang hoạt động.
  const departmentLabel = (deptId: string) => {
    const fromStatement = s?.departments[deptId];
    if (fromStatement) return departmentDisplayName(fromStatement) + (fromStatement.isActive ? "" : " (đã xoá)");
    return departmentDisplayName(activeDepartments.find((d) => d._id === deptId));
  };

  if (query.isLoading) return <LoadingState />;
  if (query.isError || !s) {
    return <ErrorState message={query.error ? parseApiError(query.error).message : "Không tìm thấy bảng kê"} onRetry={() => query.refetch()} />;
  }

  const isDraft = s.status === "DRAFT";
  const canEditLines = isDraft && hasPermission(PERMISSIONS.SUPPLIER_STATEMENT_UPDATE);
  const canReconcile = hasPermission(PERMISSIONS.SUPPLIER_STATEMENT_RECONCILE);
  const reconciliationLocked = s.reconciliationStatus === "LOCKED";
  const userName = (userId: string | null) => (userId ? (s.users[userId]?.fullName ?? s.users[userId]?.username ?? "—") : "—");
  const filtered = Object.values(filters).some(Boolean);

  async function handleDownloadSource() {
    setDownloading(true);
    try {
      const res = await downloadSupplierStatementSourceFile(s!.id);
      triggerBrowserDownload(res.data, s!.sourceFileName || "bang-ke.xlsx");
    } catch (err) {
      toast.error(await parseBlobExportError(err));
    } finally {
      setDownloading(false);
    }
  }

  async function handleDialogConfirm() {
    if (dialog === "confirm") await confirmMutation.mutateAsync(s!.id).catch(() => null);
    if (dialog === "unconfirm") await unconfirmMutation.mutateAsync(s!.id).catch(() => null);
    if (dialog === "delete") {
      const ok = await deleteMutation.mutateAsync(s!.id).catch(() => null);
      if (ok) navigate("/app/supplier-statements");
    }
    setDialog(null);
  }

  const renderDepartmentCell = (line: StatementTableLine) => (
    <div className="flex items-start gap-1">
      <div className="flex-1">
        <AllocationSummary line={line} departmentLabel={departmentLabel} />
      </div>
      {canEditLines && line.rowKey && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Sửa dòng ${line.rowNumber}`}
          onClick={() => setEditing(line as StatementLine & { rowKey: string })}
        >
          <Pencil />
        </Button>
      )}
    </div>
  );

  const linesContent = (
    <>
      {isDraft && s.unassignedCount > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" data-testid="unassigned-banner">
          Còn {s.unassignedCount} dòng chưa gán khoa ({formatMoney(s.unassignedAmount)} đ). Gán khoa cho các dòng này rồi mới xác nhận được.
          {canEditLines ? " Bấm biểu tượng bút ở cột Khoa để chọn." : ""}
        </div>
      )}

      <StatementSectionTotals sections={s.sections} totalAmount={s.totalAmount} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-lg border border-border">
          <div className="border-b border-border bg-muted/40 px-3 py-2 text-sm font-medium">Tổng theo khoa/phòng (cả tháng)</div>
          <table className="w-full text-sm" data-testid="department-totals">
            <tbody className="divide-y divide-border">
              {s.departmentTotals.map((t) => (
                <tr key={t.department}>
                  <td className="px-3 py-1.5">
                    <button
                      type="button"
                      className="text-left text-primary link-hover"
                      onClick={() => setFilters((f) => ({ ...f, department: t.department }))}
                    >
                      {departmentLabel(t.department)}
                    </button>
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium">{formatMoney(t.amount)}</td>
                </tr>
              ))}
              {s.unassignedAmount > 0 && (
                <tr>
                  <td className="px-3 py-1.5 text-destructive">Chưa gán khoa</td>
                  <td className="px-3 py-1.5 text-right font-medium text-destructive">{formatMoney(s.unassignedAmount)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="overflow-hidden rounded-lg border border-border self-start">
          <div className="border-b border-border bg-muted/40 px-3 py-2 text-sm font-medium">Tổng theo nhóm mặt hàng (cả tháng)</div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border">
              {s.groupTotals.map((t) => (
                <tr key={t.group}>
                  <td className="px-3 py-1.5">
                    <button type="button" className="text-left text-primary link-hover" onClick={() => setFilters((f) => ({ ...f, group: t.group }))}>
                      {GROUP_LABELS[t.group]}
                    </button>
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium">{formatMoney(t.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <TableCard>
        <FilterBar variant="embedded" onReset={filtered ? () => setFilters({}) : undefined}>
          <div className="min-w-40 space-y-1.5">
            <label htmlFor="ssd-section" className="text-xs font-medium text-muted-foreground">
              Phần
            </label>
            <select
              id="ssd-section"
              value={filters.section ?? ""}
              onChange={(e) => setFilters((f) => ({ ...f, section: (e.target.value || undefined) as StatementSectionKey | undefined }))}
              className={SELECT_CLASS}
            >
              <option value="">Cả 2 phần</option>
              {SECTION_KEYS.map((k) => (
                <option key={k} value={k}>
                  {SECTION_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-48 space-y-1.5">
            <label htmlFor="ssd-dept" className="text-xs font-medium text-muted-foreground">
              Khoa/phòng
            </label>
            <select
              id="ssd-dept"
              value={filters.department ?? ""}
              onChange={(e) => setFilters((f) => ({ ...f, department: e.target.value || undefined }))}
              className={SELECT_CLASS}
            >
              <option value="">Tất cả khoa</option>
              {s.departmentTotals.map((t) => (
                <option key={t.department} value={t.department}>
                  {departmentLabel(t.department)}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-48 space-y-1.5">
            <label htmlFor="ssd-group" className="text-xs font-medium text-muted-foreground">
              Nhóm
            </label>
            <select
              id="ssd-group"
              value={filters.group ?? ""}
              onChange={(e) => setFilters((f) => ({ ...f, group: (e.target.value || undefined) as StatementItemGroup | undefined }))}
              className={SELECT_CLASS}
            >
              <option value="">Tất cả nhóm</option>
              {GROUP_KEYS.map((g) => (
                <option key={g} value={g}>
                  {GROUP_LABELS[g]}
                </option>
              ))}
            </select>
          </div>
          <p className="pb-2 text-sm text-muted-foreground">
            {s.lines.length} / {s.lineCount} dòng
          </p>
        </FilterBar>
        <StatementLinesTable
          lines={s.lines}
          departmentLabel={departmentLabel}
          renderDepartmentCell={renderDepartmentCell}
          emptyMessage="Không có dòng nào khớp bộ lọc."
        />
      </TableCard>
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Bảng kê tháng ${formatMonth(s.month, s.year)} — ${s.vendorName}`}
        breadcrumb={[
          { label: "Nhà cung cấp" },
          { label: "Bảng kê công nợ", to: "/app/supplier-statements" },
          { label: formatMonth(s.month, s.year) },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {s.hasSourceFile && (
              <Button size="sm" variant="secondary" onClick={handleDownloadSource} loading={downloading}>
                <Download /> Tải file gốc
              </Button>
            )}
            {isDraft && (
              <PermissionGuard permission={PERMISSIONS.SUPPLIER_STATEMENT_UPDATE}>
                <Button size="sm" variant="secondary" onClick={() => setDialog("delete")}>
                  <Trash2 className="text-destructive" /> Xoá nháp
                </Button>
              </PermissionGuard>
            )}
            {isDraft && (
              <PermissionGuard permission={PERMISSIONS.SUPPLIER_STATEMENT_IMPORT}>
                <Button
                  size="sm"
                  onClick={() => setDialog("confirm")}
                  disabled={s.unassignedCount > 0}
                  title={s.unassignedCount > 0 ? "Còn dòng chưa gán khoa" : undefined}
                >
                  <ShieldCheck /> Xác nhận
                </Button>
              </PermissionGuard>
            )}
            {!isDraft && isSystemRole && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setDialog("unconfirm")}
                disabled={reconciliationLocked}
                title={reconciliationLocked ? "Đối chiếu tháng này đã chốt — huỷ chốt đối chiếu trước" : undefined}
              >
                <ShieldOff /> Huỷ xác nhận
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <StatusBadge variant={STATUS_LABELS[s.status].variant}>{STATUS_LABELS[s.status].label}</StatusBadge>
        {reconciliationLocked && (
          <StatusBadge variant={RECONCILIATION_STATUS_LABELS.LOCKED.variant}>{RECONCILIATION_STATUS_LABELS.LOCKED.label}</StatusBadge>
        )}
        <span className="text-muted-foreground">Mã: {s.documentCode}</span>
        <span className="text-muted-foreground">File: {s.sourceFileName}</span>
        <span className="text-muted-foreground">
          Nhập bởi {userName(s.createdBy)} lúc {formatDateTime(s.createdAt)}
        </span>
        {s.updatedBy && <span className="text-muted-foreground">Sửa lần cuối: {userName(s.updatedBy)} lúc {formatDateTime(s.updatedAt)}</span>}
        {s.confirmedAt && (
          <span className="text-muted-foreground">
            Xác nhận bởi {userName(s.confirmedBy)} lúc {formatDateTime(s.confirmedAt)}
          </span>
        )}
      </div>

      {canReconcile ? (
        <Tabs value={tab} onValueChange={(next) => setTab(next as "lines" | "reconcile")}>
          <TabsList>
            <TabsTrigger value="lines">Dòng bảng kê</TabsTrigger>
            <TabsTrigger value="reconcile">Đối chiếu giấy tờ</TabsTrigger>
          </TabsList>
          <TabsContent value="lines" className="space-y-6">
            {linesContent}
          </TabsContent>
          <TabsContent value="reconcile">
            <StatementReconciliationTab statementId={s.id} />
          </TabsContent>
        </Tabs>
      ) : (
        linesContent
      )}

      {editing && (
        <StatementLineEditModal
          key={editing.rowKey}
          line={editing}
          departments={activeDepartments}
          isSaving={lineMutation.isPending}
          onClose={() => setEditing(null)}
          onSave={(body) =>
            lineMutation.mutate({ rowKey: editing.rowKey, body }, { onSuccess: () => setEditing(null) })
          }
        />
      )}

      <ConfirmDialog
        open={dialog === "confirm"}
        onClose={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
        title="Xác nhận bảng kê?"
        message={`Sau khi xác nhận, bảng kê tháng ${formatMonth(s.month, s.year)} bị khoá: không sửa dòng, không xoá, không nhập đè. Chỉ quản trị viên huỷ xác nhận được.`}
        confirmLabel="Xác nhận"
        isLoading={confirmMutation.isPending}
      />
      <ConfirmDialog
        open={dialog === "unconfirm"}
        onClose={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
        title="Huỷ xác nhận bảng kê?"
        message="Bảng kê trở về bản nháp để sửa. Nếu bảng kê đã có liên kết đối chiếu với giấy tờ thì không nhập đè được (nhập đè sẽ xoá hết liên kết và chỉnh sửa tay); muốn làm lại từ đầu phải xoá bản nháp rồi nhập lại. Việc huỷ xác nhận được ghi vào nhật ký."
        confirmLabel="Huỷ xác nhận"
        danger
        isLoading={unconfirmMutation.isPending}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
        title="Xoá bản nháp?"
        message={`Xoá bản nháp bảng kê tháng ${formatMonth(s.month, s.year)}. Có thể nhập lại file sau; liên kết đối chiếu của bản nháp này sẽ không được mang sang bản nhập lại.`}
        confirmLabel="Xoá nháp"
        danger
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}

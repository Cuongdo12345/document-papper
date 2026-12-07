import { useState } from "react";
import { Download, Link2, Lock, LockOpen } from "lucide-react";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { downloadStatementReconciliationExcel } from "@/api/supplierStatement.api";
import {
  useLockReconciliation,
  useStatementReconciliation,
  useUnlockReconciliation,
  useUpdateReconciliationMatches,
} from "@/features/supplierStatements/hooks/useStatementReconciliation";
import { ReconcileMatchModal } from "@/features/supplierStatements/components/ReconcileMatchModal";
import {
  RECONCILE_GROUP_LABELS,
  RECONCILE_ORIGIN_LABELS,
  RECONCILE_SUBTYPE_LABELS,
  RECONCILIATION_STATUS_LABELS,
  departmentDisplayName,
  formatDocumentDate,
  formatMoney,
  formatMonth,
  formatStatementDate,
} from "@/features/supplierStatements/utils/statementLabels";
import { parseBlobExportError, triggerBrowserDownload } from "@/utils/downloadBlob";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { ReconcileGroup, ReconcileGroupStatus, ReconcilePart } from "@/types/supplierStatement.types";

const SELECT_CLASS =
  "rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

type StatusFilter = "ISSUES" | "ALL" | ReconcileGroupStatus;

const moneyTone = (n: number) => (n === 0 ? "text-muted-foreground" : n > 0 ? "text-destructive" : "text-warning");

/**
 * FE-53 (DEV-133 đợt 6) — tab "Đối chiếu" ở trang chi tiết bảng kê: tổng theo khoa (bảng kê | giấy | chênh) → bấm khoa
 * lọc nhóm; mỗi nhóm = các phần dòng + giấy ghép với nhau; ghép tay; cửa sổ ngày; xuất Excel; chốt / huỷ chốt.
 * Quyền: cả tab cần SUPPLIER_STATEMENT_RECONCILE (trang cha chỉ hiện tab khi có); huỷ chốt chỉ ADMIN (backend kiểm lại).
 * Giấy chỉ hiện TÓM TẮT (mã, ngày, nội dung, tiền) — không có link sang module Tài liệu vì quyền đó tách riêng.
 */
export function StatementReconciliationTab({ statementId }: { statementId: string }) {
  const { isSystemRole, hasPermission } = usePermission();
  const [windowDays, setWindowDays] = useState(3);
  const [department, setDepartment] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ISSUES");
  const [editing, setEditing] = useState<ReconcilePart | null>(null);
  const [dialog, setDialog] = useState<"lock" | "unlock" | null>(null);
  const [downloading, setDownloading] = useState(false);

  const query = useStatementReconciliation(statementId, windowDays);
  const matchMutation = useUpdateReconciliationMatches(statementId, windowDays);
  const lockMutation = useLockReconciliation(statementId, windowDays);
  const unlockMutation = useUnlockReconciliation(statementId, windowDays);

  if (query.isLoading) return <LoadingState />;
  const v = query.data;
  if (query.isError || !v) {
    return <ErrorState message={query.error ? parseApiError(query.error).message : "Không tải được kết quả đối chiếu"} onRetry={() => query.refetch()} />;
  }

  const locked = v.reconciliation.status === "LOCKED";
  const canEdit = v.reconciliation.canEdit && hasPermission(PERMISSIONS.SUPPLIER_STATEMENT_RECONCILE);
  const deptName = (id: string) => departmentDisplayName(v.departmentsInfo[id]);
  const lockedByName = v.reconciliation.lockedBy
    ? (v.users[v.reconciliation.lockedBy]?.fullName ?? v.users[v.reconciliation.lockedBy]?.username ?? "—")
    : null;

  const groups = v.groups.filter(
    (g) =>
      (!department || g.department === department) &&
      (statusFilter === "ALL" || (statusFilter === "ISSUES" ? g.status !== "MATCHED" : g.status === statusFilter)),
  );

  async function handleExport() {
    setDownloading(true);
    try {
      const res = await downloadStatementReconciliationExcel(statementId, windowDays);
      triggerBrowserDownload(res.data, `Doi chieu bang ke ${formatMonth(v!.statement.month, v!.statement.year).replace("/", "-")}.xlsx`);
    } catch (err) {
      toast.error(await parseBlobExportError(err));
    } finally {
      setDownloading(false);
    }
  }

  async function handleDialogConfirm() {
    if (dialog === "lock") await lockMutation.mutateAsync().catch(() => null);
    if (dialog === "unlock") await unlockMutation.mutateAsync().catch(() => null);
    setDialog(null);
  }

  const s = v.summary;

  return (
    <div className="space-y-4" data-testid="reconciliation-tab">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <StatusBadge variant={RECONCILIATION_STATUS_LABELS[v.reconciliation.status].variant}>
            {RECONCILIATION_STATUS_LABELS[v.reconciliation.status].label}
          </StatusBadge>
          {locked && v.reconciliation.lockedAt && (
            <span className="text-muted-foreground">
              Chốt bởi {lockedByName} lúc {new Date(v.reconciliation.lockedAt).toLocaleString("vi-VN")}
            </span>
          )}
          <label className="flex items-center gap-2 text-muted-foreground">
            Ngày lệch tối đa ±
            <input
              type="number"
              min={0}
              max={15}
              value={windowDays}
              disabled={locked}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (Number.isFinite(n)) setWindowDays(Math.min(15, Math.max(0, n)));
              }}
              className={`${SELECT_CLASS} w-20 py-1`}
              aria-label="Số ngày lệch tối đa khi ghép tự động"
            />
            ngày
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={handleExport} loading={downloading}>
            <Download /> Xuất Excel
          </Button>
          {canEdit && (
            <Button size="sm" onClick={() => setDialog("lock")}>
              <Lock /> Chốt đối chiếu
            </Button>
          )}
          {locked && isSystemRole && (
            <Button size="sm" variant="secondary" onClick={() => setDialog("unlock")}>
              <LockOpen /> Huỷ chốt
            </Button>
          )}
        </div>
      </div>

      {v.statement.status !== "CONFIRMED" && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning" data-testid="reconcile-draft-banner">
          Bảng kê chưa xác nhận — chỉ xem được kết quả ghép. Xác nhận bảng kê rồi mới ghép tay và chốt được.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3" data-testid="reconcile-summary">
        <SummaryCard label="Bảng kê" value={formatMoney(s.statementAmount)} />
        <SummaryCard label="Giấy tờ" value={formatMoney(s.documentAmount)} />
        <SummaryCard label="Chênh (bảng kê − giấy)" value={formatMoney(s.difference)} tone={moneyTone(s.difference)} />
      </div>
      <p className="text-sm text-muted-foreground">
        {s.partCount} phần dòng: <span className="text-success-strong">{s.matchedPartCount} khớp</span> · {s.mismatchedPartCount} lệch tiền ·{" "}
        <span className={s.unmatchedPartCount ? "text-destructive" : undefined}>{s.unmatchedPartCount} chưa có giấy</span> ·{" "}
        {s.unmatchedDocumentCount} giấy không có dòng
        {s.suggestedPartCount > 0 && ` · ${s.suggestedPartCount} cặp do máy gợi ý (chưa lưu — chốt để lưu)`}
      </p>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm" data-testid="reconcile-departments">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Khoa/phòng</th>
              <th className="px-3 py-2 text-right font-medium">Bảng kê</th>
              <th className="px-3 py-2 text-right font-medium">Giấy tờ</th>
              <th className="px-3 py-2 text-right font-medium">Chênh</th>
              <th className="px-3 py-2 text-right font-medium">Dòng chưa có giấy</th>
              <th className="px-3 py-2 text-right font-medium">Nhóm lệch tiền</th>
              <th className="px-3 py-2 text-right font-medium">Giấy không có dòng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {v.departments.map((d) => (
              <tr key={d.department} className={department === d.department ? "bg-primary/5" : undefined}>
                <td className="px-3 py-1.5">
                  <button
                    type="button"
                    className="text-left text-primary hover:underline"
                    onClick={() => setDepartment((cur) => (cur === d.department ? "" : d.department))}
                  >
                    {deptName(d.department)}
                  </button>
                </td>
                <td className="px-3 py-1.5 text-right">{formatMoney(d.statementAmount)}</td>
                <td className="px-3 py-1.5 text-right">{formatMoney(d.documentAmount)}</td>
                <td className={`px-3 py-1.5 text-right font-medium ${moneyTone(d.difference)}`}>{formatMoney(d.difference)}</td>
                <td className={`px-3 py-1.5 text-right ${d.unmatchedPartCount ? "text-destructive" : "text-muted-foreground"}`}>{d.unmatchedPartCount}</td>
                <td className={`px-3 py-1.5 text-right ${d.mismatchedGroupCount ? "text-warning" : "text-muted-foreground"}`}>{d.mismatchedGroupCount}</td>
                <td className="px-3 py-1.5 text-right text-muted-foreground">{d.unmatchedDocumentCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor="rc-dept" className="text-xs font-medium text-muted-foreground">
            Khoa/phòng
          </label>
          <select id="rc-dept" value={department} onChange={(e) => setDepartment(e.target.value)} className={`${SELECT_CLASS} block min-w-48`}>
            <option value="">Tất cả khoa</option>
            {v.departments.map((d) => (
              <option key={d.department} value={d.department}>
                {deptName(d.department)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rc-status" className="text-xs font-medium text-muted-foreground">
            Trạng thái
          </label>
          <select id="rc-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className={`${SELECT_CLASS} block min-w-48`}>
            <option value="ISSUES">Có vấn đề (chưa khớp)</option>
            <option value="ALL">Tất cả</option>
            {(Object.keys(RECONCILE_GROUP_LABELS) as ReconcileGroupStatus[]).map((k) => (
              <option key={k} value={k}>
                {RECONCILE_GROUP_LABELS[k].label}
              </option>
            ))}
          </select>
        </div>
        <p className="pb-2 text-sm text-muted-foreground">{groups.length} nhóm</p>
      </div>

      <div className="space-y-3" data-testid="reconcile-groups">
        {groups.map((g) => (
          <GroupCard key={g.id} group={g} v={v} deptName={deptName} canEdit={canEdit} onEdit={setEditing} />
        ))}
        {groups.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {statusFilter === "ISSUES" ? "Không có nhóm nào lệch — mọi dòng đã khớp giấy." : "Không có nhóm nào khớp bộ lọc."}
          </p>
        )}
      </div>

      {editing && (
        <ReconcileMatchModal
          key={editing.key}
          part={editing}
          departmentName={deptName(editing.department)}
          documents={v.documents}
          isSaving={matchMutation.isPending}
          onClose={() => setEditing(null)}
          onSave={(documents) =>
            matchMutation.mutate([{ rowKey: editing.rowKey, department: editing.department, documents }], { onSuccess: () => setEditing(null) })
          }
        />
      )}

      <ConfirmDialog
        open={dialog === "lock"}
        onClose={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
        title="Chốt đối chiếu tháng?"
        message={`Kết quả đang hiện (kể cả ${s.suggestedPartCount} cặp máy gợi ý) được lưu lại và khoá sửa. Bảng kê tháng ${formatMonth(v.statement.month, v.statement.year)} cũng không huỷ xác nhận được cho đến khi quản trị viên huỷ chốt.`}
        confirmLabel="Chốt đối chiếu"
        isLoading={lockMutation.isPending}
      />
      <ConfirmDialog
        open={dialog === "unlock"}
        onClose={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
        title="Huỷ chốt đối chiếu?"
        message="Các cặp ghép đã lưu giữ nguyên; mở lại để sửa."
        confirmLabel="Huỷ chốt"
        danger
        isLoading={unlockMutation.isPending}
      />
    </div>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-lg font-semibold ${tone ?? ""}`}>{value} đ</div>
    </div>
  );
}

function GroupCard({
  group: g,
  v,
  deptName,
  canEdit,
  onEdit,
}: {
  group: ReconcileGroup;
  v: NonNullable<ReturnType<typeof useStatementReconciliation>["data"]>;
  deptName: (id: string) => string;
  canEdit: boolean;
  onEdit: (part: ReconcilePart) => void;
}) {
  const status = RECONCILE_GROUP_LABELS[g.status];
  return (
    <div className="overflow-hidden rounded-lg border border-border" data-testid="reconcile-group">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-muted/40 px-3 py-2 text-sm">
        <StatusBadge variant={status.variant}>{status.label}</StatusBadge>
        <span className="font-medium">{deptName(g.department)}</span>
        <span className="text-muted-foreground">
          Bảng kê {formatMoney(g.statementAmount)} · Giấy {formatMoney(g.documentAmount)} ·{" "}
          <span className={moneyTone(g.difference)}>Chênh {formatMoney(g.difference)}</span>
        </span>
      </div>
      {g.parts.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-1.5 text-left font-medium">Ngày</th>
                <th className="px-3 py-1.5 text-left font-medium">Dòng</th>
                <th className="px-3 py-1.5 text-left font-medium">Diễn giải</th>
                <th className="px-3 py-1.5 text-left font-medium">Loại → cần</th>
                <th className="px-3 py-1.5 text-right font-medium">SL</th>
                <th className="px-3 py-1.5 text-right font-medium">Tiền</th>
                <th className="px-3 py-1.5 text-left font-medium">Cách ghép</th>
                {canEdit && <th className="px-3 py-1.5" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {g.parts.map((p) => (
                <tr key={p.key}>
                  <td className="whitespace-nowrap px-3 py-1.5">{formatStatementDate(p.date)}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{p.rowKey}</td>
                  <td className="px-3 py-1.5">
                    {p.description}
                    {p.rawDepartment && <span className="block text-xs text-muted-foreground">phòng {p.rawDepartment}{p.splitCount > 1 ? ` · chia 1/${p.splitCount}` : ""}</span>}
                  </td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">
                    {p.kindLabel} → {RECONCILE_SUBTYPE_LABELS[p.expectedSubType] ?? p.expectedSubType}
                  </td>
                  <td className="px-3 py-1.5 text-right">{p.quantity ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right">{formatMoney(p.amount)}</td>
                  <td className="px-3 py-1.5 text-xs">{p.origin ? RECONCILE_ORIGIN_LABELS[p.origin] : <span className="text-destructive">Chưa có giấy</span>}</td>
                  {canEdit && (
                    <td className="px-3 py-1.5 text-right">
                      <Button variant="ghost" size="sm" aria-label={`Ghép giấy dòng ${p.rowKey}`} onClick={() => onEdit(p)}>
                        <Link2 />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {g.documents.length > 0 && (
        <ul className="divide-y divide-border border-t border-border bg-muted/10 text-sm">
          {g.documents.map((id) => {
            const d = v.documents[id];
            if (!d) return null;
            return (
              <li key={id} className="flex flex-wrap items-center gap-x-3 px-3 py-1.5">
                <span className="font-medium">{d.documentCode}</span>
                <span className="text-xs text-muted-foreground">{RECONCILE_SUBTYPE_LABELS[d.subType] ?? d.subType}</span>
                <span className="text-xs text-muted-foreground">{formatDocumentDate(d.date)}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{d.content || d.title}</span>
                <span className="font-medium">{formatMoney(d.amount)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

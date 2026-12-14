import { useState, type ReactNode } from "react";
import { useParams, Link } from "react-router-dom";
import { Pencil, Ban, ChevronRight, Building2, Phone, Mail, CalendarClock, MonitorSmartphone, Stethoscope } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { PERMISSIONS } from "@/constants/permissions";
import { usePermission } from "@/hooks/usePermission";
import { assetDetailPath, ASSET_MODULES } from "@/features/assets/constants/assetModule.constants";
import { useContractDetail } from "@/features/vendors/hooks/useContractDetail";
import { useCancelContract } from "@/features/vendors/hooks/useContractActions";
import { EditContractModal } from "@/features/vendors/components/EditContractModal";
import { contractDaysLeft } from "@/features/vendors/utils/contractTerm";
import { WorkflowActionModal } from "@/features/documents/components/WorkflowActionModal";
import { parseApiError } from "@/utils/parseApiError";
import type { Contract, ContractAssetRef } from "@/types/contract.types";

const DAY_MS = 86_400_000;
const EXPIRING_SOON_DAYS = 30;

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** [FE-69] Tiến độ hiệu lực: % thời gian đã trôi qua + số ngày còn lại / đã quá hạn. */
function termProgress(contract: Contract) {
  const start = new Date(contract.startDate).getTime();
  const end = new Date(contract.endDate).getTime();
  const total = Math.max(end - start, DAY_MS);
  const percent = Math.min(100, Math.max(0, Math.round(((Date.now() - start) / total) * 100)));
  const daysLeft = contractDaysLeft(contract.endDate);
  const totalMonths = Math.max(1, Math.round(total / (30.4375 * DAY_MS)));
  return { percent, daysLeft, totalMonths };
}

function ContractStatusBadge({ contract, daysLeft }: { contract: Contract; daysLeft: number }) {
  if (contract.status === "cancelled") return <StatusBadge variant="default" dot>Đã huỷ</StatusBadge>;
  if (contract.isExpired) return <StatusBadge variant="destructive" dot>Đã hết hạn</StatusBadge>;
  if (daysLeft <= EXPIRING_SOON_DAYS) return <StatusBadge variant="warning" dot>Sắp hết hạn</StatusBadge>;
  return <StatusBadge variant="success" dot>Còn hiệu lực</StatusBadge>;
}

function AssetRow({ asset, canOpen }: { asset: ContractAssetRef; canOpen: boolean }) {
  const TypeIcon = asset.assetType === "IT" ? MonitorSmartphone : Stethoscope;
  const content = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-hidden="true">
        <TypeIcon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{asset.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          <span className="font-mono">{asset.assetCode}</span>
          {asset.department && <> · {asset.department.name}</>}
        </span>
      </span>
      {asset.assetType && (
        <StatusBadge variant={asset.assetType === "IT" ? "info" : "default"} className="hidden sm:inline-flex">
          {asset.assetType === "IT" ? "CNTT" : "Y tế"}
        </StatusBadge>
      )}
      {canOpen && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
    </>
  );

  const rowClass = "flex items-center gap-3 px-4 py-3";
  // FE-44: chỉ liên kết khi biết loại VÀ người xem có quyền xem chi tiết loại đó; còn lại hiện dòng thường.
  return canOpen && asset.assetType ? (
    <Link to={assetDetailPath(asset.assetType, asset._id)} className={`${rowClass} transition-colors hover:bg-muted/60 focus-visible:bg-muted/60`}>
      {content}
    </Link>
  ) : (
    <div className={rowClass}>{content}</div>
  );
}

/**
 * Roadmap B4 (2026-09-16) — `/app/contracts/:id`. Chi tiết hợp đồng + danh sách tài sản áp dụng.
 * [FE-69] Dựng lại: thẻ tóm tắt (trạng thái + thanh thời hạn + NCC/số HĐ/ngày) rồi tới ghi chú và danh sách tài sản dạng hàng bấm được.
 */
export function ContractDetailPage() {
  const { hasPermission } = usePermission();
  const { id } = useParams<{ id: string }>();
  const query = useContractDetail(id);
  const cancelMutation = useCancelContract();

  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (query.isLoading) return <LoadingState label="Đang tải chi tiết hợp đồng..." />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.error ? parseApiError(query.error).message : "Không tìm thấy hợp đồng"} onRetry={() => query.refetch()} />;
  }

  const contract = query.data;
  const vendor = typeof contract.vendor === "string" ? null : contract.vendor;
  const { percent, daysLeft, totalMonths } = termProgress(contract);
  const isLive = contract.status === "active" && !contract.isExpired;

  const barColor = contract.status === "cancelled" ? "bg-muted-foreground/40" : contract.isExpired ? "bg-destructive" : daysLeft <= EXPIRING_SOON_DAYS ? "bg-warning" : "bg-success";
  const remainingText =
    contract.status === "cancelled"
      ? "Hợp đồng đã bị huỷ"
      : contract.isExpired
        ? `Đã quá hạn ${Math.abs(daysLeft)} ngày`
        : daysLeft === 0
          ? "Hết hạn hôm nay"
          : `Còn ${daysLeft} ngày`;

  const assets = contract.assets;

  return (
    <div className="space-y-4">
      <PageHeader
        title={contract.title}
        breadcrumb={[{ label: "Hợp đồng bảo trì", to: "/app/contracts" }, { label: contract.title }]}
        actions={
          contract.status === "active" ? (
            <div className="flex flex-wrap gap-2">
              <PermissionGuard permission={PERMISSIONS.CONTRACT_UPDATE}>
                <Button variant="secondary" size="sm" onClick={() => setCancelOpen(true)}>
                  <Ban /> Huỷ hợp đồng
                </Button>
                <Button size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil /> Sửa
                </Button>
              </PermissionGuard>
            </div>
          ) : undefined
        }
      />

      <section aria-label="Tóm tắt hợp đồng" className="space-y-5 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ContractStatusBadge contract={contract} daysLeft={daysLeft} />
          <span className="text-sm text-muted-foreground">{remainingText}</span>
          {contract.contractNumber && (
            <span className="ml-auto rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">Số HĐ: {contract.contractNumber}</span>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{fmtDate(contract.startDate)}</span>
            <span>{fmtDate(contract.endDate)}</span>
          </div>
          <div
            role="progressbar"
            aria-label="Tiến độ thời hạn hợp đồng"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${percent}% thời hạn đã qua. ${remainingText}`}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div className={`h-full rounded-full transition-[width] ${barColor}`} style={{ width: `${percent}%` }} />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-4 lg:grid-cols-4">
          <Fact label="Nhà cung cấp">
            <span className="inline-flex items-start gap-1.5">
              <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {vendor ? vendor.name : "—"}
            </span>
          </Fact>
          <Fact label="Liên hệ">
            {vendor && (vendor.contactPerson || vendor.phone || vendor.email) ? (
              <span className="flex flex-col gap-0.5">
                {vendor.contactPerson && <span>{vendor.contactPerson}</span>}
                {vendor.phone && (
                  <a href={`tel:${vendor.phone}`} className="inline-flex items-center gap-1.5 text-primary link-hover">
                    <Phone className="size-3.5" aria-hidden="true" /> {vendor.phone}
                  </a>
                )}
                {vendor.email && (
                  <a href={`mailto:${vendor.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-primary link-hover">
                    <Mail className="size-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">{vendor.email}</span>
                  </a>
                )}
              </span>
            ) : (
              "—"
            )}
          </Fact>
          <Fact label="Thời hạn">
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              Khoảng {totalMonths} tháng
            </span>
          </Fact>
          <Fact label="Số tài sản áp dụng">{assets.length}</Fact>
        </dl>
      </section>

      {contract.cancelReason && (
        <div role="note" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <h2 className="text-sm font-semibold text-destructive">Lý do huỷ</h2>
          <p className="mt-1 whitespace-pre-line text-sm text-foreground">{contract.cancelReason}</p>
        </div>
      )}

      {contract.description && (
        <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-foreground">Điều khoản/ghi chú</h2>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{contract.description}</p>
        </div>
      )}

      <section aria-labelledby="contract-assets-heading" className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 id="contract-assets-heading" className="text-sm font-semibold text-foreground">
            Tài sản áp dụng
          </h2>
          <StatusBadge variant="default">{assets.length}</StatusBadge>
        </div>
        {assets.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">Hợp đồng chưa gắn tài sản nào.</p>
        ) : (
          <ul className="divide-y divide-border">
            {assets.map((a) =>
              typeof a === "string" ? (
                <li key={a} className="px-4 py-3 text-sm text-muted-foreground">
                  {a}
                </li>
              ) : (
                <li key={a._id}>
                  <AssetRow asset={a} canOpen={!!a.assetType && hasPermission(ASSET_MODULES[a.assetType].permissions.viewDetail)} />
                </li>
              ),
            )}
          </ul>
        )}
        {!isLive && contract.status === "active" && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Hợp đồng đã hết hạn — danh sách chỉ để tra cứu.</p>}
      </section>

      {editOpen && <EditContractModal open={editOpen} onClose={() => setEditOpen(false)} contract={contract} />}

      {cancelOpen && (
        <WorkflowActionModal
          open={cancelOpen}
          onClose={() => setCancelOpen(false)}
          title="Huỷ hợp đồng"
          message={`Huỷ hợp đồng "${contract.title}"?`}
          confirmLabel="Huỷ hợp đồng"
          danger
          isLoading={cancelMutation.isPending}
          onConfirm={(note) =>
            cancelMutation.mutate(
              { id: contract._id, body: { cancelReason: note } },
              { onSuccess: () => setCancelOpen(false) },
            )
          }
        />
      )}
    </div>
  );
}

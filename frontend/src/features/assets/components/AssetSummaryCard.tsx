import type { ReactNode } from "react";
import { ArrowRightLeft, PackageCheck, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { AssetStatusBadge } from "@/features/assets/components/AssetStatusBadge";
import { AssetQRCodeSection } from "@/features/assets/components/AssetQRCodeSection";
import { CalibrationStatusBadge } from "@/features/assets/components/CalibrationStatusBadge";
import { useMedicalDeviceProfile } from "@/features/assets/hooks/useMedicalDeviceProfile";
import { useAssetModule } from "@/features/assets/hooks/useAssetModule";
import type { Asset } from "@/types/asset.types";

const WARRANTY_ALERT_DAYS = 30;

/** [FE-68] Nhãn bảo hành chỉ hiện khi cần chú ý: đã hết hạn hoặc còn ≤ 30 ngày. */
function warrantyBadge(warrantyExpiredAt?: string) {
  if (!warrantyExpiredAt) return null;
  const days = (new Date(warrantyExpiredAt).getTime() - Date.now()) / 86_400_000;
  if (days < 0) return <StatusBadge variant="destructive">Đã hết bảo hành</StatusBadge>;
  if (days <= WARRANTY_ALERT_DAYS) return <StatusBadge variant="warning">Sắp hết bảo hành</StatusBadge>;
  return null;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm font-medium text-foreground" title={typeof children === "string" ? children : undefined}>
        {children}
      </dd>
    </div>
  );
}

interface AssetSummaryCardProps {
  asset: Asset;
  onAssign: () => void;
  onTransfer: () => void;
  onReturn: () => void;
}

/**
 * [FE-68] Thẻ tóm tắt ở đầu trang chi tiết tài sản: trạng thái + cảnh báo (bảo hành, kiểm định) + 4 thông tin hay xem nhất
 * + nút cấp phát/luân chuyển + mã QR nhỏ. Phần còn lại của thông tin và các hồ sơ nằm ở các tab bên dưới để không phải cuộn dài.
 */
export function AssetSummaryCard({ asset, onAssign, onTransfer, onReturn }: AssetSummaryCardProps) {
  const assetModule = useAssetModule();
  const { hasPermission } = usePermission();

  // Cùng khoá query với `MedicalDeviceSection` nên không gọi API thêm; chỉ để hiện nhãn hạn kiểm định ngay đầu trang.
  const canViewMedical = assetModule.type === "MEDICAL" && hasPermission(PERMISSIONS.MEDICAL_DEVICE_VIEW);
  const profile = useMedicalDeviceProfile(asset._id, canViewMedical).data;

  const canAssign = asset.status === "IN_STOCK" || asset.status === "RESERVED";
  const canTransfer = asset.status === "IN_USE";
  const canReturn = asset.status === "IN_USE" || asset.status === "RESERVED";
  const showActions = hasPermission(assetModule.permissions.assign) && (canAssign || canTransfer || canReturn);

  return (
    <section aria-label="Tóm tắt tài sản" className="flex flex-col gap-5 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5 md:flex-row md:items-center">
      <div className="min-w-0 flex-1 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <AssetStatusBadge status={asset.status} />
          {warrantyBadge(asset.warrantyExpiredAt)}
          {profile && <CalibrationStatusBadge profile={profile} />}
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-4">
          <Fact label="Danh mục">{asset.category?.name ?? "—"}</Fact>
          <Fact label="Khoa/Phòng quản lý">{asset.department.name}</Fact>
          <Fact label="Người đang sử dụng">{asset.assignedTo?.fullName ?? "—"}</Fact>
          <Fact label="Vị trí">{asset.location ?? "—"}</Fact>
        </dl>

        {showActions && (
          <div role="group" aria-label="Cấp phát / Luân chuyển" className="flex flex-wrap gap-2">
            {canAssign && (
              <Button size="sm" onClick={onAssign}>
                <PackageCheck /> Cấp phát
              </Button>
            )}
            {canTransfer && (
              <Button variant="secondary" size="sm" onClick={onTransfer}>
                <ArrowRightLeft /> Luân chuyển
              </Button>
            )}
            {canReturn && (
              <Button variant="secondary" size="sm" onClick={onReturn}>
                <Undo2 /> Thu hồi về kho
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 justify-center border-t border-border pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
        <AssetQRCodeSection assetId={asset._id} assetCode={asset.assetCode} assetName={asset.name} compact />
      </div>
    </section>
  );
}

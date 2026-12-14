import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Pencil, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { usePermission } from "@/hooks/usePermission";
import { useAssetDetail } from "@/features/assets/hooks/useAssetDetail";
import { useDeleteAsset } from "@/features/assets/hooks/useDeleteAsset";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PERMISSIONS } from "@/constants/permissions";
import { AssetSummaryCard } from "@/features/assets/components/AssetSummaryCard";
import { AssetInfoTab } from "@/features/assets/components/AssetInfoTab";
import { AssetEditModal } from "@/features/assets/components/AssetEditModal";
import { AssetAssignModal } from "@/features/assets/components/AssetAssignModal";
import { AssetTransferModal } from "@/features/assets/components/AssetTransferModal";
import { AssetReturnModal } from "@/features/assets/components/AssetReturnModal";
import { AssetAssignmentHistorySection } from "@/features/assets/components/AssetAssignmentHistorySection";
import { MedicalDeviceSection } from "@/features/assets/components/MedicalDeviceSection";
import { ItDeviceSection } from "@/features/assets/components/ItDeviceSection";
import { AssetSoftwareLicensesSection } from "@/features/softwareLicenses/components/AssetSoftwareLicensesSection";
import { MaintenancePlanHistorySection } from "@/features/assets/components/MaintenancePlanHistorySection";
import { ContractHistorySection } from "@/features/vendors/components/ContractHistorySection";
import { parseApiError } from "@/utils/parseApiError";
import { useAssetModule } from "@/features/assets/hooks/useAssetModule";

const SECTION_CLASS = "space-y-3 rounded-lg border border-border bg-card p-4";

export function AssetDetailPage() {
  const assetModule = useAssetModule();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { hasPermission } = usePermission();

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [tab, setTab] = useState("info");

  const assetQuery = useAssetDetail(id);
  const asset = assetQuery.data;
  const deleteMutation = useDeleteAsset();

  if (assetQuery.isLoading) return <LoadingState label="Đang tải tài sản..." />;
  if (assetQuery.isError || !asset) {
    return (
      <ErrorState
        message={assetQuery.error ? parseApiError(assetQuery.error).message : "Không tìm thấy tài sản"}
        onRetry={() => assetQuery.refetch()}
      />
    );
  }

  // Tab chỉ hiện khi người xem có ít nhất một khối bên trong (các khối tự ẩn khi thiếu quyền).
  const isMedical = assetModule.type === "MEDICAL";
  const showProfileTab = isMedical ? hasPermission(PERMISSIONS.MEDICAL_DEVICE_VIEW) : true;
  const showMaintenanceTab = hasPermission(assetModule.permissions.planView) || hasPermission(PERMISSIONS.CONTRACT_VIEW);

  return (
    <div className="space-y-4">
      <PageHeader
        title={asset.name}
        description={asset.assetCode}
        breadcrumb={[{ label: assetModule.label, to: assetModule.routeBase }, { label: asset.assetCode }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <PermissionGuard permission={assetModule.permissions.update}>
              <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil /> Sửa
              </Button>
            </PermissionGuard>
            <PermissionGuard permission={assetModule.permissions.delete}>
              <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                <Trash2 /> Xoá
              </Button>
            </PermissionGuard>
          </div>
        }
      />

      {/* [FE-68] Thẻ tóm tắt (trạng thái, cảnh báo, 4 thông tin chính, cấp phát, QR) + tab cho phần còn lại. */}
      <AssetSummaryCard
        asset={asset}
        onAssign={() => setAssignOpen(true)}
        onTransfer={() => setTransferOpen(true)}
        onReturn={() => setReturnOpen(true)}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full flex-nowrap justify-start overflow-x-auto">
          <TabsTrigger value="info">Thông tin</TabsTrigger>
          {showProfileTab && <TabsTrigger value="profile">{isMedical ? "Hồ sơ y tế & kiểm định" : "Hồ sơ CNTT & bản quyền"}</TabsTrigger>}
          <TabsTrigger value="history">Lịch sử cấp phát</TabsTrigger>
          {showMaintenanceTab && <TabsTrigger value="maintenance">Bảo trì & hợp đồng</TabsTrigger>}
        </TabsList>

        <TabsContent value="info">
          <AssetInfoTab asset={asset} />
        </TabsContent>

        {/* FE-42/43 — phần riêng theo loại: y tế = hồ sơ y tế/kiểm định/chứng chỉ (tự ẩn nếu không có MEDICAL_DEVICE_VIEW);
            CNTT = hồ sơ CNTT + bản quyền phần mềm đang gán (tự ẩn nếu không có SOFTWARE_LICENSE_VIEW). */}
        {showProfileTab && (
          <TabsContent value="profile" className="mt-4 space-y-4">
            {isMedical ? (
              <MedicalDeviceSection assetId={asset._id} />
            ) : (
              <>
                <ItDeviceSection assetId={asset._id} />
                <AssetSoftwareLicensesSection assetId={asset._id} />
              </>
            )}
          </TabsContent>
        )}

        <TabsContent value="history">
          <div className={SECTION_CLASS}>
            <h2 className="text-sm font-semibold text-foreground">Lịch sử cấp phát/luân chuyển</h2>
            <AssetAssignmentHistorySection assetId={asset._id} />
          </div>
        </TabsContent>

        {showMaintenanceTab && (
          <TabsContent value="maintenance" className="mt-4 space-y-4">
            {/* Roadmap B2 — Lịch bảo trì chủ động (tự ẩn nếu thiếu quyền xem kế hoạch bảo trì của module) */}
            <MaintenancePlanHistorySection assetId={asset._id} />
            {/* Roadmap B4 — Hợp đồng bảo trì/bảo hành (tự ẩn nếu không có CONTRACT_VIEW) */}
            <ContractHistorySection assetId={asset._id} />
          </TabsContent>
        )}
      </Tabs>

      {editOpen && <AssetEditModal key={asset._id} open={editOpen} onClose={() => setEditOpen(false)} asset={asset} />}
      {assignOpen && <AssetAssignModal key={`assign-${asset._id}`} open={assignOpen} onClose={() => setAssignOpen(false)} asset={asset} />}
      {transferOpen && <AssetTransferModal key={`transfer-${asset._id}`} open={transferOpen} onClose={() => setTransferOpen(false)} asset={asset} />}
      {returnOpen && <AssetReturnModal key={`return-${asset._id}`} open={returnOpen} onClose={() => setReturnOpen(false)} asset={asset} />}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate(asset._id, { onSuccess: () => navigate(assetModule.routeBase) })}
        title="Xoá tài sản"
        message={`Ẩn "${asset.name}"? Có thể khôi phục lại sau ở trang danh sách (bộ lọc "Hiển thị: Đã ẩn").`}
        danger
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}

import { useAssetWarrantyExpiring } from "@/features/dashboard/hooks/useAssetWarrantyExpiring";
import { useAssetMaintenanceOverdue } from "@/features/dashboard/hooks/useAssetMaintenanceOverdue";
import { useMedicalDeviceCalibrationDue } from "@/features/dashboard/hooks/useMedicalDeviceCalibrationDue";
import { useDashboardAssetScope } from "@/features/dashboard/hooks/useDashboardAssetScope";
import { useWorkflowOverdueApprovals } from "@/features/dashboard/hooks/useWorkflowOverdueApprovals";

const FIRST_PAGE = { page: 1, limit: 10 };

export interface DashboardAlertCounts {
  isLoading: boolean;
  warrantyExpiring: number;
  maintenanceOverdue: number;
  calibrationDue: number;
  overdueApprovals: number;
}

/**
 * [FE-37, tách ra ở FE-58 GĐ3] Số mục của TỪNG loại cảnh báo ở tab "Cảnh báo". Gọi ĐÚNG 4 hook + ĐÚNG tham số mặc định
 * (30/7/30 ngày, trang 1, 10 dòng) mà 4 widget trong tab dùng → trùng query key, không gọi API lần 2. Dùng chung cho
 * số trên tab ("Cảnh báo (N)") và thẻ "Việc cần làm hôm nay". API nào lỗi thì loại đó tính 0 (widget trong tab vẫn tự báo lỗi).
 * FE-44: cùng phạm vi loại tài sản với các widget; cảnh báo kiểm định chỉ tính khi xem được thiết bị y tế.
 */
export function useDashboardAlertCounts(): DashboardAlertCounts {
  const { assetType, canViewAny, canViewMedical } = useDashboardAssetScope();
  const warranty = useAssetWarrantyExpiring(30, FIRST_PAGE, { assetType, enabled: canViewAny });
  const maintenance = useAssetMaintenanceOverdue(7, FIRST_PAGE, { assetType, enabled: canViewAny });
  const calibration = useMedicalDeviceCalibrationDue(30, FIRST_PAGE, { enabled: canViewMedical });
  const overdueApprovals = useWorkflowOverdueApprovals(FIRST_PAGE);

  return {
    isLoading: [warranty, maintenance, calibration, overdueApprovals].some((q) => q.isLoading),
    warrantyExpiring: warranty.data?.pagination?.total ?? 0,
    maintenanceOverdue: maintenance.data?.pagination?.total ?? 0,
    calibrationDue: calibration.data?.pagination?.total ?? 0,
    overdueApprovals: overdueApprovals.data?.pagination?.total ?? 0,
  };
}

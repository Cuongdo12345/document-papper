import { useDashboardAlertCounts } from "@/features/dashboard/hooks/useDashboardAlertCounts";

/**
 * [FE-37] Tổng số mục ở tab "Cảnh báo" (hiện thành số trên tab). Cộng 4 loại từ `useDashboardAlertCounts`
 * (cùng query key với 4 widget trong tab → bấm vào tab là có dữ liệu sẵn). Cái giá (user đã đồng ý): 4 request
 * này chạy ngay khi mở Dashboard thay vì chỉ khi bấm tab. Đang tải → `undefined`.
 */
export function useDashboardAlertCount(): number | undefined {
  const c = useDashboardAlertCounts();
  if (c.isLoading) return undefined;
  return c.warrantyExpiring + c.maintenanceOverdue + c.calibrationDue + c.overdueApprovals;
}

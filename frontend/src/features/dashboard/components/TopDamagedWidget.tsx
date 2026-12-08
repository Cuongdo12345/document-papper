import { ErrorState } from "@/components/shared/ErrorState";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/LoadingState";
import { RankedBarList } from "@/features/dashboard/components/RankedBarList";
import { useTopDamagedDevices, useTopDamagedInk } from "@/features/dashboard/hooks/useTopDamaged";
import { parseApiError } from "@/utils/parseApiError";
import type { TopDamagedItem } from "@/types/dashboard.types";

interface TopDamagedListProps {
  label: string;
  items: TopDamagedItem[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

/** [FE-58] Danh sách xếp hạng có thanh ngang (thay bảng 3 cột số): thanh = số lượng hỏng, dòng phụ = số báo cáo. */
function TopDamagedList({ label, items, isLoading, error, onRetry }: TopDamagedListProps) {
  if (isLoading) return <LoadingState variant="skeleton-table" />;
  if (error) return <ErrorState message={parseApiError(error).message} onRetry={onRetry} />;
  if (!items || items.length === 0) return <EmptyState title="Chưa có dữ liệu" className="py-8" />;
  return (
    <RankedBarList
      label={label}
      items={items.map((row) => ({
        id: row.deviceName,
        label: row.deviceName,
        value: row.totalBroken,
        valueText: row.totalBroken.toLocaleString("vi-VN"),
        sub: `${row.totalReports.toLocaleString("vi-VN")} báo cáo`,
      }))}
    />
  );
}

/** FE-09 — `GET /dashboard/kpi/top-damaged-devices`: "Kiểm tra hư hỏng" báo cáo nhiều nhất về thiết bị nào? */
export function TopDamagedDevicesWidget() {
  const query = useTopDamagedDevices({ page: 1, limit: 10, sortBy: "totalBroken", sortOrder: "desc" });
  return <TopDamagedList label="Số lượng hỏng theo thiết bị" items={query.data?.items} isLoading={query.isLoading} error={query.error} onRetry={() => query.refetch()} />;
}

/** FE-09 — `GET /dashboard/kpi/top-damaged-inks`: "Xác nhận tình trạng" báo cáo nhiều nhất về loại mực nào? */
export function TopDamagedInkWidget() {
  const query = useTopDamagedInk({ page: 1, limit: 10, sortBy: "totalBroken", sortOrder: "desc" });
  return <TopDamagedList label="Số lượng hỏng theo loại mực" items={query.data?.items} isLoading={query.isLoading} error={query.error} onRetry={() => query.refetch()} />;
}

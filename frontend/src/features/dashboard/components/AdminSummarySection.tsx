import { FileText, ClipboardList, FileBarChart, Building2, Users, Landmark } from "lucide-react";
import { ErrorState } from "@/components/shared/ErrorState";
import { DashboardPanel } from "@/features/dashboard/components/DashboardPanel";
import { RankedBarList } from "@/features/dashboard/components/RankedBarList";
import { DashboardSummaryLayout } from "@/features/dashboard/components/DashboardSummaryLayout";
import { SummarySkeleton } from "@/features/dashboard/components/DashboardSkeleton";
import { useAdminDashboardSummary } from "@/features/dashboard/hooks/useAdminDashboardSummary";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { parseApiError } from "@/utils/parseApiError";

/** FE-09 — `GET /dashboard/admin-summary`, CHỈ render cho ADMIN (caller tự gate `enabled`/hiển thị). */
export function AdminSummarySection({ enabled, onSelectDepartment }: { enabled: boolean; onSelectDepartment?: (departmentId: string) => void }) {
  const query = useAdminDashboardSummary(enabled);
  const { hasPermission } = usePermission();

  if (!enabled) return null;
  if (query.isLoading) return <SummarySkeleton label="Đang tải tổng quan hệ thống..." />;
  if (query.isError || !query.data) {
    return <ErrorState message={query.error ? parseApiError(query.error).message : undefined} onRetry={() => query.refetch()} />;
  }

  const d = query.data;
  // [FE-58] Xếp hạng khoa/phòng theo số tài liệu (giảm dần) để khoa nhiều nhất nằm trên cùng; % tính trên tổng các khoa đang liệt kê.
  const departments = [...d.documentsByDepartment].sort((a, b) => b.count - a.count);
  const departmentTotal = departments.reduce((sum, item) => sum + item.count, 0);
  // [FE-37] Thẻ KPI bấm được → danh sách tương ứng; chỉ gắn link khi user mở được
  // trang đích (cùng permission `ProtectedRoute` của route đó ở `routes/index.tsx`).
  // Số trên thẻ khớp danh sách: cả 2 đều chỉ tính bản ghi đang hoạt động.
  const docLink = (category?: "PROPOSAL" | "REPORT") =>
    hasPermission(PERMISSIONS.DOCUMENT_VIEW) ? `/app/documents${category ? `?category=${category}` : ""}` : undefined;

  return (
    <DashboardSummaryLayout
      // FE-18 (UI_DESIGN_SYSTEM.md Mục 4) — "Tổng tài liệu" (index 0) là KPI
      // CHÍNH (`DashboardSummaryLayout` tự render `size="display"`, KHÔNG
      // cần khai báo gì thêm ở đây). 4 KPI phụ còn lại chia 2 nhóm dữ liệu
      // THẬT: "documents" (Đề xuất/Báo cáo — đều là PHÂN LOẠI của Document)
      // và "org" (Khoa/Phòng/Người dùng — số liệu TỔ CHỨC, khác bản chất) —
      // `group` đổi giá trị tự chèn divider đúng ranh giới này.
      kpiCards={[
        { label: "Tổng tài liệu", value: d.totalDocuments, icon: FileText, tone: "primary", to: docLink(), trendOf: "total" },
        { label: "Đề xuất", value: d.totalProposals, icon: ClipboardList, tone: "primary", group: "documents", to: docLink("PROPOSAL"), trendOf: "proposals" },
        { label: "Báo cáo", value: d.totalReports, icon: FileBarChart, tone: "chart", group: "documents", to: docLink("REPORT"), trendOf: "reports" },
        {
          label: "Khoa/Phòng",
          value: d.totalDepartments,
          icon: Building2,
          tone: "default",
          group: "org",
          to: hasPermission(PERMISSIONS.DEPARTMENT_VIEW) ? "/app/departments" : undefined,
        },
        {
          label: "Người dùng",
          value: d.totalUsers,
          icon: Users,
          tone: "default",
          group: "org",
          to: hasPermission(PERMISSIONS.USER_VIEW) ? "/app/users" : undefined,
        },
      ]}
      proposalsByMonth={d.proposalsByMonth}
      reportsByMonth={d.reportsByMonth}
      recentDocuments={d.recentDocuments}
      viewAllLink={docLink()}
      extra={
        <DashboardPanel icon={Landmark} title="Tài liệu theo khoa/phòng" description="Xếp theo số tài liệu đang hoạt động, nhiều nhất ở trên.">
          {departments.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Chưa có dữ liệu</p>
          ) : (
            <div className="max-h-[26rem] overflow-y-auto pr-1">
              <RankedBarList
                label="Số tài liệu theo khoa/phòng"
                onSelect={onSelectDepartment}
                items={departments.map((item) => ({
                  id: item.departmentId,
                  label: item.departmentName,
                  value: item.count,
                  valueText: item.count.toLocaleString("vi-VN"),
                  sub: departmentTotal > 0 ? `${Math.round((item.count / departmentTotal) * 100)}% tổng số` : undefined,
                }))}
              />
            </div>
          )}
        </DashboardPanel>
      }
    />
  );
}

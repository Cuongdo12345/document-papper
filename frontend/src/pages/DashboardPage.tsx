import {
  LayoutDashboard,
  Boxes,
  Stethoscope,
  TrendingUp,
  AlertTriangle,
  ShieldAlert,
  Wrench,
  CalendarClock,
  PieChart,
  BarChart3,
  Trophy,
  CalendarRange,
  Timer,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useDashboardAssetScope } from "@/features/dashboard/hooks/useDashboardAssetScope";
import { useDashboardAlertCount } from "@/features/dashboard/hooks/useDashboardAlertCount";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePermission } from "@/hooks/usePermission";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { LoadingState } from "@/components/shared/LoadingState";
import { EmptyState } from "@/components/shared/EmptyState";
import { DashboardPanel } from "@/features/dashboard/components/DashboardPanel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PERMISSIONS } from "@/constants/permissions";
import { AdminSummarySection } from "@/features/dashboard/components/AdminSummarySection";
import { DepartmentSummarySection } from "@/features/dashboard/components/DepartmentSummarySection";
import { DashboardScopePicker } from "@/features/dashboard/components/DashboardScopePicker";
import { AssetSummaryWidget } from "@/features/dashboard/components/AssetSummaryWidget";
import { MedicalDeviceSummaryWidget } from "@/features/dashboard/components/MedicalDeviceSummaryWidget";
import { ProposalConversionWidget } from "@/features/dashboard/components/ProposalConversionWidget";
import { DeviceDamageTrendWidget } from "@/features/dashboard/components/DeviceDamageTrendWidget";
import { TopDamagedDevicesWidget, TopDamagedInkWidget } from "@/features/dashboard/components/TopDamagedWidget";
import { DeviceStatsByMonthWidget } from "@/features/dashboard/components/DeviceStatsByMonthWidget";
import { WarrantyExpiringWidget } from "@/features/dashboard/components/WarrantyExpiringWidget";
import { MaintenanceOverdueWidget } from "@/features/dashboard/components/MaintenanceOverdueWidget";
import { CalibrationDueWidget } from "@/features/dashboard/components/CalibrationDueWidget";
import { TodayTasksCard } from "@/features/dashboard/components/TodayTasksCard";
import { WorkflowOverdueApprovalsWidget } from "@/features/dashboard/components/WorkflowOverdueApprovalsWidget";

const SECTION_CLASS = "space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5";

const TAB_VALUES = ["overview", "assets", "medical-devices", "trends", "alerts"] as const;
type DashboardTab = (typeof TAB_VALUES)[number];

/**
 * [FE-37] Nút "Làm mới" + giờ cập nhật. Làm mới = invalidate MỌI query `["dashboard", ...]`
 * (tab đang mở tải lại ngay, tab khác tải lại khi mở). Giờ hiển thị = lần tải
 * thành công gần nhất trong số các query dashboard. Lưu ý: backend vẫn cache
 * mỗi API dashboard 30 giây (`DASHBOARD_CACHE_TTL_MS`) — bấm liên tục trong
 * 30 giây sẽ nhận lại cùng số liệu (đã ghi ở mô tả trang).
 */
function DashboardRefreshControl() {
  const queryClient = useQueryClient();
  const fetchingCount = useIsFetching({ queryKey: ["dashboard"] });
  // `fetchingCount` đổi mỗi khi bắt đầu/xong 1 lần tải → component render lại → giờ luôn mới nhất.
  const lastUpdated = Math.max(0, ...queryClient.getQueryCache().findAll({ queryKey: ["dashboard"] }).map((q) => q.state.dataUpdatedAt));
  const isFetching = fetchingCount > 0;

  return (
    <div className="flex items-center gap-3">
      {lastUpdated > 0 && (
        <span className="text-xs text-muted-foreground" aria-live="polite">
          Cập nhật lúc {new Date(lastUpdated).toLocaleTimeString("vi-VN")}
        </span>
      )}
      <Button
        variant="secondary"
        size="sm"
        onClick={() => queryClient.invalidateQueries({ queryKey: ["dashboard"] })}
        disabled={isFetching}
      >
        <RefreshCw className={isFetching ? "animate-spin" : undefined} aria-hidden="true" />
        Làm mới
      </Button>
    </div>
  );
}

/** [FE-37] Số mục cảnh báo trên tab "Cảnh báo" — ẩn khi đang tải hoặc = 0. */
function AlertCountBadge() {
  const count = useDashboardAlertCount();
  if (!count) return null;
  return (
    // Nền đặc + `warning-foreground` (không dùng `text-warning` trên nền nhạt: chỉ ~2:1, dưới chuẩn AA).
    <span className="ml-0.5 rounded-full bg-warning px-1.5 py-px text-xs font-semibold tabular-nums text-warning-foreground">
      {count.toLocaleString("vi-VN")}
      <span className="sr-only"> mục</span>
    </span>
  );
}

/**
 * FE-09 (nâng cấp UI, 2026-09-08) — theo yêu cầu user: chuyển layout xếp
 * chồng dài sang TABS, MỖI TAB tương ứng 1 NHÓM endpoint dashboard (khớp
 * đúng cách file `dashboard.types.ts` đã phân 3 nhóm response shape +
 * domain nghiệp vụ):
 *   - "Tổng quan": admin-summary / department/:id
 *   - "Thiết bị CNTT": assets/summary?assetType=IT (FE-44)
 *   - "Thiết bị y tế": assets/summary?assetType=MEDICAL + medical-devices/summary
 *   - "Xu hướng & Thống kê": kpi/proposal-conversion, kpi/device-damage-trend,
 *     kpi/top-damaged-*, device-stats
 *   - "Cảnh báo": assets/warranty-expiring, assets/maintenance-overdue,
 *     medical-devices/calibration-due
 * Radix `Tabs.Content` KHÔNG mount nội dung tab chưa active (trừ khi
 * `forceMount`) — mỗi tab CHỈ gọi API của chính nó khi user thật sự bấm vào,
 * không bắn cả 12 request cùng lúc như bản cũ (lợi ích phụ, không phải mục
 * tiêu chính của yêu cầu).
 */
export function DashboardPage() {
  const { data: user, isLoading } = useCurrentUser();
  const { hasPermission } = usePermission();
  const isAdmin = useIsAdmin();
  const canViewDashboard = hasPermission(PERMISSIONS.DASHBOARD_READ);
  const assetScope = useDashboardAssetScope(); // FE-44
  // MỚI (DEV-043, 2026-09-12 — user xác nhận sau khi báo lỗi Dashboard IT
  // toàn số 0): permission `DOCUMENT_VIEW_ALL_DEPARTMENTS` (DEV-040, IT đã
  // được gán) giờ CŨNG mở nút "Xem theo khoa/phòng khác" — trước đây CHỈ
  // ADMIN thấy (xem comment cũ ở `DepartmentDrilldownSection.tsx`). Dùng
  // permission thay vì hardcode role "IT" — nhất quán với cách DEV-040/041
  // đã làm, tự động áp dụng cho role khác nếu sau này được gán permission
  // này. KHÔNG đổi gì ở "Tổng quan" mặc định (vẫn đúng khoa của người gọi)
  // hay "Tổng quan hệ thống" (vẫn CHỈ ADMIN — chặn cứng phía backend,
  // KHÔNG đụng tới, xem DEV-043.md lựa chọn #3 KHÔNG được chọn).
  // DEV-154/FE-80 (L7-01): backend chỉ cho ADMIN và người có `DASHBOARD_VIEW_ALL_DEPARTMENTS` (BAN_GIAM_DOC, PHONG_VAT_TU_TTB) xem khoa khác
  // (khoa khác → 403); trước đây dùng `DOCUMENT_VIEW_ALL_DEPARTMENTS` nên cả IT cũng thấy ô chọn khoa nhưng backend mới chỉ chặn từ DEV-154.
  const canDrilldownOtherDepartments = isAdmin || hasPermission(PERMISSIONS.DASHBOARD_VIEW_ALL_DEPARTMENTS);

  // [FE-37] Tab đang xem nằm trên URL (`?tab=alerts`) — bấm vào 1 dòng trong tab rồi
  // Back / F5 / gửi link vẫn về đúng tab (trước đây luôn về "Tổng quan").
  // `replace`: đổi tab không tạo thêm mục lịch sử, Back vẫn rời Dashboard như cũ.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const requestedTab: DashboardTab = (TAB_VALUES as readonly string[]).includes(tabParam ?? "") ? (tabParam as DashboardTab) : "overview";
  // FE-44: tab loại tài sản mà người dùng không xem được → về "Tổng quan" (link cũ ?tab=assets / ?tab=medical-devices).
  const activeTab: DashboardTab =
    (requestedTab === "assets" && !assetScope.canViewIt) || (requestedTab === "medical-devices" && !assetScope.canViewMedical) ? "overview" : requestedTab;
  // [FE-67] Phạm vi số liệu của tab Tổng quan (rỗng = toàn hệ thống / chưa chọn). Chọn từ thanh xếp hạng thì đưa tiêu điểm về ô chọn.
  const [scopeDepartmentId, setScopeDepartmentId] = useState("");
  // Người không phải ADMIN mà được xem mọi khoa (BAN_GIAM_DOC, PHONG_VAT_TU_TTB) mặc định xem đúng khoa của mình — không có mục "Toàn hệ thống" (chỉ ADMIN).
  const effectiveScopeId = scopeDepartmentId || (isAdmin ? "" : (user?.department?._id ?? ""));
  const selectScopeDepartment = (id: string) => {
    setScopeDepartmentId(id);
    requestAnimationFrame(() => document.getElementById("dashboard-scope")?.focus());
  };
  const changeTab = (value: string) => setSearchParams(value === "overview" ? {} : { tab: value }, { replace: true });

  if (isLoading) return <LoadingState label="Đang tải thông tin tài khoản..." />;

  if (!canViewDashboard) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Chào mừng, ${user?.fullName ?? ""}`} description="Tổng quan hệ thống quản lý tài liệu." />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Tài khoản</p>
            <p className="mt-1 text-sm font-medium">{user?.username}</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Vai trò</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <StatusBadge variant="primary">{user?.role?.name}</StatusBadge>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Khoa/Phòng</p>
            <p className="mt-1 text-sm font-medium">{user?.department?.name ?? "—"}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tổng quan hệ thống"
        description="Số liệu cập nhật theo thời gian thực (cache 30 giây)."
        actions={<DashboardRefreshControl />}
      />

      <Tabs value={activeTab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value="overview">
            <LayoutDashboard className="size-4" aria-hidden="true" />
            Tổng quan
          </TabsTrigger>
          {/* FE-44: mỗi loại một tab, chỉ hiện khi có quyền xem loại đó. value="assets" giữ nguyên để link cũ ?tab=assets vẫn dùng được. */}
          {assetScope.canViewIt && (
            <TabsTrigger value="assets">
              <Boxes className="size-4" aria-hidden="true" />
              Thiết bị CNTT
            </TabsTrigger>
          )}
          {assetScope.canViewMedical && (
            <TabsTrigger value="medical-devices">
              <Stethoscope className="size-4" aria-hidden="true" />
              Thiết bị y tế
            </TabsTrigger>
          )}
          <TabsTrigger value="trends">
            <TrendingUp className="size-4" aria-hidden="true" />
            Xu hướng & Thống kê
          </TabsTrigger>
          <TabsTrigger value="alerts">
            <AlertTriangle className="size-4" aria-hidden="true" />
            Cảnh báo
            <AlertCountBadge />
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          {/* [FE-58 GĐ3] Việc cần làm hôm nay — gom số chờ duyệt + cảnh báo, bấm là tới đúng chỗ. */}
          <TodayTasksCard />

          {/*
            MỚI (DEV-043, 2026-09-12 — user xác nhận sau khi xem thật: số liệu
            khoa CNTT của IT luôn 0 vì khoa này thật sự không tạo đề xuất/báo
            cáo — đúng dữ liệu nhưng KHÔNG hữu ích để hiện mặc định). Với
            user CÓ `canDrilldownOtherDepartments` nhưng KHÔNG phải ADMIN
            (hiện tại: IT) — ẨN block "Tổng quan" mặc định theo khoa CỦA
            CHÍNH họ (thường rỗng/không đại diện), CHỈ hiện phần chọn khoa/
            phòng bên dưới (đã liệt kê đủ MỌI khoa, kể cả khoa của chính họ
            nếu muốn xem lại). Non-admin KHÔNG có quyền này (đa số role
            khác) vẫn giữ nguyên hành vi cũ — luôn thấy đúng khoa mình, vì
            đó là toàn bộ những gì họ được xem.
          */}
          {/*
            [FE-67] MỘT bộ widget + ô chọn phạm vi (thay cho khối "Xem theo khoa/phòng khác" vẽ lại cả dashboard lần thứ hai).
            ADMIN: "Toàn hệ thống" (mặc định) hoặc 1 khoa. Người chỉ có quyền xem mọi khoa (IT): bắt buộc chọn 1 khoa (giữ DEV-043:
            không hiện khoa của chính họ làm mặc định). Còn lại: luôn đúng khoa của mình, không có ô chọn.
          */}
          {canDrilldownOtherDepartments ? (
            <>
              <DashboardScopePicker value={effectiveScopeId} onChange={setScopeDepartmentId} allowAll={isAdmin} />
              {effectiveScopeId ? (
                <DepartmentSummarySection departmentId={effectiveScopeId} />
              ) : isAdmin ? (
                <AdminSummarySection enabled onSelectDepartment={selectScopeDepartment} />
              ) : (
                <EmptyState title="Chọn khoa/phòng để xem số liệu" message="Chọn một khoa/phòng ở ô “Phạm vi số liệu” phía trên để xem thẻ tổng hợp, xu hướng và tài liệu mới nhất của khoa/phòng đó." />
              )}
            </>
          ) : (
            <DepartmentSummarySection departmentId={user?.department?._id} />
          )}
        </TabsContent>

        {assetScope.canViewIt && (
          <TabsContent value="assets">
            <div className={SECTION_CLASS}>
              <AssetSummaryWidget assetType="IT" />
            </div>
          </TabsContent>
        )}

        {assetScope.canViewMedical && (
          <TabsContent value="medical-devices" className="space-y-4">
            <div className={SECTION_CLASS}>
              <AssetSummaryWidget assetType="MEDICAL" />
            </div>
            <div className={SECTION_CLASS}>
              <MedicalDeviceSummaryWidget />
            </div>
          </TabsContent>
        )}

        <TabsContent value="trends" className="space-y-4">
          <DashboardPanel
            headingLevel="h2"
            icon={PieChart}
            title="Tỷ lệ chuyển đổi Đề xuất → Báo cáo theo khoa/phòng"
            description="Tỷ lệ đề xuất đã có báo cáo đi kèm, cao nhất ở trên."
          >
            <ProposalConversionWidget />
          </DashboardPanel>

          <DashboardPanel headingLevel="h2" icon={BarChart3} title="Xu hướng báo cáo hư hỏng theo tháng" description="12 tháng gần nhất.">
            <DeviceDamageTrendWidget />
          </DashboardPanel>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DashboardPanel headingLevel="h2" icon={Trophy} title="Top thiết bị hỏng nhiều nhất">
              <TopDamagedDevicesWidget />
            </DashboardPanel>
            <DashboardPanel headingLevel="h2" icon={Trophy} title="Top mực hỏng nhiều nhất">
              <TopDamagedInkWidget />
            </DashboardPanel>
          </div>

          <DashboardPanel headingLevel="h2" icon={CalendarRange} title="Thống kê vật tư/thiết bị theo tháng">
            <DeviceStatsByMonthWidget />
          </DashboardPanel>
        </TabsContent>

        <TabsContent value="alerts" className="space-y-4">
          <div className={SECTION_CLASS}>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
              Tài sản sắp hết hạn bảo hành
            </h2>
            <WarrantyExpiringWidget />
          </div>

          <div className={SECTION_CLASS}>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Wrench className="size-4 text-warning" aria-hidden="true" />
              Tài sản bảo trì quá hạn
            </h2>
            <MaintenanceOverdueWidget />
          </div>

          {assetScope.canViewMedical && (
            <div className={SECTION_CLASS}>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <CalendarClock className="size-4 text-warning" aria-hidden="true" />
                Thiết bị y tế sắp/quá hạn kiểm định
              </h2>
              <CalibrationDueWidget />
            </div>
          )}

          {/* Roadmap B1 (SLA & nhắc việc Workflow, 2026-09-15) */}
          <div className={SECTION_CLASS}>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Timer className="size-4 text-warning" aria-hidden="true" />
              Đề xuất trễ hạn duyệt
            </h2>
            <WorkflowOverdueApprovalsWidget />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

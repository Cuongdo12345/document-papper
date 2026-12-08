import type { ComponentType } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, CheckCircle2, ChevronRight, ClipboardCheck, ShieldAlert, Timer, Wrench } from "lucide-react";
import { useDashboardAlertCounts } from "@/features/dashboard/hooks/useDashboardAlertCounts";
import { useDashboardAssetScope } from "@/features/dashboard/hooks/useDashboardAssetScope";
import { usePendingApprovalCount } from "@/features/documents/hooks/usePendingApprovalCount";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";

interface TaskItem {
  key: string;
  label: string;
  hint: string;
  count: number;
  to: string;
  icon: ComponentType<{ className?: string }>;
}

const TODAY_FORMAT = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * [FE-58 GĐ3] Thẻ "Việc cần làm hôm nay" ở đầu tab Tổng quan: gom những thứ đang chờ người dùng xử lý thành 1 nơi, bấm
 * vào là tới đúng chỗ. KHÔNG có endpoint mới: dùng lại số đếm hộp thư chờ duyệt (`GET /workflows/pending`, `WORKFLOW_VIEW`)
 * và 4 loại cảnh báo của tab "Cảnh báo" (cùng query key → không gọi API thêm). Chỉ hiện mục có việc (số > 0);
 * mục chờ duyệt chỉ tính khi user có `WORKFLOW_VIEW` (cùng điều kiện hiện menu "Duyệt tài liệu").
 */
export function TodayTasksCard() {
  const { hasPermission } = usePermission();
  const { canViewAny, canViewMedical } = useDashboardAssetScope();
  const canApprove = hasPermission(PERMISSIONS.WORKFLOW_VIEW);
  const pending = usePendingApprovalCount(canApprove);
  const alerts = useDashboardAlertCounts();

  const isLoading = alerts.isLoading || (canApprove && pending.isLoading);

  const items: TaskItem[] = [
    { key: "pending", label: "Tài liệu chờ bạn duyệt", hint: "Mở hộp thư duyệt", count: canApprove ? (pending.data ?? 0) : 0, to: "/app/workflows/pending", icon: ClipboardCheck },
    { key: "overdue-approvals", label: "Đề xuất trễ hạn duyệt", hint: "Đã quá thời hạn xử lý", count: alerts.overdueApprovals, to: "/app?tab=alerts", icon: Timer },
    ...(canViewAny
      ? [
          { key: "warranty", label: "Tài sản sắp hết bảo hành", hint: "Trong 30 ngày tới", count: alerts.warrantyExpiring, to: "/app?tab=alerts", icon: ShieldAlert },
          { key: "maintenance", label: "Tài sản bảo trì quá hạn", hint: "Cần lên lịch bảo trì", count: alerts.maintenanceOverdue, to: "/app?tab=alerts", icon: Wrench },
        ]
      : []),
    ...(canViewMedical
      ? [{ key: "calibration", label: "Thiết bị y tế cần kiểm định", hint: "Sắp hoặc đã quá hạn", count: alerts.calibrationDue, to: "/app?tab=alerts", icon: CalendarClock }]
      : []),
  ];
  const active = items.filter((item) => item.count > 0);

  return (
    <section aria-labelledby="today-tasks-title" className="rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="today-tasks-title" className="text-sm font-semibold text-foreground">
          Việc cần làm hôm nay
        </h2>
        <p className="text-xs capitalize text-muted-foreground">{TODAY_FORMAT.format(new Date())}</p>
      </div>

      {isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Đang kiểm tra việc cần làm...">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[62px] animate-pulse rounded-md bg-muted" />
          ))}
        </div>
      ) : active.length === 0 ? (
        <p className="flex items-center gap-3 rounded-lg bg-success/10 px-3 py-3 text-sm text-foreground">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success/15 text-success" aria-hidden="true">
            <CheckCircle2 className="size-5" />
          </span>
          Hiện không có việc nào tồn đọng — bạn đã xử lý xong mọi việc.
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {active.map(({ key, label, hint, count, to, icon: Icon }) => (
            <li key={key}>
              <Link
                to={to}
                className="group flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-warning/10 text-warning" aria-hidden="true">
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-snug text-foreground">{label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{hint}</span>
                </span>
                {/* Nền đặc + `warning-foreground`: `text-warning` trên nền nhạt chỉ ~2:1 (xem AlertCountBadge ở DashboardPage). */}
                <span className="rounded-full bg-warning px-2 py-0.5 text-xs font-semibold tabular-nums text-warning-foreground">
                  {count.toLocaleString("vi-VN")}
                  <span className="sr-only"> mục</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

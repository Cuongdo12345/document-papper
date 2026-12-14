import type { ComponentType } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, CheckCircle2, ChevronRight, ClipboardCheck, ShieldAlert, Timer, Wrench } from "lucide-react";
import { useDashboardAlertCounts } from "@/features/dashboard/hooks/useDashboardAlertCounts";
import { useDashboardAssetScope } from "@/features/dashboard/hooks/useDashboardAssetScope";
import { usePendingApprovalCount } from "@/features/documents/hooks/usePendingApprovalCount";
import { usePermission } from "@/hooks/usePermission";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { PERMISSIONS } from "@/constants/permissions";
import { useCurrentUser } from "@/hooks/useCurrentUser";

interface TaskItem {
  key: string;
  label: string;
  hint: string;
  count: number;
  to: string;
  icon: ComponentType<{ className?: string }>;
}

const TODAY_FORMAT = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });

/** Lời chào theo giờ máy người dùng. */
function greetingFor(hour: number) {
  if (hour < 11) return "Chào buổi sáng";
  if (hour < 13) return "Chào buổi trưa";
  if (hour < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

/** Tên gọi = từ cuối của họ tên (người Việt gọi theo tên: "Đỗ Mạnh Cường" → "Cường"). */
function givenName(fullName?: string) {
  const parts = fullName?.trim().split(/\s+/) ?? [];
  return parts[parts.length - 1] ?? "";
}

/**
 * [FE-58 GĐ3] Thẻ "Việc cần làm hôm nay" ở đầu tab Tổng quan: gom những thứ đang chờ người dùng xử lý thành 1 nơi, bấm
 * vào là tới đúng chỗ. KHÔNG có endpoint mới: dùng lại số đếm hộp thư chờ duyệt (`GET /workflows/pending`, `WORKFLOW_VIEW`)
 * và 4 loại cảnh báo của tab "Cảnh báo" (cùng query key → không gọi API thêm). Chỉ hiện mục có việc (số > 0);
 * mục chờ duyệt chỉ tính khi user có `WORKFLOW_VIEW` (cùng điều kiện hiện menu "Duyệt tài liệu").
 * [FE-60, học từ thẻ chào của vex.visurel.com] Đầu thẻ có lời chào theo giờ + tên người dùng và 1 câu tóm tắt số việc (số THẬT từ cùng dữ liệu bên dưới).
 */
export function TodayTasksCard() {
  const { hasPermission } = usePermission();
  const { canViewAny, canViewMedical } = useDashboardAssetScope();
  const canApprove = hasPermission(PERMISSIONS.WORKFLOW_VIEW);
  // DEV-154/FE-80 (F7-02): backend chỉ trả việc trễ hạn của mọi khoa cho ADMIN/BAN_GIAM_DOC/PHONG_VAT_TU_TTB; người còn lại chỉ khoa mình.
  const canViewAllDepartments = useIsAdmin() || hasPermission(PERMISSIONS.DASHBOARD_VIEW_ALL_DEPARTMENTS);
  const pending = usePendingApprovalCount(canApprove);
  const alerts = useDashboardAlertCounts();
  const { data: user } = useCurrentUser();

  const isLoading = alerts.isLoading || (canApprove && pending.isLoading);

  const items: TaskItem[] = [
    { key: "pending", label: "Tài liệu chờ bạn duyệt", hint: "Mở hộp thư duyệt", count: canApprove ? (pending.data ?? 0) : 0, to: "/app/workflows/pending", icon: ClipboardCheck },
    { key: "overdue-approvals", label: "Đề xuất trễ hạn duyệt", hint: canViewAllDepartments ? "Mọi khoa — đã quá thời hạn xử lý" : "Khoa của bạn — đã quá thời hạn xử lý", count: alerts.overdueApprovals, to: "/app?tab=alerts", icon: Timer },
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
  const name = givenName(user?.fullName);
  const totalCount = active.reduce((sum, item) => sum + item.count, 0);

  return (
    <section aria-labelledby="today-tasks-title" className="relative overflow-hidden rounded-xl border border-transparent bg-primary p-4 text-primary-foreground shadow-xs motion-safe:animate-reveal-up sm:p-5">
      <span aria-hidden="true" className="pointer-events-none absolute -top-10 -right-10 size-40 rounded-full bg-primary-foreground/10" />
      <div className="relative mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="text-lg font-semibold leading-tight">
            {greetingFor(new Date().getHours())}
            {name && <span>, {name}</span>}!
          </p>
          <h2 id="today-tasks-title" className="mt-0.5 text-sm">
            Việc cần làm hôm nay
            {!isLoading && active.length > 0 && (
              <span>
                {" "}
                · <span className="font-semibold tabular-nums">{totalCount.toLocaleString("vi-VN")}</span> mục đang chờ bạn
              </span>
            )}
          </h2>
        </div>
        <p className="text-xs capitalize">{TODAY_FORMAT.format(new Date())}</p>
      </div>

      {isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Đang kiểm tra việc cần làm...">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[62px] animate-pulse rounded-md bg-primary-foreground/15" />
          ))}
        </div>
      ) : active.length === 0 ? (
        <p className="flex items-center gap-3 rounded-lg border border-primary-foreground/25 px-3 py-3 text-sm">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15" aria-hidden="true">
            <CheckCircle2 className="size-5" />
          </span>
          Hiện không có việc nào tồn đọng — bạn đã xử lý xong mọi việc.
        </p>
      ) : (
        <ul className="relative grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {active.map(({ key, label, hint, count, to, icon: Icon }) => (
            <li key={key}>
              <Link
                to={to}
                className="group hover-raise flex items-center gap-3 rounded-lg border border-primary-foreground/30 px-3 py-2.5 hover:border-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15" aria-hidden="true">
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-snug">{label}</span>
                  <span className="block truncate text-xs">{hint}</span>
                </span>
                {/* [FE-66] Thẻ nền teal: viên số nền sáng + chữ teal (đồng bộ viên chênh lệch ở KpiCard hero). */}
                <span className="rounded-full bg-primary-foreground px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                  {count.toLocaleString("vi-VN")}
                  <span className="sr-only"> mục</span>
                </span>
                <ChevronRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

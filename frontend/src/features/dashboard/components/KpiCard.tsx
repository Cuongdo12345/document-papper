import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { useCountUp } from "@/hooks/useCountUp";
import { cn } from "@/lib/utils";
import { Sparkline } from "@/features/dashboard/components/Sparkline";
import type { MonthlyTrend } from "@/features/dashboard/utils/monthlyTrend";

type KpiTone = "primary" | "chart" | "success" | "warning" | "destructive" | "info" | "default";

interface KpiCardProps {
  label: string;
  value: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  tone?: KpiTone;
  className?: string;
  /**
   * [MỚI FE-18, UI_DESIGN_SYSTEM.md Mục 3/4] "display" = type scale MỚI
   * (`text-4xl`/700) dành RIÊNG cho ĐÚNG 1 KPI chính/section (đứng đầu,
   * `DashboardSummaryLayout.tsx`). Mặc định "default" (`text-2xl`/600, y hệt
   * hành vi cũ trước FE-18) — KHÔNG đổi bất kỳ nơi nào khác đang gọi
   * `KpiCard` (VD `AuditStatsTab.tsx`) trừ khi truyền tường minh `size`.
   */
  size?: "default" | "display";
  /**
   * [FE-37] Đường dẫn tới danh sách tương ứng — có thì cả thẻ thành link bấm
   * được. Caller tự quyết định có truyền hay không theo permission của trang đích.
   */
  to?: string;
  /** [FE-37] Số nguyên "đếm tăng" khi hiện ra — chỉ các widget Dashboard bật; `AuditStatsTab` giữ hiện ngay. */
  countUp?: boolean;
  /**
   * [FE-58 GĐ3] Xu hướng "tạo mới theo tháng, năm nay" từ dữ liệu backend đã trả (`buildMonthlyTrend`).
   * Không truyền = thẻ như cũ. Màu mũi tên TRUNG TÍNH (không xanh/đỏ): tài liệu nhiều hơn không tự nó tốt hay xấu.
   */
  trend?: MonthlyTrend | null;
  /** [FE-60] Thứ tự xuất hiện (so le 70ms/thẻ). Bỏ trống = hiện cùng lúc. */
  revealIndex?: number;
}

const TONE_ICON_CLASS: Record<KpiTone, string> = {
  primary: "bg-primary/15 text-primary",
  chart: "bg-chart-2/15 text-chart-2",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  destructive: "bg-destructive/15 text-destructive",
  info: "bg-info/15 text-info",
  default: "bg-muted text-muted-foreground",
};

const VALUE_SIZE_CLASS: Record<NonNullable<KpiCardProps["size"]>, string> = {
  default: "text-2xl font-semibold",
  display: "text-4xl font-bold",
};

/**
 * FE-09 (nâng cấp UI) — thẻ KPI, mỗi metric có icon + tông màu riêng để
 * quét nhanh bằng mắt (dataviz skill: "status colors reserved, ship with
 * icon + label — never color alone" — tone ở đây KHÔNG thay thế label, chỉ
 * hỗ trợ thêm). Roadmap Mục 15: "Không tự bịa trend/percentage nếu backend
 * không trả" — không có endpoint so sánh kỳ trước; `trend` (FE-58 GĐ3) chỉ dựng từ số theo tháng backend
 * ĐÃ trả (`proposalsByMonth`/`reportsByMonth`), không suy diễn thêm. Thẻ không có dữ liệu tháng (Khoa/Phòng,
 * Người dùng) không truyền `trend`.
 *
 * [FE-58] `size="display"` (KPI chính) = thẻ nền màu chính (teal) chữ sáng, có vòng tròn mờ trang trí; các thẻ khác là thẻ trắng bo lớn.
 */
export function KpiCard({ label, value, icon: Icon, tone = "default", className, size = "default", to, countUp, trend, revealIndex }: KpiCardProps) {
  const hero = size === "display";
  const content = (
    <>
      {hero && <span aria-hidden="true" className="pointer-events-none absolute -top-8 -right-8 size-32 rounded-full bg-primary-foreground/10" />}
      <div className="relative flex items-start gap-3">
        {Icon && hero && (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-foreground/15 text-primary-foreground" aria-hidden="true">
            <Icon className="size-5" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-xs", hero ? "text-primary-foreground" : "text-muted-foreground")}>{label}</p>
          <p className={cn("mt-0.5 tracking-tight tabular-nums", hero ? "text-primary-foreground" : "text-foreground", VALUE_SIZE_CLASS[size])}>
            {typeof value !== "number" ? value : countUp && Number.isInteger(value) ? <AnimatedNumber value={value} /> : value.toLocaleString("vi-VN")}
          </p>
        </div>
        {/* [FE-66, học từ Vex] thẻ thường: ô icon tròn nền nhạt đặt bên PHẢI; thẻ chính (nền teal) giữ ô vuông bên trái. */}
        {Icon && !hero && (
          <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", TONE_ICON_CLASS[tone])} aria-hidden="true">
            <Icon className="size-5" />
          </span>
        )}
      </div>
      {trend && <KpiTrendRow trend={trend} hero={hero} />}
    </>
  );
  const baseClass = cn(
    "relative flex flex-col gap-3 overflow-hidden rounded-xl border p-4 shadow-xs transition-all motion-safe:animate-reveal-up",
    hero ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card",
  );

  const revealStyle = revealIndex === undefined ? undefined : { animationDelay: `${revealIndex * 70}ms` };

  if (to) {
    return (
      <Link
        to={to}
        title={`Xem danh sách ${label.toLowerCase()}`}
        style={revealStyle}
        className={cn(
          baseClass,
          "hover-lift focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          !hero && "hover:border-primary/40",
          className,
        )}
      >
        {content}
      </Link>
    );
  }

  return (
    <div className={cn(baseClass, className)} style={revealStyle}>
      {content}
    </div>
  );
}

/**
 * [FE-58 GĐ3] Dòng xu hướng: đường mini + chữ so với tháng trước (chữ mới là thông tin chính, đường chỉ để liếc).
 * [FE-58] Thêm viên thuốc chênh lệch (↑ +26) bên phải đường; vẫn trung tính (không xanh/đỏ).
 */
function KpiTrendRow({ trend, hero }: { trend: MonthlyTrend; hero: boolean }) {
  const { thisMonth, lastMonth, points } = trend;
  const diff = lastMonth === null ? null : thisMonth - lastMonth;
  const DiffIcon = diff === null || diff === 0 ? Minus : diff > 0 ? ArrowUp : ArrowDown;
  const muted = hero ? "text-primary-foreground" : "text-muted-foreground";
  return (
    <>
      <div className="relative flex items-center justify-between gap-2">
        <p className={cn("text-xs", muted)}>
          <span className="whitespace-nowrap">
            Tháng này <span className={cn("font-semibold tabular-nums", hero ? "text-primary-foreground" : "text-foreground")}>{thisMonth.toLocaleString("vi-VN")}</span>
          </span>
          {lastMonth !== null && <span className="whitespace-nowrap tabular-nums"> · tháng trước {lastMonth.toLocaleString("vi-VN")}</span>}
        </p>
        {diff !== null && (
          <span
            className={cn(
              "flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
              hero ? "bg-primary-foreground text-primary" : "bg-muted text-foreground",
            )}
          >
            <DiffIcon className="size-3.5" aria-hidden="true" />
            {diff > 0 ? "+" : ""}
            {diff.toLocaleString("vi-VN")}
            <span className="sr-only"> so với tháng trước</span>
          </span>
        )}
      </div>
      {/* Đường xu hướng tràn mép dưới thẻ (bù padding p-4 của thẻ; thẻ có overflow-hidden + bo góc nên tự cắt đúng góc). */}
      <Sparkline fluid points={points} className={cn("mt-auto -mx-4 -mb-4 w-[calc(100%+2rem)]", hero ? "text-primary-foreground" : "text-primary")} />
    </>
  );
}

/** [FE-37] Số nguyên đếm tăng khi hiện ra + định dạng phân cách hàng nghìn kiểu Việt Nam (12.345). */
function AnimatedNumber({ value }: { value: number }) {
  const display = useCountUp(value);
  return <>{display.toLocaleString("vi-VN")}</>;
}

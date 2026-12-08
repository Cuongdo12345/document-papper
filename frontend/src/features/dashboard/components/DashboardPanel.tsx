import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface DashboardPanelProps {
  title: string;
  icon?: ComponentType<{ className?: string }>;
  /** Dòng phụ dưới tiêu đề (đơn vị, phạm vi dữ liệu…). */
  description?: ReactNode;
  /** Góc phải của đầu thẻ (VD link "Xem tất cả"). */
  action?: ReactNode;
  /** Cấp tiêu đề cho đúng thứ bậc trang: h2 khi nằm ngay dưới tiêu đề trang, h3 khi lồng trong khối h2. */
  headingLevel?: "h2" | "h3";
  className?: string;
  children: ReactNode;
}

/**
 * [FE-58] Khung chung cho các khối biểu đồ/bảng của Dashboard: thẻ bo lớn, bóng nhẹ, đầu thẻ có ô icon tông teal + tiêu đề
 * (+ mô tả, + hành động bên phải). Thay cho từng nơi tự viết `rounded-lg border … p-4` + `<h3>` rời rạc.
 */
export function DashboardPanel({ title, icon: Icon, description, action, headingLevel = "h3", className, children }: DashboardPanelProps) {
  const Heading = headingLevel;
  return (
    <section className={cn("rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5", className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {Icon && (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
              <Icon className="size-4" />
            </span>
          )}
          <div className="min-w-0">
            <Heading className="text-sm font-semibold leading-tight text-foreground">{title}</Heading>
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

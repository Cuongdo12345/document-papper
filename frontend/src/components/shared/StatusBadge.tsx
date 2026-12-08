import type { ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-border bg-muted text-muted-foreground",
        // [FE-28] `text-success` (mặc định) trên `bg-success/10` đo được
        // contrast 3.24:1 (axe-core, FE-17 Mục 5) — dưới ngưỡng AA 4.5:1.
        // Đổi riêng CHỮ sang `--success-strong` (đậm hơn, không đổi
        // border/nền, không đụng token `--success` gốc dùng ở nơi khác).
        success: "border-success/20 bg-success/10 text-success-strong",
        // [FE-58] Sáng: `text-warning` (vàng) trên nền nhạt chỉ ~2:1 (axe bắt khi có dữ liệu thật: nhãn "Chờ duyệt") → chữ dùng
        // `--warning-foreground` (nâu đậm); tối: giữ `text-warning` (vàng sáng trên nền tối vốn đã đủ tương phản).
        warning: "border-warning/30 bg-warning/10 text-warning-foreground dark:text-warning",
        destructive: "border-destructive/20 bg-destructive/10 text-destructive",
        info: "border-info/20 bg-info/10 text-info",
        primary: "border-primary/20 bg-primary/10 text-primary",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

interface StatusBadgeProps extends VariantProps<typeof badgeVariants> {
  children: ReactNode;
  className?: string;
  /** Tooltip native (vd hiện permission string kỹ thuật gốc — `PermissionBadge`). */
  title?: string;
  /** [FE-58 GĐ7] Chấm tròn màu chữ ở đầu nhãn — dùng cho nhãn trạng thái trong bảng (dễ quét bằng mắt). */
  dot?: boolean;
}

/**
 * SHARED_COMPONENTS_LIBRARY.md: "StatusBadge" — visual language THỐNG NHẤT
 * cho mọi trạng thái (Mục 26 FE-01). KHÔNG chứa bảng mapping status→màu của
 * riêng domain nào ở đây — mỗi domain (`workflowStatus` 5 giá trị,
 * `AssetStatus` 6 giá trị...) tự định nghĩa bảng label+variant RIÊNG khi
 * code FE task tương ứng (đã ghi rõ ở SHARED_COMPONENTS_LIBRARY.md — 2 enum
 * độc lập, không dùng chung 1 bảng màu).
 *
 * ```tsx
 * <StatusBadge variant="success">Active</StatusBadge>
 * <StatusBadge variant="info">System Role</StatusBadge>
 * ```
 */
export function StatusBadge({ variant, children, className, title, dot }: StatusBadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} title={title}>
      {dot && <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

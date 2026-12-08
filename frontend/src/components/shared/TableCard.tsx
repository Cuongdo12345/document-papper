import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface TableCardProps {
  children: ReactNode;
  /** Tiêu đề thanh công cụ trong thẻ (vd "Danh sách tài liệu"). Bỏ trống thì không vẽ dòng tiêu đề. */
  title?: string;
  /** Nút bên phải dòng tiêu đề (vd "Xuất Excel") — caller tự bọc PermissionGuard trước khi truyền vào. */
  actions?: ReactNode;
  className?: string;
}

/**
 * [FE-58 GĐ4] Khung "thẻ bảng": gom thanh lọc (`FilterBar variant="embedded"`) + `DataTable` vào MỘT thẻ nổi
 * (nền thẻ, viền, bóng nhẹ) — thay cho chuỗi class `divide-y ... rounded-lg border` từng bị chép ở 21 trang.
 * `divide-y` tự kẻ đường ngăn giữa các khối con. Khung viền riêng của `DataTable` đặt bên trong được tắt ngay tại đây
 * (`[&_div:has(>table)]`) — trang KHÔNG cần truyền `className="rounded-none border-0"` cho `DataTable` nữa.
 * Phân trang vẫn đặt NGAY SAU thẻ (chưa nằm trong thẻ — sẽ chuyển dần khi rà từng module, GĐ5).
 */
export function TableCard({ children, title, actions, className }: TableCardProps) {
  return (
    <div className={cn("divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-xs [&_div:has(>table)]:rounded-none [&_div:has(>table)]:border-0 [&_div:has(>ul)]:rounded-none [&_div:has(>ul)]:border-0", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          {title ? <p className="text-base font-semibold text-foreground">{title}</p> : <span />}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

interface PageHeaderProps {
  title: string;
  description?: string;
  breadcrumb?: BreadcrumbItem[];
  /** Action chính (vd nút "+ Thêm mới") — tự ẩn theo permission bằng cách bọc PermissionGuard TRƯỚC KHI truyền vào đây. */
  actions?: ReactNode;
  className?: string;
}

/**
 * SHARED_COMPONENTS_LIBRARY.md: "PageHeader" — tiêu đề trang chuẩn hoá,
 * dùng lại ở MỌI trang danh sách/chi tiết từ FE-02 trở đi (Design System
 * Rule, FE-01 Mục 42: không thiết kế mỗi page 1 kiểu).
 * [FE-58] Dải tiêu đề tô nền nhạt tràn hết bề ngang vùng nội dung (`-mx-6 -mt-6` triệt tiêu padding `p-6` của
 * `<main>` ở AppLayout — PageHeader phải là phần tử ĐẦU TIÊN trong trang). Trang có khung hẹp (vd AssetScanPage)
 * truyền `className="mx-0 mt-0 rounded-lg"` để tắt hiệu ứng tràn.
 */
export function PageHeader({ title, description, breadcrumb, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("-mx-6 -mt-6 flex flex-col gap-1 border-b border-border bg-accent/40 px-6 pb-5 pt-5", className)}>
      {breadcrumb && breadcrumb.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted-foreground">
          {breadcrumb.map((item, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3" aria-hidden="true" />}
              {item.to ? (
                <Link to={item.to} className="hover:text-foreground hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span aria-current="page">{item.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

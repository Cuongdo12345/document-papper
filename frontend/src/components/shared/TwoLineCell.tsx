import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface TwoLineCellProps {
  /** Dòng chính (đậm) — thường là tên/tiêu đề, có thể là `<Link>`. */
  title: ReactNode;
  /** Dòng phụ nhỏ (vd mã tài liệu, username). Bỏ trống thì chỉ còn dòng chính. */
  sub?: ReactNode;
  /** Dòng phụ chữ mono (mặc định, hợp với mã). Đặt `false` khi dòng phụ là chữ thường (đơn vị, tên in, email…). */
  subMono?: boolean;
  className?: string;
}

/**
 * [FE-58 GĐ7] Ô bảng 2 dòng: tên đậm + mã mờ nhỏ bên dưới — thay cho 2 cột chữ riêng (Mã / Tiêu đề)
 * để bảng bớt rộng. Dùng trong `DataTableColumn.render`.
 */
export function TwoLineCell({ title, sub, subMono = true, className }: TwoLineCellProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="truncate font-medium text-foreground">{title}</div>
      {sub && <div className={cn("mt-0.5 truncate text-xs text-muted-foreground", subMono && "font-mono")}>{sub}</div>}
    </div>
  );
}

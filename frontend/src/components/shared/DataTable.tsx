import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { LoadingState } from "@/components/shared/LoadingState";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { DataTableCards } from "@/components/shared/DataTableCards";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  className?: string;
  /** Field gửi lên `sortBy` API khi user click header — mặc định dùng `key`. */
  sortKey?: string;
  /**
   * [FE-58 GĐ8] Cột chữ dài (tên, email, ghi chú…): cho XUỐNG DÒNG (rộng tối thiểu ~10rem, tối đa ~24rem) thay vì ép 1 dòng.
   * Mặc định (không đặt) vẫn 1 dòng — dùng cho mã, ngày, số, badge. Một ô dài không còn kéo cả bảng rộng ra.
   */
  wrap?: boolean;
  /**
   * [FE-58 GĐ8] Ẩn cột khi cửa sổ trình duyệt hẹp hơn mốc Tailwind (md 768 / lg 1024 / xl 1280 / 2xl 1536px; vùng nội dung hẹp hơn
   * cửa sổ ~256px do thanh bên). Dùng cho cột phụ — caller NÊN đưa thông tin đó xuống dòng phụ của ô chính (`TwoLineCell`,
   * bọc `<span className="xl:hidden">` cùng mốc) để không mất dữ liệu.
   */
  hideBelow?: "md" | "lg" | "xl" | "2xl";
}

/** Class tĩnh (Tailwind cần thấy nguyên chuỗi, không ghép động). */
const HIDE_BELOW_CLASS = {
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
  "2xl": "hidden 2xl:table-cell",
} as const;

/**
 * [MỚI 2026-09-16, DEV-060] Bật cột checkbox chọn nhiều dòng — TUỲ CHỌN,
 * không truyền thì `DataTable` render y hệt trước đây (backward-compatible
 * với 13 trang danh sách hiện có, đa số KHÔNG dùng tính năng này).
 * `selectedIds`/`onToggleRow`/`onToggleAll` do CALLER quản lý state (component
 * này thuần hiển thị, cùng triết lý `rowActions`) — xem `useRowSelection`.
 */
export interface DataTableSelection {
  selectedIds: Set<string>;
  onToggleRow: (id: string) => void;
  onToggleAll: (checked: boolean) => void;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  keyExtractor: (row: T) => string;
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyMessage?: string;
  /** Cột hành động cuối bảng — caller tự pre-filter theo permission (PermissionGuard). */
  rowActions?: (row: T) => ReactNode;
  sortBy?: string;
  order?: "asc" | "desc";
  onSortChange?: (sortBy: string) => void;
  className?: string;
  /** Cột checkbox đầu bảng — xem `DataTableSelection`. */
  selection?: DataTableSelection;
  /**
   * [FE-58 GĐ7] Bấm vào dòng (không tính bấm vào link/nút/ô chọn bên trong) — vd mở khung xem nhanh.
   * Chuột chỉ là đường tắt: caller PHẢI có đường tương đương bằng bàn phím (vd nút trong `rowActions`).
   */
  onRowClick?: (row: T) => void;
  /** [FE-58 GĐ7] Id dòng đang được xem nhanh — tô nền + vạch teal bên trái, và giữ nút thao tác luôn hiện. */
  activeRowId?: string | null;
}

/**
 * SHARED_COMPONENTS_LIBRARY.md: "DataTable" — bảng dữ liệu chuẩn dùng chung
 * mọi domain list (Users/Departments/Documents/Assets...). Theo đúng "Table
 * UX Rules" (FE_UI_DEVELOPMENT_ROADMAP.md Mục 22): server-side sort (không
 * tự sort client), skeleton khi loading, EmptyState khi rỗng, ErrorState+
 * retry khi lỗi. Pagination TÁCH RIÊNG (`components/shared/Pagination.tsx`),
 * KHÔNG nhúng vào component này.
 */
export function DataTable<T>({
  columns,
  data,
  keyExtractor,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  emptyTitle,
  emptyMessage,
  rowActions,
  sortBy,
  order,
  onSortChange,
  className,
  selection,
  onRowClick,
  activeRowId,
}: DataTableProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // [FE-58 GĐ8 — G] Màn hẹp (<768px): hiện THẺ thay vì bảng. Môi trường không có matchMedia (test jsdom) → false → vẫn là bảng.
  const isMobile = useMediaQuery("(max-width: 767px)");
  // [FE-58 GĐ8] Còn cột bị che bên phải → cột "Hành động" (đã ghim) hiện bóng ngăn cách.
  const [overflowRight, setOverflowRight] = useState(false);
  const showTable = !isError && !isLoading && data.length > 0 && !isMobile;
  useEffect(() => {
    const el = scrollRef.current;
    if (!showTable || !el) return;
    const update = () => setOverflowRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [showTable, data, columns.length]);

  if (isError) {
    return <ErrorState message={errorMessage} onRetry={onRetry} />;
  }

  if (isLoading) {
    return <LoadingState variant="skeleton-table" />;
  }

  if (data.length === 0) {
    return <EmptyState title={emptyTitle} message={emptyMessage} />;
  }

  if (isMobile) {
    return (
      <DataTableCards
        columns={columns}
        data={data}
        keyExtractor={keyExtractor}
        rowActions={rowActions}
        sortBy={sortBy}
        order={order}
        onSortChange={onSortChange}
        className={className}
        selection={selection}
        onRowClick={onRowClick}
        activeRowId={activeRowId}
      />
    );
  }

  return (
    <div ref={scrollRef} data-overflow={overflowRight ? "true" : undefined} className={cn("group/table overflow-x-auto rounded-lg border border-border", className)}>
      <table className="w-full text-sm">
        <thead className="border-b border-border bg-muted/50 text-left text-xs font-semibold text-muted-foreground">
          <tr>
            {selection && (
              <th className="w-10 whitespace-nowrap px-4 py-3">
                <input
                  type="checkbox"
                  checked={data.length > 0 && data.every((row) => selection.selectedIds.has(keyExtractor(row)))}
                  ref={(el) => {
                    if (el) {
                      const checkedCount = data.filter((row) => selection.selectedIds.has(keyExtractor(row))).length;
                      el.indeterminate = checkedCount > 0 && checkedCount < data.length;
                    }
                  }}
                  onChange={(e) => selection.onToggleAll(e.target.checked)}
                  className="size-4 rounded border-input accent-primary"
                  aria-label="Chọn tất cả dòng đang hiển thị"
                />
              </th>
            )}
            {columns.map((col) => {
              const key = col.sortKey ?? col.key;
              const isSortable = !!onSortChange;
              const isActive = sortBy === key;
              return (
                <th
                  key={col.key}
                  className={cn(
                    col.wrap ? "min-w-40" : "whitespace-nowrap",
                    "px-4 py-3",
                    col.hideBelow && HIDE_BELOW_CLASS[col.hideBelow],
                    // [FE-59] Cột sắp xếp được: chữ đậm màu lên + mũi tên rõ dần khi rê chuột (mũi tên chưa chọn mờ 40% → 80%).
                    isSortable && "group/sort cursor-pointer select-none transition-colors hover:text-foreground",
                    col.className,
                  )}
                  onClick={isSortable ? () => onSortChange!(key) : undefined}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.header}
                    {isSortable &&
                      (isActive ? (
                        order === "asc" ? (
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3.5 opacity-40 transition-opacity group-hover/sort:opacity-80" aria-hidden="true" />
                      ))}
                  </span>
                </th>
              );
            })}
            {rowActions && (
              // [GĐ8] Ghim mép phải: nút thao tác luôn thấy dù bảng cuộn ngang. Nền đặc (pha sẵn màu header) để chữ phía dưới không lộ ra.
              <th className="sticky right-0 z-[1] whitespace-nowrap bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] px-4 py-3 text-right group-data-[overflow=true]/table:shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]">
                Hành động
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {data.map((row) => (
            <tr
              key={keyExtractor(row)}
              data-active={activeRowId === keyExtractor(row) ? "true" : undefined}
              onClick={onRowClick ? (e) => !(e.target as HTMLElement).closest("a,button,input,label,select,textarea") && onRowClick(row) : undefined}
              className={cn(
                // [FE-59] Rê chuột: nền teal nhạt + vạch teal 3px (mờ 35%) trượt vào mép trái; dòng đang xem nhanh giữ vạch đậm 100%.
                "group/row transition-[background-color,box-shadow] hover:bg-accent/40 hover:shadow-[inset_3px_0_0_color-mix(in_oklab,var(--primary)_35%,transparent)] data-[active=true]:bg-accent/60 data-[active=true]:shadow-[inset_3px_0_0_var(--primary)]",
                onRowClick && "cursor-pointer",
              )}
            >
              {selection && (
                <td className="whitespace-nowrap px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selection.selectedIds.has(keyExtractor(row))}
                    onChange={() => selection.onToggleRow(keyExtractor(row))}
                    className="size-4 rounded border-input accent-primary"
                    aria-label="Chọn dòng này"
                  />
                </td>
              )}
              {columns.map((col) => (
                <td key={col.key} className={cn("px-4 py-3", col.wrap ? "min-w-40 max-w-sm whitespace-normal break-words" : "whitespace-nowrap", col.hideBelow && HIDE_BELOW_CLASS[col.hideBelow], col.className)}>
                  {col.render ? col.render(row) : String((row as Record<string, unknown>)[col.key] ?? "—")}
                </td>
              ))}
              {rowActions && (
                // [FE-58 GĐ4] Nút chỉ có biểu tượng (có aria-label) hiện nền/màu chủ đạo nhạt khi rê chuột hoặc focus — áp tập trung ở đây.
                // [GĐ8] Cột ghim mép phải + nút LUÔN hiện (GĐ7 từng làm mờ hẳn tới khi rê chuột → khi cột nằm ngoài màn hình người dùng không thấy nút nào).
                // Nền đặc theo trạng thái dòng (thường / rê chuột / đang xem nhanh) vì ô ghim không được trong suốt.
                <td className="sticky right-0 z-[1] whitespace-nowrap bg-card px-4 py-3 text-right group-hover/row:bg-[color-mix(in_oklab,var(--accent)_40%,var(--card))] group-data-[active=true]/row:bg-[color-mix(in_oklab,var(--accent)_60%,var(--card))] group-data-[overflow=true]/table:shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)] [&_button[aria-label]]:transition-[color,background-color,scale] [&_button[aria-label]:focus-visible]:bg-primary/10 [&_button[aria-label]:hover]:bg-primary/10 [&_button[aria-label]:hover]:text-primary motion-safe:[&_button[aria-label]:hover]:scale-105 motion-safe:[&_button[aria-label]:active]:scale-[0.97]">
                  {rowActions(row)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

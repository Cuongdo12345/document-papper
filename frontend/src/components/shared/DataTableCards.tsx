import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DataTableColumn, DataTableSelection } from "@/components/shared/DataTable";

interface DataTableCardsProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  keyExtractor: (row: T) => string;
  rowActions?: (row: T) => ReactNode;
  sortBy?: string;
  order?: "asc" | "desc";
  onSortChange?: (sortBy: string) => void;
  className?: string;
  selection?: DataTableSelection;
  onRowClick?: (row: T) => void;
  activeRowId?: string | null;
}

/**
 * [FE-58 GĐ8 — bước G] Dạng THẺ của `DataTable` cho màn hẹp (<768px, do `DataTable` chọn bằng `useMediaQuery`).
 * Cùng `columns`/`rowActions`/`selection`/`onRowClick` với bảng nên 21 trang KHÔNG phải sửa gì:
 * - Cột đầu = tiêu đề thẻ (thường là ô hai dòng tên + mã); các cột còn lại = cặp "nhãn: giá trị".
 * - Cột có `hideBelow` bị bỏ — đúng như bảng (mọi mốc đều ẩn ở <768px) vì thông tin đó đã nằm ở dòng phụ của ô chính.
 * - Hàng nút thao tác nằm cuối thẻ, không cuộn ngang nên không bị che.
 * - Bảng mất hàng tiêu đề để bấm sắp xếp → có ô chọn "Sắp xếp" + nút đổi chiều thay thế.
 */
export function DataTableCards<T>({
  columns,
  data,
  keyExtractor,
  rowActions,
  sortBy,
  order,
  onSortChange,
  className,
  selection,
  onRowClick,
  activeRowId,
}: DataTableCardsProps<T>) {
  const [titleCol, ...restCols] = columns;
  const detailCols = restCols.filter((col) => !col.hideBelow);
  const renderCell = (col: DataTableColumn<T>, row: T) =>
    col.render ? col.render(row) : String((row as Record<string, unknown>)[col.key] ?? "—");

  const allChecked = !!selection && data.every((row) => selection.selectedIds.has(keyExtractor(row)));
  const someChecked = !!selection && !allChecked && data.some((row) => selection.selectedIds.has(keyExtractor(row)));

  return (
    <div className={cn("divide-y divide-border rounded-lg border border-border", className)}>
      {(selection || onSortChange) && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {selection ? (
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={allChecked}
                ref={(el) => {
                  if (el) el.indeterminate = someChecked;
                }}
                onChange={(e) => selection.onToggleAll(e.target.checked)}
                className="size-4 rounded border-input accent-primary"
              />
              Chọn tất cả
            </label>
          ) : (
            <span />
          )}
          {onSortChange && (
            <div className="inline-flex items-center gap-1">
              <label htmlFor="cards-sort" className="sr-only">
                Sắp xếp theo
              </label>
              <select
                id="cards-sort"
                value={sortBy ?? ""}
                onChange={(e) => e.target.value !== sortBy && onSortChange(e.target.value)}
                className="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
              >
                <option value="" disabled>
                  Sắp xếp theo…
                </option>
                {columns.map((col) => (
                  <option key={col.key} value={col.sortKey ?? col.key}>
                    {col.header}
                  </option>
                ))}
              </select>
              {sortBy && (
                <button
                  type="button"
                  aria-label={order === "asc" ? "Đang tăng dần, bấm để giảm dần" : "Đang giảm dần, bấm để tăng dần"}
                  onClick={() => onSortChange(sortBy)}
                  className="rounded-md border border-input bg-background p-1 text-foreground"
                >
                  {order === "asc" ? <ArrowUp className="size-3.5" aria-hidden="true" /> : <ArrowDown className="size-3.5" aria-hidden="true" />}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <ul className="divide-y divide-border">
        {data.map((row) => {
          const id = keyExtractor(row);
          return (
            <li
              key={id}
              data-active={activeRowId === id ? "true" : undefined}
              onClick={onRowClick ? (e) => !(e.target as HTMLElement).closest("a,button,input,label,select,textarea") && onRowClick(row) : undefined}
              className={cn(
                // Thẻ còn chỗ chiều dọc: cho dòng bị `truncate` (TwoLineCell) xuống dòng thay vì cắt "…".
                "space-y-2 px-3 py-3 text-sm [&_.truncate]:overflow-visible [&_.truncate]:whitespace-normal data-[active=true]:bg-accent/60 data-[active=true]:shadow-[inset_3px_0_0_var(--primary)]",
                onRowClick && "cursor-pointer active:bg-accent/40",
              )}
            >
              <div className="flex items-start gap-3">
                {selection && (
                  <input
                    type="checkbox"
                    checked={selection.selectedIds.has(id)}
                    onChange={() => selection.onToggleRow(id)}
                    className="mt-0.5 size-4 shrink-0 rounded border-input accent-primary"
                    aria-label="Chọn dòng này"
                  />
                )}
                <div className="min-w-0 flex-1 break-words font-medium text-foreground">{titleCol && renderCell(titleCol, row)}</div>
              </div>
              {detailCols.length > 0 && (
                <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
                  {detailCols.map((col) => (
                    <div key={col.key} className="contents">
                      <dt className="text-xs text-muted-foreground">{col.header}</dt>
                      <dd className="min-w-0 break-words">{renderCell(col, row)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {rowActions && (
                <div className="flex justify-end border-t border-border pt-2 [&_button[aria-label]:hover]:bg-primary/10 [&_button[aria-label]:hover]:text-primary">
                  {rowActions(row)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

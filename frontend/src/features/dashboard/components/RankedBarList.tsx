import type { ReactNode } from "react";

export interface RankedBarItem {
  id: string;
  label: string;
  /** Giá trị quyết định độ dài thanh. */
  value: number;
  /** Chữ hiện bên phải (mặc định: `value` định dạng kiểu Việt Nam). */
  valueText?: ReactNode;
  /** Dòng phụ nhỏ dưới tên (VD "9/12 đề xuất đã có báo cáo"). */
  sub?: ReactNode;
}

interface RankedBarListProps {
  items: RankedBarItem[];
  /** Giá trị ứng với thanh đầy 100%. Mặc định = giá trị lớn nhất trong danh sách. */
  max?: number;
  /** Tên danh sách cho trình đọc màn hình. */
  label: string;
  /** [FE-67] Có thì tên mỗi dòng là nút bấm (VD chọn khoa/phòng để xem số liệu riêng). */
  onSelect?: (id: string) => void;
}

/**
 * [FE-58] Danh sách xếp hạng có thanh ngang — thay cho bảng 2 cột toàn chữ số ("Tài liệu theo khoa/phòng", tỷ lệ chuyển đổi).
 * CSS thuần, không thêm thư viện. Thanh chỉ để liếc so sánh; con số thật luôn hiện bằng chữ bên cạnh (không dựa vào màu/độ dài).
 * Thứ tự là thứ tự caller truyền vào (caller tự sắp). Thanh "mọc" từ trái sang (tắt khi hệ điều hành bật giảm chuyển động).
 */
export function RankedBarList({ items, max, label, onSelect }: RankedBarListProps) {
  const scale = Math.max(1, max ?? Math.max(0, ...items.map((i) => i.value)));
  return (
    <ol aria-label={label} className="space-y-3.5">
      {items.map((item, index) => {
        const pct = item.value <= 0 ? 0 : Math.min(100, Math.max(2, (item.value / scale) * 100));
        return (
          <li key={item.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5">
            <span className="text-xs tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="min-w-0">
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  title={`Xem số liệu của ${item.label}`}
                  className="block max-w-full truncate rounded-sm text-left text-sm font-medium text-foreground link-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {item.label}
                </button>
              ) : (
                <span className="block truncate text-sm font-medium text-foreground" title={item.label}>
                  {item.label}
                </span>
              )}
              {item.sub && <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>}
            </span>
            <span className="text-sm font-semibold tabular-nums text-foreground">{item.valueText ?? item.value.toLocaleString("vi-VN")}</span>
            <div aria-hidden="true" className="col-start-2 col-end-4 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full origin-left animate-bar-grow-x rounded-full bg-primary" style={{ width: `${pct}%`, animationDelay: `${index * 40}ms` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

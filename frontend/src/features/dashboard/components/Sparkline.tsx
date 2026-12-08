import { useId } from "react";
import { cn } from "@/lib/utils";

interface SparklineProps {
  /** Giá trị theo thứ tự thời gian (≥ 2 điểm mới vẽ). Không nội suy/làm mượt: nối thẳng các điểm thật. */
  points: number[];
  className?: string;
}

const WIDTH = 144;
const HEIGHT = 36;
const PAD = 3;

/**
 * [FE-58 GĐ3] Đường xu hướng mini cho thẻ KPI — SVG thuần (không thêm thư viện biểu đồ, CLAUDE.md §11/§12).
 * Chỉ trang trí: số liệu chính xác và ý nghĩa đọc ở chữ đi kèm (`aria-hidden`).
 * Màu theo `currentColor` (caller đặt `text-primary`…) nên tự đổi theo sáng/tối.
 * Điểm cuối có chấm để mắt biết "đang ở đây". Trục Y luôn bắt đầu từ 0 để đường không phóng đại dao động nhỏ.
 */
export function Sparkline({ points, className }: SparklineProps) {
  const gradientId = useId();
  if (points.length < 2) return null;

  const max = Math.max(1, ...points);
  const stepX = (WIDTH - PAD * 2) / (points.length - 1);
  const coords = points.map((value, i) => ({
    x: PAD + i * stepX,
    y: HEIGHT - PAD - (value / max) * (HEIGHT - PAD * 2),
  }));
  const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  const area = `${PAD},${HEIGHT} ${line} ${last.x.toFixed(1)},${HEIGHT}`;

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className={cn("h-9 w-36 overflow-visible", className)} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${gradientId})`} />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last.x} cy={last.y} r="2.5" fill="currentColor" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

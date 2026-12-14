import { useId } from "react";
import { cn } from "@/lib/utils";

interface SparklineProps {
  /** Giá trị theo thứ tự thời gian (≥ 2 điểm mới vẽ). Không nội suy/làm mượt: nối thẳng các điểm thật. */
  points: number[];
  className?: string;
  /**
   * [FE-60, học từ vex.visurel.com] Vẽ tràn ngang theo bề rộng khung chứa (caller cho `-mx-*`/`-mb-*` để chạm mép thẻ):
   * đường bắt đầu sát mép trái, vùng tô kéo xuống tận đáy. Chấm điểm cuối là thẻ HTML (SVG giãn không đều sẽ làm chấm méo).
   */
  fluid?: boolean;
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
export function Sparkline({ points, className, fluid }: SparklineProps) {
  const gradientId = useId();
  if (points.length < 2) return null;

  const max = Math.max(1, ...points);
  const startX = fluid ? 0 : PAD;
  const endX = WIDTH - PAD * (fluid ? 3 : 1);
  const stepX = (endX - startX) / (points.length - 1);
  const coords = points.map((value, i) => ({
    x: startX + i * stepX,
    y: HEIGHT - PAD - (value / max) * (HEIGHT - PAD * 2),
  }));
  const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  const area = `${startX},${HEIGHT} ${line} ${last.x.toFixed(1)},${HEIGHT}`;

  if (fluid) {
    return (
      <div className={cn("relative h-14 w-full", className)} aria-hidden="true">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="size-full" focusable="false">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <polygon points={area} fill={`url(#${gradientId})`} />
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span
          className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card"
          style={{ left: `${(last.x / WIDTH) * 100}%`, top: `${(last.y / HEIGHT) * 100}%` }}
        />
      </div>
    );
  }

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

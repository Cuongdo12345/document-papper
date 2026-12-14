import { BarChart3 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";

interface TrendSeries {
  label: string;
  color: "primary" | "chart-2";
  data: { label: string; value: number }[];
}

interface MonthlyTrendBarsProps {
  series: TrendSeries[];
  /** Nhãn trục — merge theo THỨ TỰ (KHÔNG theo `label` string, vì backend trả `_id` số tháng 1-12 hoặc `monthLabel` "YYYY-MM" khác nhau tuỳ endpoint). */
  categories: string[];
  /** [FE-37] Tên biểu đồ cho trình đọc màn hình. */
  label?: string;
  /** [FE-37] Lời nhắn khi không có dữ liệu (không có tháng nào, hoặc mọi tháng đều 0). */
  emptyMessage?: string;
  /** [FE-58] Vị trí cột cần làm nổi (VD tháng hiện tại): nền nhạt + nhãn đậm. Bỏ trống = không làm nổi cột nào. */
  highlightIndex?: number;
}

/**
 * `primary`/`chart-2` — KHÔNG dùng `info`: `--primary` (H240) và `--info`
 * (H235) quá gần hue, đã đo bằng `validate_palette.js` (dataviz skill) —
 * normal-vision ΔE 11.3, dưới ngưỡng bắt buộc 15 (không phân biệt được kể
 * cả mắt thường). `--chart-2` (cam, H50 từ FE-66 — số đo ở `index.css`).
 */
const COLOR_CLASS: Record<TrendSeries["color"], { bar: string; dot: string }> = {
  primary: { bar: "bg-primary", dot: "bg-primary" },
  "chart-2": { bar: "bg-chart-2", dot: "bg-chart-2" },
};

/** [FE-58] Làm tròn LÊN tới mốc "đẹp" (1, 2, 4, 5, 10, 20, 25, 50, 100…) để trục dọc có 2–3 vạch chia số nguyên. */
function niceCeil(value: number): number {
  if (value <= 1) return 1;
  if (value <= 2) return 2;
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((v) => v >= value) ?? 10 * magnitude;
}

/**
 * FE-09 (nâng cấp UI) — bar chart CSS thuần (KHÔNG thêm charting library —
 * CLAUDE.md Mục 25: không cài dependency chỉ vì tiện). Áp mark spec theo
 * dataviz skill: thanh mảnh + bo góc đầu dữ liệu, khoảng cách 2px giữa các
 * thanh, legend luôn hiện với >=2 series, tooltip hover per-column (CSS
 * `group-hover`, không cần JS state) thay vì chỉ dựa `title` native — chỉ
 * trực quan hoá dữ liệu API thật, không nội suy/làm mượt.
 *
 * [FE-37] Mỗi cột focus được (Tab, hoặc chạm trên điện thoại) → hiện tooltip +
 * có `aria-label` đọc đủ số liệu tháng đó — trước đây chỉ xem được bằng rê
 * chuột. Cột "mọc" từ đáy lên, lệch nhịp nhẹ theo tháng (tắt khi hệ điều hành
 * bật giảm chuyển động — rule chung ở `index.css`). Toàn bộ = 0 thì hiện trạng
 * thái rỗng thay vì 1 hàng cột lùn tối thiểu trông như lỗi hiển thị.
 *
 * [FE-58] Làm đẹp: trục dọc + vạch kẻ mờ (mốc đẹp), tháng không có dữ liệu KHÔNG vẽ thanh lùn,
 * thanh có bề rộng tối đa (ít tháng không còn thành khối to), cột hiện tại được làm nổi,
 * legend kèm tổng từng nhóm.
 */
export function MonthlyTrendBars({ series, categories, label = "Biểu đồ cột theo tháng", emptyMessage, highlightIndex }: MonthlyTrendBarsProps) {
  const allValues = series.flatMap((s) => s.data.map((d) => d.value));
  const maxValue = Math.max(1, ...allValues);

  if (categories.length === 0 || allValues.every((v) => v === 0)) {
    return <EmptyState icon={BarChart3} title="Chưa có dữ liệu" message={emptyMessage} className="py-8" />;
  }

  const top = niceCeil(maxValue);
  const ticks = Number.isInteger(top / 2) && top >= 4 ? [top, top / 2, 0] : [top, 0];
  const few = categories.length <= 4;

  return (
    <div className="space-y-3">
      {series.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {series.map((s) => (
            <div key={s.label} className="flex items-center gap-1.5 text-xs">
              <span className={`size-2.5 shrink-0 rounded-full ${COLOR_CLASS[s.color].dot}`} aria-hidden="true" />
              <span className="text-muted-foreground">{s.label}</span>
              <span className="font-semibold tabular-nums text-foreground">{s.data.reduce((sum, d) => sum + d.value, 0).toLocaleString("vi-VN")}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        {/* Nhãn trục dọc — chỉ để liếc (aria-hidden): số liệu chính xác nằm ở aria-label từng cột. */}
        <div aria-hidden="true" className="h-36 w-7 shrink-0 pt-4 text-right text-[10px] text-muted-foreground tabular-nums">
          <div className="relative h-32">
            {ticks.map((t, i) => (
              <span key={t} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}>
                {t}
              </span>
            ))}
          </div>
        </div>

        <div className="relative min-w-0 flex-1">
          {/* Vạch kẻ ngang: nằm đúng vùng vẽ cột (`pt-4` rồi cao h-32), nằm DƯỚI cột (cột có z-[1]). */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-4 flex h-32 flex-col justify-between">
            {ticks.map((t, i) => (
              <div key={t} className={i === ticks.length - 1 ? "border-t border-border" : "border-t border-dashed border-border/70"} />
            ))}
          </div>

          {/* `overflow-x-auto` kéo theo cắt cả chiều dọc → tooltip phía trên cột từng bị cắt mất.
              `pt-20 -mt-20`: chừa chỗ cho tooltip BÊN TRONG vùng cuộn mà không đổi bố cục.
              `justify-center` chỉ khi ít cột (nhiều cột + justify-center làm mất đầu bên trái khi cuộn). */}
          <div role="list" aria-label={label} className={`relative z-[1] -mt-20 flex items-end gap-2 overflow-x-auto pt-20 pb-1 ${few ? "justify-center" : ""}`}>
            {categories.map((cat, i) => {
              const values = series.map((s) => ({ label: s.label, value: s.data[i]?.value ?? 0, color: s.color }));
              const isHighlight = i === highlightIndex;

              return (
                <div
                  key={cat}
                  role="listitem"
                  tabIndex={0}
                  aria-label={`${cat}: ${values.map((v) => `${v.label} ${v.value}`).join(", ")}`}
                  className={`group relative flex min-w-9 flex-1 flex-col items-center gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring ${few ? "max-w-28" : ""} ${isHighlight ? "bg-primary/5" : ""}`}
                >
                  {/* Tooltip — hiện khi hover HOẶC focus cột (bàn phím/chạm), CSS thuần không cần JS state, theo dataviz skill Mục "hover layer by default".
                      `aria-hidden`: nội dung đã có ở `aria-label` của cột, tránh trình đọc màn hình đọc 2 lần. */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-full z-10 mb-1.5 hidden min-w-max -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md group-hover:block group-focus:block"
                    style={{ left: "50%" }}
                  >
                    <p className="mb-1 font-medium">{cat}</p>
                    {values.map((v) => (
                      <p key={v.label} className="flex items-center gap-1.5">
                        <span className={`size-1.5 shrink-0 rounded-full ${COLOR_CLASS[v.color].dot}`} aria-hidden="true" />
                        <span className="text-muted-foreground">{v.label}:</span>
                        <span className="font-medium">{v.value}</span>
                      </p>
                    ))}
                  </div>

                  {/* `pt-4` — chừa chỗ cho nhãn giá trị của thanh cao nhất (100%), tránh bị cắt ở mép trên card. */}
                  <div className="flex h-36 w-full items-end justify-center gap-0.5 pt-4">
                    {values.map((v) => {
                      // Tháng không có gì → KHÔNG vẽ thanh (trước đây là vạch lùn 3% trông như lỗi); có thì tối thiểu 4% để còn thấy.
                      const heightPct = v.value === 0 ? 0 : Math.max(4, (v.value / top) * 100);
                      return (
                        <div key={v.label} className="relative flex h-full w-full max-w-6 items-end justify-center">
                          {/* Nhãn giá trị TRỰC TIẾP trên thanh — CHỈ khi 1 series (dataviz skill: "selective direct labels,
                              never a number on every point" — với >=2 series con số dày đặc sẽ rối, tooltip hover đã đủ). */}
                          {series.length === 1 && v.value > 0 && (
                            <span
                              aria-hidden="true"
                              className="absolute text-[10px] font-medium text-muted-foreground animate-in fade-in-0 duration-500"
                              style={{ bottom: `calc(${heightPct}% + 4px)` }}
                            >
                              {v.value}
                            </span>
                          )}
                          {v.value > 0 && (
                            <div
                              className={`w-full origin-bottom animate-bar-grow rounded-t-md transition-opacity group-hover:opacity-80 group-focus:opacity-80 ${COLOR_CLASS[v.color].bar}`}
                              style={{ height: `${heightPct}%`, animationDelay: `${i * 25}ms` }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <span aria-hidden="true" className={`pb-0.5 text-[10px] ${isHighlight ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                    {cat}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

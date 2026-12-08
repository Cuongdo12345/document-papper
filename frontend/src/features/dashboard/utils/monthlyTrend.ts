import type { MonthCount } from "@/types/dashboard.types";

export interface MonthlyTrend {
  /** Số theo từng tháng từ tháng 1 đến tháng hiện tại (không có tháng tương lai). */
  points: number[];
  thisMonth: number;
  /** `null` khi đang là tháng 1 (dữ liệu backend chỉ tính trong năm nay → không có tháng trước để so). */
  lastMonth: number | null;
}

/**
 * [FE-58 GĐ3] Dựng xu hướng cho thẻ KPI từ `proposalsByMonth`/`reportsByMonth` backend đã trả
 * (`MonthCount._id` = tháng 1–12, thưa: tháng không có dữ liệu bị thiếu → coi là 0). Nhiều nguồn được cộng lại
 * (VD "Tổng tài liệu" = đề xuất + báo cáo). Trả `null` khi cả năm chưa có gì (thẻ không vẽ đường phẳng vô nghĩa).
 */
export function buildMonthlyTrend(sources: MonthCount[][], currentMonth: number): MonthlyTrend | null {
  const month = Math.min(12, Math.max(1, Math.trunc(currentMonth)));
  const points = Array.from({ length: month }, (_, i) =>
    sources.reduce((sum, source) => sum + (source.find((m) => m._id === i + 1)?.count ?? 0), 0),
  );
  if (points.every((v) => v === 0)) return null;
  return {
    points,
    thisMonth: points[month - 1],
    lastMonth: month > 1 ? points[month - 2] : null,
  };
}

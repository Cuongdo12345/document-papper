import { describe, expect, it } from "vitest";
import { buildMonthlyTrend } from "../monthlyTrend";

describe("buildMonthlyTrend", () => {
  it("điền 0 cho tháng thiếu và chỉ lấy đến tháng hiện tại", () => {
    const trend = buildMonthlyTrend([[{ _id: 1, count: 4 }, { _id: 3, count: 2 }]], 4);
    expect(trend?.points).toEqual([4, 0, 2, 0]);
    expect(trend?.thisMonth).toBe(0);
    expect(trend?.lastMonth).toBe(2);
  });

  it("cộng nhiều nguồn (đề xuất + báo cáo)", () => {
    const trend = buildMonthlyTrend([[{ _id: 2, count: 3 }], [{ _id: 2, count: 5 }, { _id: 3, count: 1 }]], 3);
    expect(trend?.points).toEqual([0, 8, 1]);
    expect(trend?.thisMonth).toBe(1);
    expect(trend?.lastMonth).toBe(8);
  });

  it("tháng 1 không có tháng trước để so", () => {
    const trend = buildMonthlyTrend([[{ _id: 1, count: 2 }]], 1);
    expect(trend).toEqual({ points: [2], thisMonth: 2, lastMonth: null });
  });

  it("cả năm chưa có dữ liệu → null", () => {
    expect(buildMonthlyTrend([[], []], 6)).toBeNull();
  });

  it("bỏ qua dữ liệu của tháng sau tháng hiện tại", () => {
    const trend = buildMonthlyTrend([[{ _id: 1, count: 1 }, { _id: 9, count: 7 }]], 2);
    expect(trend?.points).toEqual([1, 0]);
  });
});

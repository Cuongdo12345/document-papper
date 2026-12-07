import { describe, expect, it } from "vitest";
import { splitAmountPreview } from "@/features/supplierStatements/utils/statementAllocation";
import {
  departmentDisplayName,
  formatMoney,
  formatMonth,
  formatStatementDate,
  sectionTotal,
} from "@/features/supplierStatements/utils/statementLabels";

describe("splitAmountPreview — cùng quy tắc backend splitAmountEvenly (DEV-130 mục 3.2)", () => {
  it("chia đều, phần lẻ vào khoa đầu, tổng không đổi", () => {
    expect(splitAmountPreview(100, 3)).toEqual([34, 33, 33]);
    expect(splitAmountPreview(500_001, 2)).toEqual([250_001, 250_000]);
    const shares = splitAmountPreview(1_234_567, 4);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1_234_567);
  });

  it("1 khoa = cả thành tiền; 0 khoa = rỗng", () => {
    expect(splitAmountPreview(85_000, 1)).toEqual([85_000]);
    expect(splitAmountPreview(85_000, 0)).toEqual([]);
  });
});

describe("statementLabels", () => {
  it("formatMoney định dạng kiểu Việt, thiếu số → —", () => {
    expect(formatMoney(1_525_001)).toBe("1.525.001");
    expect(formatMoney(null)).toBe("—");
  });

  it("formatMonth thêm số 0 đầu", () => {
    expect(formatMonth(5, 2026)).toBe("05/2026");
    expect(formatMonth(null, 2026)).toBe("—");
  });

  it("formatStatementDate đọc thành phần UTC (ngày lưu UTC 00:00 không bị lùi 1 ngày)", () => {
    expect(formatStatementDate("2026-05-04T00:00:00.000Z")).toBe("04/05/2026");
    expect(formatStatementDate(null)).toBe("—");
    expect(formatStatementDate("không phải ngày")).toBe("—");
  });

  it("departmentDisplayName ưu tiên tên viết tắt → tên → mã", () => {
    expect(departmentDisplayName({ name: "Khoa Dược", shortName: "Khoa Dược (KD)", code: "KD" })).toBe("Khoa Dược (KD)");
    expect(departmentDisplayName({ name: "Khoa Dược", code: "KD" })).toBe("Khoa Dược");
    expect(departmentDisplayName({ code: "KD" })).toBe("KD");
    expect(departmentDisplayName(undefined)).toBe("Khoa không rõ");
  });

  it("sectionTotal lấy tổng tính của đúng phần, thiếu phần → null", () => {
    const sections = [{ key: "VPP" as const, sheetName: "x", lineCount: 1, totalComputed: 10, totalOriginal: 10 }];
    expect(sectionTotal(sections, "VPP")).toBe(10);
    expect(sectionTotal(sections, "LINH_KIEN")).toBeNull();
  });
});

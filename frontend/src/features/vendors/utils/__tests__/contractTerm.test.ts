import { describe, expect, it } from "vitest";
import { contractDaysLeft } from "@/features/vendors/utils/contractTerm";

// Ngày kết thúc lưu 00:00Z của ngày 13/12 (= 07:00 giờ VN).
const END = "2026-12-13T00:00:00.000Z";

describe("contractDaysLeft — số ngày lịch giờ VN (F6-06)", () => {
  it("cả ngày hết hạn (từ 00:00 đến 23:59 giờ VN) đều là 0 — 'Hết hạn hôm nay', không âm", () => {
    expect(contractDaysLeft(END, Date.parse("2026-12-12T17:00:00Z"))).toBe(0); // 00:00 VN ngày 13/12
    expect(contractDaysLeft(END, Date.parse("2026-12-13T03:00:00Z"))).toBe(0); // 10:00 VN (sau 07:00 — trước đây ra 0 nhưng báo quá hạn)
    expect(contractDaysLeft(END, Date.parse("2026-12-13T16:59:00Z"))).toBe(0); // 23:59 VN
  });

  it("sang ngày kế tiếp là -1 ngay từ 00:00 VN (không còn 'quá hạn 0 ngày')", () => {
    expect(contractDaysLeft(END, Date.parse("2026-12-13T17:00:00Z"))).toBe(-1); // 00:00 VN ngày 14/12
    expect(contractDaysLeft(END, Date.parse("2026-12-14T02:00:00Z"))).toBe(-1); // 09:00 VN
    expect(contractDaysLeft(END, Date.parse("2026-12-15T05:00:00Z"))).toBe(-2);
  });

  it("còn hiệu lực: đếm theo ngày lịch", () => {
    expect(contractDaysLeft(END, Date.parse("2026-12-12T03:00:00Z"))).toBe(1);
    expect(contractDaysLeft(END, Date.parse("2026-11-13T03:00:00Z"))).toBe(30);
  });
});

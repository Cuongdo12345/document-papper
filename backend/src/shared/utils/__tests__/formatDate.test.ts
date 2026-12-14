import { parseExcelDate, parseExcelDateStrict } from "../formatDate";

/**
 * DEV-150 (L3-02): ngày Excel là NGÀY LỊCH → luôn ra 00:00 UTC (= 07:00 giờ VN) của đúng ngày đó, bất kể dạng ô.
 * Trước đây số serial đổi bằng `new Date(1899, 11, 30)` (giờ địa phương, VN năm 1899 là +7:06:30) nên lệch 1 ngày.
 */
describe("parseExcelDateStrict — ngày lịch Excel", () => {
  const D = "2026-09-05T00:00:00.000Z";

  it("số serial 46270 = 05/09/2026 (trước đây ra 04/09 23:53 giờ VN)", () => {
    expect(parseExcelDateStrict(46270).toISOString()).toBe(D);
    expect(parseExcelDateStrict(46270.75).toISOString()).toBe(D); // phần thập phân (giờ) bị bỏ
  });

  it("ô kiểu Date (exceljs trả UTC nửa đêm) giữ đúng ngày", () => {
    expect(parseExcelDateStrict(new Date("2026-09-05T00:00:00.000Z")).toISOString()).toBe(D);
  });

  it("chuỗi dd/mm/yyyy có hoặc không có số 0 đứng đầu cho cùng một thời điểm", () => {
    expect(parseExcelDateStrict("05/09/2026").toISOString()).toBe(D);
    expect(parseExcelDateStrict("5/9/2026").toISOString()).toBe(D);
    expect(parseExcelDateStrict(" 5/9/2026 ").toISOString()).toBe(D);
  });

  it("chuỗi ISO ngày thuần lấy đúng ngày", () => {
    expect(parseExcelDateStrict("2026-09-05").toISOString()).toBe(D);
  });

  it("ngày không có thật hoặc sai định dạng → ném 400, không âm thầm đổi sang ngày khác", () => {
    expect(() => parseExcelDateStrict("31/02/2026", "Ngày (dòng 3)")).toThrow(/không có thật/);
    expect(() => parseExcelDateStrict("abc")).toThrow(/sai định dạng/);
    expect(() => parseExcelDateStrict("")).toThrow(/không được để trống/);
    expect(() => parseExcelDateStrict(Number.NaN)).toThrow(/không hợp lệ/);
    expect(() => parseExcelDateStrict(new Date("x"))).toThrow(/không hợp lệ/);
    expect(() => parseExcelDateStrict(true)).toThrow(/không hỗ trợ/);
  });
});

describe("parseExcelDate (lenient)", () => {
  it("cùng quy tắc ngày lịch, và hỏng thì trả về hôm nay thay vì ném lỗi", () => {
    expect(parseExcelDate(46270).toISOString()).toBe("2026-09-05T00:00:00.000Z");
    expect(parseExcelDate("5/9/2026").toISOString()).toBe("2026-09-05T00:00:00.000Z");
    expect(Math.abs(parseExcelDate("31/02/2026").getTime() - Date.now())).toBeLessThan(5000);
  });
});

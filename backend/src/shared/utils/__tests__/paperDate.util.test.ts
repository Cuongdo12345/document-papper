import { resolvePaperDate, toVnDateKey, vnDayRange } from "../paperDate.util";

// 2026-12-07 10:00 giờ VN = 03:00 UTC
const NOW = new Date("2026-12-07T03:00:00.000Z");

describe("resolvePaperDate (DEV-139)", () => {
  it("không truyền: lấy giờ hiện tại", () => {
    expect(resolvePaperDate(undefined, NOW)).toBe(NOW);
    expect(resolvePaperDate("", NOW)).toBe(NOW);
  });

  it("ngày hôm nay (VN): giữ giờ hiện tại", () => {
    expect(resolvePaperDate("2026-12-07", NOW)).toBe(NOW);
  });

  it("giờ VN đã sang ngày mới dù UTC còn ngày cũ: vẫn là hôm nay", () => {
    const lateNight = new Date("2026-12-07T18:30:00.000Z"); // 01:30 ngày 08/12 giờ VN
    expect(resolvePaperDate("2026-12-08", lateNight)).toBe(lateNight);
    expect(() => resolvePaperDate("2026-12-09", lateNight)).toThrow("tương lai");
  });

  it("ngày quá khứ: 12:00 giờ VN của ngày đó, không giới hạn lùi", () => {
    const d = resolvePaperDate("2026-09-29", NOW);
    expect(d.toISOString()).toBe("2026-09-29T05:00:00.000Z");
    expect(toVnDateKey(d)).toBe("2026-09-29");
    expect(toVnDateKey(resolvePaperDate("2010-01-01", NOW))).toBe("2010-01-01");
  });

  it("ngày tương lai: bị từ chối", () => {
    expect(() => resolvePaperDate("2026-12-08", NOW)).toThrow("tương lai");
  });

  it("sai định dạng hoặc ngày không có thật: bị từ chối", () => {
    expect(() => resolvePaperDate("29/09/2026", NOW)).toThrow("YYYY-MM-DD");
    expect(() => resolvePaperDate("2026-02-30", NOW)).toThrow("không có thật");
    expect(() => resolvePaperDate("2026-13-01", NOW)).toThrow("không có thật");
  });
});

describe("vnDayRange", () => {
  it("một ngày giờ VN = [17:00 UTC hôm trước, 17:00 UTC hôm nay)", () => {
    const { start, end } = vnDayRange("2026-09-29");
    expect(start.toISOString()).toBe("2026-09-28T17:00:00.000Z");
    expect(end.toISOString()).toBe("2026-09-29T17:00:00.000Z");
  });
});

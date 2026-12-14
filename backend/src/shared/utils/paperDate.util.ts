// shared/utils/paperDate.util.ts
//
// DEV-139 — "ngày giấy" khi tạo giấy đề xuất / biên bản bằng cách gõ trên bản giấy. Người dùng chọn NGÀY (YYYY-MM-DD,
// theo giờ Việt Nam) vì giấy thật ghi ngày; hệ thống đổi sang một thời điểm cụ thể.
//   - Ngày nhập = hôm nay (VN)   → giờ hiện tại (giữ thứ tự tạo trong ngày như cũ).
//   - Ngày quá khứ               → 12:00 giờ VN của ngày đó (đứng giữa ngày nên không bị lệch ngày khi đổi múi giờ).
//   - Ngày tương lai             → bị từ chối (user chốt 2026-12-07). Không giới hạn lùi.
// Hàm thuần (nhận `now`), có unit test.
import ApiError from "../errors/ApiError";

export const PAPER_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const VN_OFFSET_HOURS = 7;

/** "YYYY-MM-DD" của một thời điểm theo giờ Việt Nam. */
export const toVnDateKey = (date: Date): string =>
  new Date(date.getTime() + VN_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 10);

/** Khoảng [bắt đầu, hết) của một ngày theo giờ Việt Nam, dùng để dò giấy "cùng ngày". */
export const vnDayRange = (dateKey: string): { start: Date; end: Date } => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, d, -VN_OFFSET_HOURS, 0, 0));
  return { start, end: new Date(start.getTime() + 86_400_000) };
};

/**
 * DEV-153 (L6-09): 00:00 giờ VN của ngày hôm nay. Ngày kết thúc lưu 00:00Z (= 07:00 VN) nên "hết hạn ngày X" phải còn hiệu lực
 * suốt ngày X: coi là đã hết hạn khi `endDate < startOfVnToday(now)` thay vì `endDate < now` (hết hạn từ 07:00 sáng ngày X).
 */
export const startOfVnToday = (now: Date = new Date()): Date => vnDayRange(toVnDateKey(now)).start;

/**
 * Ngày giấy → thời điểm lưu vào `createdAt`. Không truyền → `now`.
 * Ném 400 khi sai định dạng, ngày không có thật (30/02) hoặc ngày tương lai.
 */
export const resolvePaperDate = (input: string | undefined | null, now: Date = new Date()): Date => {
  if (input == null || input === "") return now;
  if (!PAPER_DATE_PATTERN.test(input)) throw ApiError.badRequest("Ngày giấy phải có dạng YYYY-MM-DD");

  const [y, m, d] = input.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    throw ApiError.badRequest("Ngày giấy không có thật");
  }

  const today = toVnDateKey(now);
  if (input > today) throw ApiError.badRequest("Ngày giấy không được ở tương lai");
  if (input === today) return now;
  return new Date(Date.UTC(y, m - 1, d, 12 - VN_OFFSET_HOURS, 0, 0));
};

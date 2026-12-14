const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

/** Số ngày lịch (giờ Việt Nam) từ gốc epoch — dùng để so ngày với ngày, không phụ thuộc giờ trong ngày. */
const vnDayNumber = (time: number) => Math.floor((time + VN_OFFSET_MS) / DAY_MS);

/**
 * DEV-153/FE-79 (F6-06): số ngày còn lại tính theo NGÀY LỊCH giờ VN, không theo số mili-giây (trước đây `ceil((end - now) / ngày)`
 * ra 0 suốt 7 tiếng sau 00:00 của ngày kế tiếp nên giao diện hiện "Đã quá hạn 0 ngày"). Ngày kết thúc lưu 00:00Z (= 07:00 VN):
 * `0` = hết hạn hôm nay (vẫn còn hiệu lực), `-1` = đã quá hạn 1 ngày.
 */
export function contractDaysLeft(endDate: string, now: number = Date.now()): number {
  return vnDayNumber(new Date(endDate).getTime()) - vnDayNumber(now);
}

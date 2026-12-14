import rateLimit from "express-rate-limit";
import ApiError from "../shared/errors/ApiError";

/**
 * Rate limit theo IP cho /login, /refresh-token, /register, /forgot-password,
 * /reset-password, OTP và 2FA: 100 request / 15 phút / IP (cấu hình bên dưới;
 * AUTH_MODULE_ANALYSIS.md §10.4 ghi 20 — số thực tế là 100).
 * `/forgot-password` còn có giới hạn riêng THEO USER ở tầng service (3 yêu
 * cầu/15 phút/user, dựa trên DB) — DEV-148 (L1-04) sửa lại cho giới hạn này
 * thật sự chạy; 2 cơ chế bổ sung nhau (IP vs user).
 *
 * ⚠️ Đây là in-memory limiter (per-process). Nếu hệ thống chạy nhiều instance
 * (cluster/PM2/nhiều pod), cần thay `store` bằng 1 store dùng chung (Redis...)
 * để giới hạn có hiệu lực trên toàn cụm, không phải tính riêng từng instance.
 * Nếu project đã có middleware rate-limit dùng chung, NÊN DÙNG LẠI thay vì
 * file này để tránh 2 nguồn đếm request khác nhau.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, next) => {
    next(ApiError.tooManyRequests("Quá nhiều yêu cầu, vui lòng thử lại sau 15 phút"));
  },
});
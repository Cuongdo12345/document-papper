import axios from "axios";

/**
 * DEV-148 (L1-10): refresh bị server từ chối (4xx) hoặc không có refresh token → phiên không cứu được,
 * phải đăng xuất. Lỗi mạng/timeout/5xx là lỗi tạm → giữ phiên (không xoá refresh token).
 */
export function isRefreshRejected(error: unknown): boolean {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    return status !== undefined && status >= 400 && status < 500;
  }
  return true; // Error thường: thiếu refreshToken
}

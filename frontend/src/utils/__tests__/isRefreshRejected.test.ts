import { describe, expect, it } from "vitest";
import { AxiosError } from "axios";
import { isRefreshRejected } from "@/utils/isRefreshRejected";

/** DEV-148 (L1-10): chỉ đăng xuất khi server từ chối refresh token; lỗi mạng/timeout/5xx giữ phiên. */
function axiosError(status?: number): AxiosError {
  const error = new AxiosError("fail");
  if (status !== undefined) {
    error.response = { status, data: {}, statusText: "", headers: {}, config: {} as never };
  }
  return error;
}

describe("isRefreshRejected", () => {
  it("401/400/403 từ server → bị từ chối, phải đăng xuất", () => {
    expect(isRefreshRejected(axiosError(401))).toBe(true);
    expect(isRefreshRejected(axiosError(400))).toBe(true);
    expect(isRefreshRejected(axiosError(403))).toBe(true);
  });

  it("lỗi mạng/timeout (không có response) hoặc 5xx → lỗi tạm, giữ phiên", () => {
    expect(isRefreshRejected(axiosError())).toBe(false);
    expect(isRefreshRejected(axiosError(500))).toBe(false);
    expect(isRefreshRejected(axiosError(503))).toBe(false);
  });

  it("thiếu refreshToken (Error thường) → không cứu được, đăng xuất", () => {
    expect(isRefreshRejected(new Error("Không có refreshToken"))).toBe(true);
  });
});

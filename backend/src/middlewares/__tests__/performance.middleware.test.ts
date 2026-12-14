/**
 * DEV-154 (L7-06) — `resolveEndpoint`: khôi phục tiền tố `/api/...` cho request LỖI (Express đã đặt `req.baseUrl` về rỗng).
 */
import { resolveEndpoint } from "../performance.middleware";

describe("resolveEndpoint", () => {
  it("baseUrl còn nguyên: ghép baseUrl + route.path như cũ", () => {
    expect(resolveEndpoint({ baseUrl: "/api/workflows", originalUrl: "/api/workflows/abc?x=1", route: { path: "/:id" } })).toBe("/api/workflows/:id");
  });

  it("baseUrl rỗng (lỗi đi qua next(err)): suy lại tiền tố từ originalUrl", () => {
    expect(resolveEndpoint({ baseUrl: "", originalUrl: "/api/workflows/document/64b?x=1", route: { path: "/document/:documentId" } })).toBe(
      "/api/workflows/document/:documentId",
    );
    expect(resolveEndpoint({ baseUrl: "", originalUrl: "/api/documents/", route: { path: "/" } })).toBe("/api/documents/");
    expect(resolveEndpoint({ baseUrl: "", originalUrl: "/api/documents", route: { path: "/" } })).toBe("/api/documents/");
  });

  it("route gắn thẳng ở app (không router con): không thêm tiền tố", () => {
    expect(resolveEndpoint({ baseUrl: "", originalUrl: "/health", route: { path: "/health" } })).toBe("/health");
  });

  it("không khớp route (404) hoặc route.path không phải chuỗi: giữ originalUrl như cũ", () => {
    expect(resolveEndpoint({ baseUrl: "", originalUrl: "/api/nope?a=1" })).toBe("/api/nope?a=1");
    expect(resolveEndpoint({ baseUrl: "", originalUrl: "/api/x", route: { path: /x/ } })).toBe("/api/x");
  });
});

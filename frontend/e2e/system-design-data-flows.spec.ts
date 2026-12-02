import { test, expect } from "@playwright/test";

/**
 * DEV-124 / FE-47 — tab "Luồng dữ liệu" của trang System Design: đọc thật
 * `docs/DATA_FLOW_DIAGRAMS.md` qua backend Playwright, vẽ MỌI khối ```mermaid
 * bằng thư viện mermaid trong trình duyệt. Bắt cả lỗi cú pháp sơ đồ (component
 * hiện "Không vẽ được sơ đồ") lẫn lỗi runtime (console error).
 */
test.describe("System Design — tab Luồng dữ liệu (FE-47)", () => {
  test("vẽ được toàn bộ sơ đồ Mermaid, không lỗi; tab cấu trúc vẫn hoạt động", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/app/system-design");
    await expect(page.getByRole("tab", { name: "Sơ đồ cấu trúc" })).toHaveAttribute("data-state", "active");

    await page.getByRole("tab", { name: "Luồng dữ liệu" }).click();
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByRole("heading", { level: 1, name: "SƠ ĐỒ LUỒNG DỮ LIỆU HỆ THỐNG" })).toBeVisible();
    await expect(panel.getByText("docs/DATA_FLOW_DIAGRAMS.md").first()).toBeVisible();

    // Chờ hết trạng thái "Đang vẽ sơ đồ...", rồi đếm SVG thật.
    await expect(panel.getByText("Đang vẽ sơ đồ...")).toHaveCount(0, { timeout: 30_000 });
    await expect(panel.getByText(/Không vẽ được sơ đồ/)).toHaveCount(0);
    const diagramCount = await panel.locator("svg[id^='mermaid-']").count();
    expect(diagramCount).toBeGreaterThanOrEqual(14);

    // Quay lại tab cấu trúc: canvas xyflow vẫn dựng được.
    await page.getByRole("tab", { name: "Sơ đồ cấu trúc" }).click();
    await expect(page.locator(".react-flow")).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});

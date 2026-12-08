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

  test("sơ đồ tự thu cho vừa khung, kéo chuột để di chuyển, nút phóng/thu và vừa khung", async ({ page }, testInfo) => {
    await page.goto("/app/system-design");
    await page.getByRole("tab", { name: "Luồng dữ liệu" }).click();
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByText("Đang vẽ sơ đồ...")).toHaveCount(0, { timeout: 30_000 });

    // Sơ đồ sequence rộng đầu tiên: thu nhỏ vừa chiều ngang khung (không còn thanh cuộn ngang trong khung sơ đồ).
    const viewer = panel.getByRole("group", { name: /Khung xem sơ đồ/ }).first();
    await viewer.scrollIntoViewIfNeeded();
    const frame = viewer.locator("xpath=..");
    const content = viewer.locator("svg[id^='mermaid-']").first().locator("xpath=..");
    const readTransform = () => content.evaluate((el) => el.getAttribute("style") ?? "");
    const fitted = await readTransform();
    const fitScale = Number(/scale\(([\d.]+)\)/.exec(fitted)?.[1]);
    expect(fitScale).toBeGreaterThan(0);
    expect(fitScale).toBeLessThanOrEqual(1);
    const frameBox = (await frame.boundingBox())!;
    const svgBox = (await content.locator("svg").boundingBox())!;
    expect(svgBox.x + svgBox.width).toBeLessThanOrEqual(frameBox.x + frameBox.width + 1); // không tràn khung sang phải
    await frame.screenshot({ path: testInfo.outputPath("01-vua-khung.png") });

    // Sơ đồ tuần tự rộng (node-cron → xxxAlerts.service → …): cũng nằm gọn trong khung theo chiều ngang.
    const seqFrame = panel.getByRole("group", { name: /Khung xem sơ đồ/ }).filter({ hasText: "xxxAlerts.service" }).first().locator("xpath=..");
    await seqFrame.scrollIntoViewIfNeeded();
    const seqFrameBox = (await seqFrame.boundingBox())!;
    const seqSvgBox = (await seqFrame.locator("svg[id^='mermaid-']").boundingBox())!;
    expect(seqSvgBox.x + seqSvgBox.width).toBeLessThanOrEqual(seqFrameBox.x + seqFrameBox.width + 1);
    await seqFrame.screenshot({ path: testInfo.outputPath("02-tuan-tu.png") });
    await frame.scrollIntoViewIfNeeded();

    // Kéo chuột: transform đổi (tịnh tiến), cỡ giữ nguyên.
    await page.mouse.move(frameBox.x + 200, frameBox.y + 120);
    await page.mouse.down();
    await page.mouse.move(frameBox.x + 260, frameBox.y + 160, { steps: 4 });
    await page.mouse.up();
    const dragged = await readTransform();
    expect(dragged).not.toBe(fitted);
    expect(dragged).toContain(`scale(${fitScale})`);

    // Nút phóng to đổi tỉ lệ; "Vừa khung" đưa về như ban đầu.
    await frame.getByRole("button", { name: "Phóng to sơ đồ" }).click();
    expect(await readTransform()).not.toContain(`scale(${fitScale})`);
    await frame.getByRole("button", { name: "Vừa khung" }).click();
    expect(await readTransform()).toBe(fitted);
  });
});

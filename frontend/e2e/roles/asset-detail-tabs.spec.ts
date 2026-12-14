import { test, expect } from "@playwright/test";
import { readRolesData, roleAuthPath } from "./roles.shared.js";

/**
 * FE-68 — trang chi tiết tài sản: thẻ tóm tắt ở đầu + tab cho phần còn lại (trước đây 9 khối xếp dọc, phải cuộn dài).
 * Dùng role Phòng Vật tư-TTB (đủ quyền module y tế) và role IT (module CNTT).
 */
test.describe("chi tiết thiết bị y tế (PHONG_VAT_TU_TTB)", () => {
  test.use({ storageState: roleAuthPath("PHONG_VAT_TU_TTB") });

  test("thẻ tóm tắt + 4 tab; mỗi tab hiện đúng khối; không tràn ngang trên điện thoại", async ({ page }) => {
    const data = readRolesData();
    await page.goto(`/app/medical-assets/${data.medAssetId}`);

    const summary = page.getByRole("region", { name: "Tóm tắt tài sản" });
    await expect(summary).toBeVisible();
    await expect(summary.getByText("Khoa/Phòng quản lý")).toBeVisible();
    await expect(summary.getByRole("button", { name: "Cấp phát" })).toBeVisible();
    await expect(summary.getByRole("img", { name: /Mã QR tài sản/ })).toBeVisible();

    // Mặc định là tab Thông tin; các khối khác chưa dựng (không phải cuộn qua chúng).
    await expect(page.getByRole("tab", { name: "Thông tin" })).toHaveAttribute("data-state", "active");
    await expect(page.getByText("Mua sắm", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Lịch bảo trì" })).toHaveCount(0);

    await page.getByRole("tab", { name: "Hồ sơ y tế & kiểm định" }).click();
    await expect(page.getByRole("heading", { name: "Hồ sơ thiết bị y tế" })).toBeVisible();
    await page.getByRole("tab", { name: "Lịch sử cấp phát" }).click();
    await expect(page.getByRole("heading", { name: "Lịch sử cấp phát/luân chuyển" })).toBeVisible();
    await page.getByRole("tab", { name: "Bảo trì & hợp đồng" }).click();
    await expect(page.getByRole("heading", { name: "Lịch bảo trì" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Hợp đồng bảo trì" })).toBeVisible();

    // Điện thoại: thanh tab cuộn ngang trong khung, cả trang không tràn ngang.
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("chi tiết thiết bị CNTT (IT)", () => {
  test.use({ storageState: roleAuthPath("IT") });

  test("tab riêng cho hồ sơ CNTT & bản quyền", async ({ page }) => {
    const data = readRolesData();
    await page.goto(`/app/it-assets/${data.itAssetId}`);
    await expect(page.getByRole("region", { name: "Tóm tắt tài sản" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Hồ sơ y tế & kiểm định" })).toHaveCount(0);
    await page.getByRole("tab", { name: "Hồ sơ CNTT & bản quyền" }).click();
    await expect(page.getByRole("heading", { name: "Hồ sơ thiết bị CNTT" })).toBeVisible();
  });
});

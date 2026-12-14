import { test, expect } from "@playwright/test";
import { roleAuthPath } from "./roles.shared.js";

/**
 * FE-67 — ô "Phạm vi số liệu" ở tab Tổng quan theo quyền: IT (có quyền xem mọi khoa, không phải ADMIN) thấy ô chọn nhưng KHÔNG có
 * "Toàn hệ thống" và phải chọn 1 khoa (giữ DEV-043); USER không có ô chọn. Ranh giới bảo mật thật vẫn là backend.
 */
test.describe("Role IT — phạm vi số liệu", () => {
  test.use({ storageState: roleAuthPath("IT") });

  test("thấy ô chọn khoa, không có \"Toàn hệ thống\", chưa chọn thì có hướng dẫn", async ({ page }) => {
    await page.goto("/app");
    const scope = page.getByLabel("Phạm vi số liệu");
    await expect(scope).toBeVisible();
    await expect(scope.locator("option").first()).toHaveText("-- Chọn khoa/phòng --");
    await expect(scope.getByRole("option", { name: "Toàn hệ thống" })).toHaveCount(0);
    await expect(page.getByText("Chọn khoa/phòng để xem số liệu")).toBeVisible();
  });
});

test.describe("Role USER — phạm vi số liệu", () => {
  test.use({ storageState: roleAuthPath("USER") });

  test("không có ô chọn phạm vi", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByRole("navigation").getByRole("link", { name: "Thiết bị CNTT" })).toBeVisible();
    await expect(page.getByLabel("Phạm vi số liệu")).toHaveCount(0);
  });
});

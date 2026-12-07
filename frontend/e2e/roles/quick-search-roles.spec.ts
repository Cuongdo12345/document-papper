import { test, expect } from "@playwright/test";
import { roleAuthPath } from "./roles.shared.js";

/**
 * FE-58 — Ô tìm nhanh và menu "Thêm mới" chỉ liệt kê những gì role CÓ quyền (cùng `hasPermission()` với Sidebar).
 * Role USER không có quyền xem Người dùng và không có quyền tạo tài sản (xem bảng kỳ vọng ở `role-permissions.spec.ts`).
 * Đây là kiểm lớp UX; ranh giới bảo mật thật vẫn là backend + ProtectedRoute.
 */
test.describe("Role USER — ô tìm nhanh theo quyền", () => {
  test.use({ storageState: roleAuthPath("USER") });

  test("không gợi ý trang/thao tác ngoài quyền", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByRole("navigation").getByRole("link", { name: "Thiết bị CNTT" })).toBeVisible();

    await page.keyboard.press("Control+k");
    const box = page.getByRole("combobox", { name: "Tìm nhanh" });

    await box.fill("nguoi dung");
    await expect(page.getByRole("option", { name: /^Người dùng/ })).toHaveCount(0);

    await box.fill("thiet bi");
    await expect(page.getByRole("option", { name: /^Thiết bị CNTT/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /Thêm thiết bị CNTT/ })).toHaveCount(0);
    await expect(page.getByRole("option", { name: /Thêm thiết bị y tế/ })).toHaveCount(0);
  });

  test("menu Thêm mới không có lối tắt tạo thiết bị", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByRole("navigation").getByRole("link", { name: "Thiết bị CNTT" })).toBeVisible();
    const addButton = page.getByRole("button", { name: "Thêm mới" });
    if (await addButton.count()) {
      await addButton.click();
      await expect(page.getByRole("menuitem", { name: "Thêm thiết bị CNTT" })).toHaveCount(0);
      await expect(page.getByRole("menuitem", { name: "Thêm thiết bị y tế" })).toHaveCount(0);
    }
  });
});

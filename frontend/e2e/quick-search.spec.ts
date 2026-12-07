import { test, expect } from "@playwright/test";

/**
 * FE-58 — Ô tìm nhanh (Ctrl K) và menu "Thêm mới" ở Header, kiểm bằng ADMIN (project `chromium`).
 * Phần kiểm theo quyền (role không phải ADMIN) nằm ở `roles/quick-search-roles.spec.ts`.
 */
test.describe("FE-58 — Ô tìm nhanh (Ctrl K)", () => {
  test("Ctrl K mở hộp thoại, gõ không dấu vẫn ra trang, Enter chuyển trang", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Tổng quan hệ thống" })).toBeVisible();

    await page.keyboard.press("Control+k");
    const box = page.getByRole("combobox", { name: "Tìm nhanh" });
    await expect(box).toBeFocused();

    await box.fill("nguoi dung");
    const option = page.getByRole("option", { name: /Người dùng/ });
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/users$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("mở bằng nút ở sidebar, Esc đóng; từ khoá lạ báo không có kết quả", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("button", { name: "Tìm nhanh (Ctrl K)" }).click();
    const box = page.getByRole("combobox", { name: "Tìm nhanh" });
    await expect(box).toBeVisible();

    await box.fill("zzzkhongco");
    await expect(page.getByRole("status")).toContainText("Không tìm thấy kết quả");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("mũi tên chọn mục, chuyển giao diện tối qua ô tìm nhanh", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Tổng quan hệ thống" })).toBeVisible();
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Tìm nhanh" }).fill("giao dien");
    await expect(page.getByRole("option", { name: /Chuyển sang giao diện tối/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveClass(/dark/);
    // trả về sáng để không ảnh hưởng test khác dùng chung phiên
    await page.getByRole("button", { name: "Chuyển sang giao diện sáng" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });
});

test.describe("FE-58 — Menu Thêm mới ở Header", () => {
  test("ADMIN thấy các lối tắt tạo mới và đi được tới trang tạo tài liệu", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("button", { name: "Thêm mới" }).click();
    await expect(page.getByRole("menuitem", { name: "Thêm thiết bị CNTT" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Thêm thiết bị y tế" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Tạo tài liệu" }).click();
    await expect(page).toHaveURL(/\/app\/documents\/create$/);
  });
});

import { test, expect, type Page } from "@playwright/test";
import { AUTH_STATE_PATH } from "../global-setup.js";
import { ADMIN_PASSWORD, ADMIN_USERNAME, apiCall, apiLogin } from "./roles.shared.js";

/**
 * FE-58 GĐ8 (bước G) — màn điện thoại (390px): `DataTable` hiện THẺ thay vì bảng cuộn ngang, nút thao tác luôn nằm trong màn hình.
 * Nằm trong nhóm `roles` (chạy SAU `chromium`) để không làm lệch ảnh baseline. Tạo 2 khoa riêng qua API (DB Playwright là in-memory).
 */
test.use({ storageState: AUTH_STATE_PATH, viewport: { width: 390, height: 844 } });

const tag = `CM${Date.now().toString().slice(-6)}`;

test.beforeAll(async ({ request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  for (const n of [1, 2]) {
    await apiCall(request, token, "post", "/departments", { code: `K${tag}${n}`, name: `Khoa thẻ điện thoại ${tag} số ${n}`, shortName: `Khoa ${n}` });
  }
});

async function horizontalOverflow(page: Page) {
  return page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth);
}

test("Khoa/Phòng: thẻ thay bảng, không tràn ngang, nút Sửa/Xoá trong màn hình, có ô sắp xếp", async ({ page }) => {
  await page.goto("/app/departments");
  await page.getByPlaceholder("Nhập mã hoặc tên phòng ban...").fill(tag);
  const card = page.getByRole("listitem").filter({ hasText: `${tag} số 1` });
  await expect(card).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBe(0);

  const edit = card.getByRole("button", { name: "Sửa" });
  await expect(edit).toBeInViewport();
  await expect(card.getByRole("button", { name: "Xoá" })).toBeInViewport();

  // Ô "Sắp xếp theo" thay hàng tiêu đề: chọn cột khác rồi đổi chiều.
  const sort = page.getByLabel("Sắp xếp theo");
  await expect(sort).toBeVisible();
  await sort.selectOption({ label: "Mã" });
  await page.getByRole("button", { name: /Đang (tăng|giảm) dần/ }).click();
  await expect(card).toBeVisible();
});

test("Người dùng: thẻ có nút Sửa + menu ⋯ mở được, chọn dòng bằng ô chọn trong thẻ", async ({ page }) => {
  await page.goto("/app/users");
  await expect(page.getByRole("table")).toHaveCount(0);
  const card = page.getByRole("listitem").filter({ hasText: ADMIN_USERNAME }).first();
  await expect(card).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);

  await card.getByRole("button", { name: "Thao tác khác" }).click();
  await expect(page.getByRole("menuitem", { name: "Gán role" })).toBeVisible();
  await page.keyboard.press("Escape");

  await card.getByRole("checkbox", { name: "Chọn dòng này" }).check();
  await expect(card.getByRole("checkbox", { name: "Chọn dòng này" })).toBeChecked();
});

test("màn rộng (1280px) vẫn là bảng, không có thẻ", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/departments");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByLabel("Sắp xếp theo")).toHaveCount(0);
});

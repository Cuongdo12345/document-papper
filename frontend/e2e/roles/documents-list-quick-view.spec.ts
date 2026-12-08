import { test, expect } from "@playwright/test";
import { AUTH_STATE_PATH } from "../global-setup.js";
import { ADMIN_PASSWORD, ADMIN_USERNAME, apiCall, apiLogin } from "./roles.shared.js";

/**
 * FE-58 GĐ7 — danh sách Tài liệu kiểu "Bảng thoáng" + khung xem nhanh, trên app thật (ADMIN).
 * Nằm trong nhóm `roles` (chạy SAU `chromium`) để không làm lệch ảnh baseline. Tạo khoa riêng + tài liệu qua API; tài liệu xoá mềm ở
 * `afterAll` (khoa còn lại vì còn tài liệu tham chiếu — cùng cách `supplier-statement-reconciliation.spec.ts`, DB Playwright là in-memory).
 * Kiểm: ô tài liệu 2 dòng (tiêu đề + mã), không còn cột "Hoạt động", nhãn lọc trạng thái, bấm dòng / nút "Xem nhanh"
 * mở khung bên phải (màn rộng) hoặc ngăn kéo (màn hẹp), nút thao tác vẫn bấm được khi dùng bàn phím.
 */
test.use({ storageState: AUTH_STATE_PATH });

const tag = `QV${Date.now().toString().slice(-6)}`;
const suffix = tag.slice(2);
const titles = [1, 2].map((n) => `Đề xuất ${tag}-${n}`);
const ids: string[] = [];
let token = "";

test.beforeAll(async ({ request }) => {
  token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KQV${suffix}`, name: `Khoa xem nhanh ${suffix}`, shortName: `Khoa QV-${suffix}` }))!;
  for (const title of titles) {
    ids.push(
      (await apiCall(request, token, "post", "/documents/proposal", {
        category: "PROPOSAL",
        subType: "PROPOSE_INK",
        title,
        department: departmentId,
        meta: { items: [{ deviceName: "Máy in", quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
      }))!,
    );
  }
});

test.afterAll(async ({ request }) => {
  for (const id of ids) await apiCall(request, token, "delete", `/documents/${id}`).catch(() => undefined);
});

test("bảng thoáng: ô 2 dòng, bỏ cột Hoạt động, lọc nhanh theo trạng thái", async ({ page }, testInfo) => {
  await page.goto("/app/documents");
  await page.getByPlaceholder("Nhập mã hoặc tiêu đề...").fill(tag);
  const row = page.getByRole("row").filter({ hasText: titles[0] });
  await expect(row).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Tài liệu" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Hoạt động" })).toHaveCount(0);
  await expect(row.getByText(/^PR-/)).toBeVisible(); // mã nằm dưới tiêu đề trong cùng ô

  // Nhãn lọc: "Hoàn tất" không có tài liệu nào → trống; "Tất cả" trả về.
  const group = page.getByRole("group", { name: "Lọc theo trạng thái duyệt" });
  await group.getByRole("button", { name: "Hoàn tất" }).click();
  await expect(group.getByRole("button", { name: "Hoàn tất" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Chưa có tài liệu nào")).toBeVisible();
  await group.getByRole("button", { name: "Tất cả" }).click();
  await expect(row).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("01-bang-thoang.png") });
});

test("xem nhanh: bấm dòng mở khung phải, nút bàn phím, đóng", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app/documents");
  await page.getByPlaceholder("Nhập mã hoặc tiêu đề...").fill(tag);
  const row = page.getByRole("row").filter({ hasText: titles[0] });
  await expect(row).toBeVisible();

  await row.getByRole("cell").nth(2).click(); // bấm ô Khoa/Phòng (không phải link/nút)
  const aside = page.getByRole("complementary", { name: "Xem nhanh tài liệu" });
  await expect(aside).toContainText(titles[0]);
  await expect(aside.getByRole("button", { name: "Mở chi tiết" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("02-xem-nhanh.png") });

  await aside.getByRole("button", { name: "Đóng xem nhanh" }).click();
  await expect(aside).toHaveCount(0);

  // Bàn phím: nút "Xem nhanh" trong cột thao tác focus được và mở khung dù đang mờ (chưa rê chuột).
  const second = page.getByRole("row").filter({ hasText: titles[1] });
  await second.getByRole("button", { name: "Xem nhanh" }).focus();
  await page.keyboard.press("Enter");
  await expect(aside).toContainText(titles[1]);

  // Nút "Mở chi tiết" đi tới trang chi tiết đúng tài liệu.
  await aside.getByRole("button", { name: "Mở chi tiết" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/documents/${ids[1]}$`));
});

test("xem nhanh trên màn hẹp mở dạng ngăn kéo", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await page.goto("/app/documents");
  await page.getByPlaceholder("Nhập mã hoặc tiêu đề...").fill(tag);
  const row = page.getByRole("row").filter({ hasText: titles[0] });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Xem nhanh" }).click();
  const drawer = page.getByRole("dialog", { name: "Xem nhanh tài liệu" });
  await expect(drawer).toContainText(titles[0]);
  await page.waitForTimeout(500); // chờ ngăn kéo trượt xong rồi mới chụp
  await page.screenshot({ path: testInfo.outputPath("03-ngan-keo.png") });
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
});

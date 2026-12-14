import { test, expect } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USERNAME, apiCall, apiLogin, readRolesData, roleAuthPath } from "./roles.shared.js";

/**
 * FE-69 — trang chi tiết hợp đồng bảo trì: thẻ tóm tắt (trạng thái + thanh thời hạn + NCC) và danh sách tài sản dạng hàng bấm được.
 * Dữ liệu tạo bằng API (ADMIN), xem bằng PHONG_VAT_TU_TTB. Backend e2e dùng DB tạm nên không cần dọn hợp đồng/NCC.
 */
const suffix = Date.now().toString().slice(-6);
const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

let activeId = "";
let expiredId = "";

test.beforeAll(async ({ request }) => {
  const data = readRolesData();
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const vendorId = (await apiCall(request, token, "post", "/vendors", {
    name: `NCC hợp đồng PW ${suffix}`,
    contactPerson: "Chị Hoa",
    phone: "0901234567",
  }))!;
  activeId = (await apiCall(request, token, "post", "/contracts", {
    vendor: vendorId,
    assets: [data.medAssetId],
    contractNumber: `HD-PW-${suffix}`,
    title: `Hợp đồng còn hạn PW ${suffix}`,
    description: "Bảo trì định kỳ mỗi quý.",
    startDate: iso(-60),
    endDate: iso(200),
  }))!;
  expiredId = (await apiCall(request, token, "post", "/contracts", {
    vendor: vendorId,
    assets: [data.medAssetId],
    title: `Hợp đồng hết hạn PW ${suffix}`,
    startDate: iso(-400),
    endDate: iso(-10),
  }))!;
});

test.describe("chi tiết hợp đồng (PHONG_VAT_TU_TTB)", () => {
  test.use({ storageState: roleAuthPath("PHONG_VAT_TU_TTB") });

  test("hợp đồng còn hạn: thẻ tóm tắt, thanh thời hạn, tài sản bấm được, không tràn ngang trên điện thoại", async ({ page }) => {
    const data = readRolesData();
    await page.goto(`/app/contracts/${activeId}`);

    const summary = page.getByRole("region", { name: "Tóm tắt hợp đồng" });
    await expect(summary).toBeVisible();
    await expect(summary.getByText("Còn hiệu lực")).toBeVisible();
    await expect(summary.getByText(/Còn \d+ ngày/)).toBeVisible();
    await expect(summary.getByText(`Số HĐ: HD-PW-${suffix}`)).toBeVisible();
    await expect(summary.getByText(`NCC hợp đồng PW ${suffix}`)).toBeVisible();
    await expect(summary.getByRole("link", { name: /0901234567/ })).toHaveAttribute("href", "tel:0901234567");
    const bar = summary.getByRole("progressbar", { name: "Tiến độ thời hạn hợp đồng" });
    const now = Number(await bar.getAttribute("aria-valuenow"));
    expect(now).toBeGreaterThan(0);
    expect(now).toBeLessThan(100);

    await expect(page.getByText("Bảo trì định kỳ mỗi quý.")).toBeVisible();

    const assets = page.getByRole("region", { name: "Tài sản áp dụng" });
    const row = assets.getByRole("link", { name: new RegExp(data.medAssetName) });
    await expect(row).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    await row.click();
    await expect(page).toHaveURL(new RegExp(`/app/medical-assets/${data.medAssetId}$`));
  });

  test("hợp đồng hết hạn: nhãn đỏ, thanh đầy, báo số ngày quá hạn", async ({ page }) => {
    await page.goto(`/app/contracts/${expiredId}`);
    const summary = page.getByRole("region", { name: "Tóm tắt hợp đồng" });
    await expect(summary.getByText("Đã hết hạn")).toBeVisible();
    await expect(summary.getByText(/Đã quá hạn \d+ ngày/)).toBeVisible();
    await expect(summary.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
});

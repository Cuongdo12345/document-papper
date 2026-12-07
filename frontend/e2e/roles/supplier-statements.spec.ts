import { createRequire } from "node:module";
import { test, expect, type APIRequestContext } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USERNAME, API, apiCall, apiLogin, roleAuthPath } from "./roles.shared.js";

/**
 * FE-52 (DEV-130 đợt 5) — bảng kê công nợ trên giao diện thật, bằng tài khoản PHONG_VAT_TU_TTB (người dùng chính):
 * nhập file → xem trước → lưu nháp → chọn khoa cho dòng lạ + "Nhớ cho lần sau" → xác nhận → thấy trong danh sách.
 * Kèm kiểm giao diện theo quyền: USER không thấy menu và bị chặn URL; IT thấy menu; VTTB không có nút "Huỷ xác nhận".
 * Đặt trong nhóm `roles` (chạy sau nhóm chromium) để dữ liệu tạo ra không làm lệch ảnh baseline Dashboard/Người dùng.
 * File Excel dựng bằng `exceljs` của backend (frontend không có thư viện này).
 */
const require = createRequire(import.meta.url);
const ExcelJS = require("../../../backend/node_modules/exceljs");

const suffix = Date.now().toString().slice(-6);
const deptName = `Khoa Dược PW ${suffix}`;
const vendorName = `NCC bảng kê PW ${suffix}`;
const knownAlias = `Dược PW ${suffix}`;
const unknownAlias = `Lạ PW ${suffix}`;

type Row = [Date, string, string, string, number, number];

async function buildStatementFile(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheets: { name: string; rows: Row[]; pdf: number }[] = [
    {
      name: "Bảng kê VPP và sửa chữa",
      rows: [
        [new Date(Date.UTC(2026, 4, 4)), knownAlias, "Mực sạc 12A", "hộp", 2, 120_000], // hàng 9
        [new Date(Date.UTC(2026, 4, 5)), unknownAlias, "Nẹp 2F", "cây", 1, 85_000], // hàng 10 — tên lạ
      ],
      pdf: 325_000,
    },
    {
      name: "Bảng kê linh kiện",
      rows: [[new Date(Date.UTC(2026, 4, 8)), knownAlias, "RAM 8GB", "cái", 1, 600_000]],
      pdf: 600_000,
    },
  ];
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.getCell("A1").value = vendorName;
    ws.getCell("A4").value = "BẢNG KÊ CÔNG NỢ - THÁNG 05/2026";
    ["Ngày CT", "Tên phòng", "Diễn giải", "Đvt", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"].forEach(
      (h, i) => (ws.getRow(8).getCell(i + 1).value = h),
    );
    let r = 9;
    for (const [date, dept, desc, unit, qty, price] of s.rows) {
      const row = ws.getRow(r);
      [date, dept, desc, unit, qty, price, qty * price].forEach((v, i) => (row.getCell(i + 1).value = v));
      r++;
    }
    ws.getCell(`A${r}`).value = "Tổng cộng";
    ws.getCell(`G${r}`).value = { formula: `SUM(G9:G${r - 1})`, result: s.pdf };
    ws.getCell(`A${r + 2}`).value = "Tổng cộng ghi trên PDF";
    ws.getCell(`G${r + 2}`).value = s.pdf;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function apiGet(request: APIRequestContext, token: string, url: string) {
  const res = await request.get(`${API}${url}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(res.ok(), `GET ${url} -> ${res.status()}`).toBeTruthy();
  return (await res.json()).data;
}

let adminToken = "";
let departmentId = "";

test.beforeAll(async ({ request }) => {
  adminToken = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  // Phòng quản lý bảng kê (mã chuẩn hoá PKHTH-VTTBYT) — có thể đã có từ lần chạy trước (backend dùng lại) → bỏ qua lỗi trùng mã.
  await apiCall(request, adminToken, "post", "/departments", { code: "PKHTH - VTTBYT", name: "Phòng KHTH-VTTBYT" }).catch(() => undefined);
  departmentId = (await apiCall(request, adminToken, "post", "/departments", {
    code: `KDPW${suffix}`,
    name: deptName,
    aliases: [knownAlias],
  }))!;
  await apiCall(request, adminToken, "post", "/vendors", { name: vendorName });
});

test.describe("Bảng kê công nợ — PHONG_VAT_TU_TTB nhập và xác nhận (FE-52)", () => {
  test.use({ storageState: roleAuthPath("PHONG_VAT_TU_TTB") });

  test("nhập → xem trước → lưu nháp → gán khoa + nhớ tên → xác nhận", async ({ page, request }, testInfo) => {
    // Menu + danh sách
    await page.goto("/app");
    await page.getByRole("navigation").getByRole("link", { name: "Bảng kê công nợ" }).click();
    await expect(page.locator("h1").first()).toHaveText("Bảng kê công nợ");
    await page.getByRole("button", { name: "Nhập bảng kê" }).click();
    await expect(page).toHaveURL(/\/app\/supplier-statements\/import$/);

    // Xem trước
    await page.getByLabel("Nhà cung cấp").selectOption({ label: vendorName });
    await page.locator('input[type="file"]').setInputFiles({
      name: "Bang ke cong no Thang 05-2026.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await buildStatementFile(),
    });
    const preview = page.getByTestId("statement-preview");
    await expect(preview.getByRole("heading", { name: "Bảng kê tháng 05/2026" })).toBeVisible();
    await expect(preview).toContainText("1 dòng chưa gán khoa");
    await expect(page.getByTestId("statement-section-totals")).toContainText("Khớp tổng ghi trên PDF");
    await expect(preview.getByText("Chưa gán khoa").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Lưu và xác nhận" })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath("01-xem-truoc.png"), fullPage: true });

    // Lưu nháp → trang chi tiết
    await page.getByRole("button", { name: "Lưu nháp" }).click();
    await expect(page).toHaveURL(/\/app\/supplier-statements\/[0-9a-f]{24}$/);
    await expect(page.getByTestId("unassigned-banner")).toBeVisible();
    await expect(page.getByRole("button", { name: "Xác nhận", exact: true })).toBeDisabled();

    // Chọn khoa cho dòng lạ + nhớ tên
    await page.getByRole("button", { name: "Sửa dòng 10" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Tìm khoa").fill(`KDPW${suffix}`);
    await dialog.getByRole("checkbox", { name: new RegExp(deptName) }).check();
    await dialog.getByRole("checkbox", { name: /Nhớ cho lần sau/ }).check();
    await dialog.getByRole("button", { name: "Lưu dòng" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("unassigned-banner")).toHaveCount(0);
    await expect(page.getByTestId("department-totals")).toContainText("925.000"); // 240.000 + 85.000 + 600.000: cả 3 dòng về 1 khoa
    await page.screenshot({ path: testInfo.outputPath("02-chi-tiet-nhap.png"), fullPage: true });

    const dept = await apiGet(request, adminToken, `/departments/${departmentId}`);
    expect(dept.aliases).toEqual([knownAlias, unknownAlias]);

    // Xác nhận; VTTB không có nút huỷ xác nhận (chỉ ADMIN)
    await page.getByRole("button", { name: "Xác nhận", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Xác nhận", exact: true }).click();
    await expect(page.getByText("Đã xác nhận", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Huỷ xác nhận" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sửa dòng 10" })).toHaveCount(0);

    // Danh sách năm 2026 có bảng kê vừa xác nhận
    await page.goto("/app/supplier-statements");
    const row = page.getByRole("row").filter({ hasText: vendorName });
    await expect(row).toContainText("05/2026");
    await expect(row).toContainText("Đã xác nhận");
    await expect(row).toContainText("925.000");
    await page.screenshot({ path: testInfo.outputPath("03-danh-sach.png"), fullPage: true });
  });
});

test.describe("Bảng kê công nợ — quyền giao diện", () => {
  test.describe("USER", () => {
    test.use({ storageState: roleAuthPath("USER") });
    test("không thấy menu, vào URL trực tiếp → /403", async ({ page }) => {
      await page.goto("/app");
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.getByRole("navigation").getByRole("link", { name: "Bảng kê công nợ" })).toHaveCount(0);
      await page.goto("/app/supplier-statements");
      await expect(page).toHaveURL(/\/403$/);
    });
  });

  test.describe("IT", () => {
    test.use({ storageState: roleAuthPath("IT") });
    test("thấy menu và nút Nhập bảng kê", async ({ page }) => {
      await page.goto("/app/supplier-statements");
      await expect(page.locator("h1").first()).toHaveText("Bảng kê công nợ");
      await expect(page.getByRole("navigation").getByRole("link", { name: "Bảng kê công nợ" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Nhập bảng kê" })).toBeVisible();
    });
  });
});

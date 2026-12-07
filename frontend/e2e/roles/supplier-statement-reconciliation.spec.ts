import { createRequire } from "node:module";
import { test, expect, type APIRequestContext } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USERNAME, API, apiCall, apiLogin, roleAuthPath } from "./roles.shared.js";

/**
 * FE-53 (DEV-133 đợt 6) — tab "Đối chiếu giấy tờ" trên giao diện thật, tài khoản PHONG_VAT_TU_TTB.
 * Dữ liệu (qua API ADMIN): khoa mới, nhà cung cấp mới, bảng kê THÁNG HIỆN TẠI (dòng ngày hôm nay, đã xác nhận) gồm
 * "Mực sạc" 240.000, "Nẹp 2F" 85.000, "RAM 8GB" 600.000; giấy hôm nay: thay mực 240.000, dự trù 90.000 (tạo qua web API
 * nên mang ngày hôm nay → bảng kê phải cùng tháng). Kiểm: máy gợi ý (mực Khớp, nẹp lệch tiền, RAM chưa có giấy),
 * ghép tay ("Không có giấy" rồi ghép lại), xuất Excel, chốt (khoá sửa, VTTB không có "Huỷ chốt").
 * Chỉ khẳng định trên khoa của test (DB Playwright dùng chung, các spec khác có thể tạo giấy khoa khác cùng tháng).
 */
const require = createRequire(import.meta.url);
const ExcelJS = require("../../../backend/node_modules/exceljs");

const suffix = Date.now().toString().slice(-6);
const deptName = `Khoa ĐC PW ${suffix}`;
const alias = `ĐC PW ${suffix}`;
const vendorName = `NCC đối chiếu PW ${suffix}`;

// Hôm nay theo giờ Việt Nam (backend tính ngày giấy theo giờ VN; ngày dòng bảng kê lưu 00:00 UTC).
const vnNow = new Date(Date.now() + 7 * 3_600_000);
const year = vnNow.getUTCFullYear();
const month = vnNow.getUTCMonth() + 1;
const today = new Date(Date.UTC(year, month - 1, vnNow.getUTCDate()));
const monthLabel = `${String(month).padStart(2, "0")}/${year}`;

type Row = [Date, string, string, string, number, number];

async function buildStatementFile(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheets: { name: string; rows: Row[]; pdf: number }[] = [
    {
      name: "Bảng kê VPP và sửa chữa",
      rows: [
        [today, alias, "Mực sạc", "hộp", 2, 120_000], // VPP-9
        [today, alias, "Nẹp 2F", "cây", 1, 85_000], // VPP-10
      ],
      pdf: 325_000,
    },
    { name: "Bảng kê linh kiện", rows: [[today, alias, "RAM 8GB", "cái", 1, 600_000]], pdf: 600_000 },
  ];
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.getCell("A1").value = vendorName;
    ws.getCell("A4").value = `BẢNG KÊ CÔNG NỢ - THÁNG ${monthLabel}`;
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

async function apiPost(request: APIRequestContext, token: string, url: string, options: Parameters<APIRequestContext["post"]>[1]) {
  const res = await request.post(`${API}${url}`, { ...options, headers: { Authorization: `Bearer ${token}` } });
  expect(res.ok(), `POST ${url} -> ${res.status()} ${await res.text()}`).toBeTruthy();
  return (await res.json()).data;
}

let statementId = "";
let inkCode = "";
let procurementCode = "";

test.beforeAll(async ({ request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  await apiCall(request, token, "post", "/departments", { code: "PKHTH - VTTBYT", name: "Phòng KHTH-VTTBYT" }).catch(() => undefined);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KDCPW${suffix}`, name: deptName, aliases: [alias] }))!;
  const vendorId = (await apiCall(request, token, "post", "/vendors", { name: vendorName }))!;

  const imported = await apiPost(request, token, "/supplier-statements/import", {
    multipart: {
      file: { name: `Bang ke ${monthLabel.replace("/", "-")}.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: await buildStatementFile() },
      vendorId,
    },
  });
  statementId = imported.id;
  expect(imported.unassignedCount).toBe(0);
  await apiPost(request, token, `/supplier-statements/${statementId}/confirm`, {});

  const ink = await apiPost(request, token, "/documents/proposal", {
    data: {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: "Giấy đề xuất thay mực",
      department: departmentId,
      meta: { items: [{ deviceName: "Máy in", quantity: 2, unitPrice: 120_000, totalPrice: 240_000, note: "Sạc mực" }], totalAmount: 240_000 },
    },
  });
  inkCode = ink.documentCode;
  const procurement = await apiPost(request, token, "/documents/proposal", {
    data: {
      category: "PROPOSAL",
      subType: "PROPOSE_PROCUREMENT",
      title: "Giấy đề xuất dự trù",
      department: departmentId,
      meta: { items: [{ deviceName: "Nẹp 2F", quantity: 1, unitPrice: 90_000, totalPrice: 90_000 }], totalAmount: 90_000 },
    },
  });
  procurementCode = procurement.documentCode;
  expect(inkCode && procurementCode).toBeTruthy();
});

test.describe("Đối chiếu bảng kê ↔ giấy tờ — PHONG_VAT_TU_TTB (FE-53)", () => {
  test.use({ storageState: roleAuthPath("PHONG_VAT_TU_TTB") });

  test("gợi ý → ghép tay → xuất Excel → chốt", async ({ page }, testInfo) => {
    await page.goto(`/app/supplier-statements/${statementId}`);
    await page.getByRole("tab", { name: "Đối chiếu giấy tờ" }).click();
    const tab = page.getByTestId("reconciliation-tab");
    await expect(tab.getByText("Chưa chốt đối chiếu")).toBeVisible();

    // Tổng theo khoa của khoa test: bảng kê 925.000, giấy 330.000, chênh 595.000.
    const deptRow = page.getByTestId("reconcile-departments").getByRole("row").filter({ hasText: deptName });
    await expect(deptRow).toContainText("925.000");
    await expect(deptRow).toContainText("330.000");
    await expect(deptRow).toContainText("595.000");

    // Chỉ xem khoa test, tất cả trạng thái.
    await deptRow.getByRole("button", { name: deptName }).click();
    await page.getByLabel("Trạng thái").selectOption("ALL");
    const groups = page.getByTestId("reconcile-group");
    await expect(groups).toHaveCount(3);
    const inkGroup = groups.filter({ hasText: "VPP-9" });
    await expect(inkGroup).toContainText("Khớp");
    await expect(inkGroup).toContainText(inkCode);
    await expect(inkGroup).toContainText("Máy gợi ý");
    await expect(groups.filter({ hasText: "VPP-10" })).toContainText("Khớp lệch tiền");
    await expect(groups.filter({ hasText: "LINH_KIEN-9" })).toContainText("Dòng không có giấy");
    await page.screenshot({ path: testInfo.outputPath("01-doi-chieu-goi-y.png"), fullPage: true });

    // Ghép tay: nẹp → "Không có giấy" (giấy dự trù thành "Giấy không có dòng") → ghép lại với giấy dự trù.
    await page.getByRole("button", { name: "Ghép giấy dòng VPP-10" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("reconcile-candidates")).toContainText(procurementCode);
    await dialog.getByRole("button", { name: "Không có giấy" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(groups.filter({ hasText: procurementCode })).toContainText("Giấy không có dòng");
    await expect(groups.filter({ hasText: "VPP-10" })).toContainText("Dòng không có giấy");

    await page.getByRole("button", { name: "Ghép giấy dòng VPP-10" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox", { name: procurementCode }).check();
    await dialog.getByRole("button", { name: "Lưu ghép" }).click();
    await expect(dialog).toHaveCount(0);
    const nep = groups.filter({ hasText: "VPP-10" });
    await expect(nep).toContainText("Khớp lệch tiền");
    await expect(nep).toContainText("Ghép tay");
    await expect(nep).toContainText("-5.000");

    // Xuất Excel
    const downloadPromise = page.waitForEvent("download");
    await tab.getByRole("button", { name: "Xuất Excel" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`Doi chieu bang ke ${monthLabel.replace("/", "-")}.xlsx`);

    // Chốt → khoá sửa; VTTB không có "Huỷ chốt" (chỉ ADMIN).
    await tab.getByRole("button", { name: "Chốt đối chiếu" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Chốt đối chiếu" }).click();
    await expect(tab.getByText("Đã chốt đối chiếu").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Ghép giấy dòng/ })).toHaveCount(0);
    await expect(tab.getByRole("button", { name: "Chốt đối chiếu" })).toHaveCount(0);
    await expect(tab.getByRole("button", { name: "Huỷ chốt" })).toHaveCount(0);
    await expect(inkGroup).toContainText("Máy ghép (đã chốt)");
    await page.screenshot({ path: testInfo.outputPath("02-doi-chieu-da-chot.png"), fullPage: true });
  });
});

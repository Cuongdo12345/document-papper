import { test, expect, type Page } from "@playwright/test";

/**
 * FE-58 GĐ3 — Tổng quan: đường xu hướng trên thẻ KPI + thẻ "Việc cần làm hôm nay".
 * DB Playwright trống nên mock các response (`page.route`) để có số liệu; kiểm giao diện/logic hiển thị,
 * KHÔNG kiểm backend. Phần quyền (user thiếu WORKFLOW_VIEW / loại tài sản) ở `roles/dashboard-todo-roles.spec.ts`.
 */
const API = "**/api";
const month = new Date().getMonth() + 1;

function monthCounts(values: number[]) {
  return values.map((count, i) => ({ _id: i + 1, count })).filter((m) => m._id <= month && m.count > 0);
}

async function mockOverview(page: Page, opts: { pending: number; warranty: number; maintenance: number; calibration: number; overdue: number }) {
  const list = (total: number) => ({ success: true, data: [], pagination: { page: 1, limit: 10, total, totalPages: 1 } });
  await page.route(`${API}/dashboard/admin-summary`, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          totalDocuments: 128,
          totalProposals: 70,
          totalReports: 58,
          totalDepartments: 12,
          totalUsers: 45,
          proposalsByMonth: monthCounts([4, 6, 5, 9, 7, 12, 10, 8, 11, 13, 9, 14]),
          reportsByMonth: monthCounts([2, 3, 5, 4, 6, 5, 7, 6, 8, 9, 7, 10]),
          documentsByDepartment: [],
          recentDocuments: [],
        },
      },
    }),
  );
  await page.route(`${API}/workflows/pending*`, (route) => route.fulfill({ json: list(opts.pending) }));
  await page.route(`${API}/dashboard/assets/warranty-expiring*`, (route) => route.fulfill({ json: list(opts.warranty) }));
  await page.route(`${API}/dashboard/assets/maintenance-overdue*`, (route) => route.fulfill({ json: list(opts.maintenance) }));
  await page.route(`${API}/dashboard/medical-devices/calibration-due*`, (route) => route.fulfill({ json: list(opts.calibration) }));
  await page.route(`${API}/dashboard/workflow/overdue-approvals*`, (route) => route.fulfill({ json: list(opts.overdue) }));
}

test.describe("FE-58 GĐ3 — Tổng quan", () => {
  test("thẻ Việc cần làm chỉ liệt kê mục có việc, bấm vào tới đúng trang", async ({ page }) => {
    await mockOverview(page, { pending: 3, warranty: 5, maintenance: 0, calibration: 0, overdue: 2 });
    await page.goto("/app");

    const card = page.getByRole("region", { name: "Việc cần làm hôm nay" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: /Tài liệu chờ bạn duyệt/ })).toContainText("3");
    await expect(card.getByRole("link", { name: /Tài sản sắp hết bảo hành/ })).toContainText("5");
    await expect(card.getByRole("link", { name: /Đề xuất trễ hạn duyệt/ })).toContainText("2");
    await expect(card.getByRole("link", { name: /Tài sản bảo trì quá hạn/ })).toHaveCount(0);

    await card.getByRole("link", { name: /Tài liệu chờ bạn duyệt/ }).click();
    await expect(page).toHaveURL(/\/app\/workflows\/pending$/);
  });

  test("không có việc nào → báo gọn, không để thẻ trống", async ({ page }) => {
    await mockOverview(page, { pending: 0, warranty: 0, maintenance: 0, calibration: 0, overdue: 0 });
    await page.goto("/app");
    await expect(page.getByRole("region", { name: "Việc cần làm hôm nay" })).toContainText("Hiện không có việc nào tồn đọng");
  });

  test("thẻ KPI có đường xu hướng và chữ so với tháng trước", async ({ page }) => {
    await mockOverview(page, { pending: 1, warranty: 0, maintenance: 0, calibration: 0, overdue: 0 });
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Tổng quan hệ thống" })).toBeVisible();
    await page.waitForLoadState("networkidle");

    const totalCard = page.getByRole("link", { name: /Tổng tài liệu/ });
    await expect(totalCard).toContainText("Tháng này");
    if (month > 1) await expect(totalCard).toContainText("tháng trước");
    if (month > 1) await expect(totalCard.locator("svg polyline")).toHaveCount(1);
    // Chỉ 3 thẻ có số liệu theo tháng (Tổng/Đề xuất/Báo cáo); Khoa/Phòng và Người dùng không vẽ xu hướng.
    await expect(page.getByText("Tháng này")).toHaveCount(3);

    await page.screenshot({ path: "test-results/fe58-dashboard-overview.png", fullPage: true });
  });

  test("thiếu quyền WORKFLOW_VIEW → không có mục chờ duyệt và không gọi hộp thư chờ duyệt", async ({ page }) => {
    await mockOverview(page, { pending: 9, warranty: 4, maintenance: 0, calibration: 0, overdue: 0 });
    // Bỏ WORKFLOW_VIEW khỏi `permissions` của người dùng hiện tại (lớp UX; backend vẫn chặn thật bằng authorizePermission).
    await page.route(`${API}/users/me`, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.data.permissions = (body.data.permissions as string[]).filter((p) => p !== "WORKFLOW_VIEW");
      await route.fulfill({ response, json: body });
    });
    let pendingCalls = 0;
    page.on("request", (req) => {
      if (req.url().includes("/workflows/pending")) pendingCalls += 1;
    });

    await page.goto("/app");
    const card = page.getByRole("region", { name: "Việc cần làm hôm nay" });
    await expect(card.getByRole("link", { name: /Tài sản sắp hết bảo hành/ })).toBeVisible();
    await expect(card.getByRole("link", { name: /Tài liệu chờ bạn duyệt/ })).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(pendingCalls).toBe(0);
  });
});

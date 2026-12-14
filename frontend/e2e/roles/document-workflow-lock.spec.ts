import { test, expect } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USERNAME, API, ROLE_PASSWORD, apiCall, apiLogin } from "./roles.shared.js";

/**
 * DEV-149/FE-75 (L2-02) — khoá sửa khi quy trình duyệt đang chạy: người thường (IT cùng khoa, KHÔNG phải ADMIN) không còn nút "Sửa"
 * trong lúc giấy chờ duyệt, nút hiện lại khi quy trình bị huỷ. (ADMIN là ngoại lệ — kiểm ở e2e backend.)
 *
 * Dùng khoa + tài khoản IT RIÊNG của test (không dùng khoa của `roles.setup`: teardown xoá khoa đó và bị chặn nếu còn tài liệu,
 * kể cả đã xoá mềm). Vai IT (không phải USER) vì backend Playwright không seed Policy ABAC nên USER không mở được chi tiết tài liệu;
 * IT xem được mọi khoa (`DOCUMENT_VIEW_ALL_DEPARTMENTS`) và sửa được tài liệu khoa mình (`DOCUMENT_UPDATE`).
 */
const suffix = Date.now().toString().slice(-6);

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1440, height: 900 } }); // phiên trống, tự đăng nhập IT

test("DEV-149 L2-02: giấy đang chờ duyệt → IT cùng khoa không còn nút Sửa; huỷ quy trình → nút Sửa hiện lại", async ({ page, request, baseURL }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const rolesRes = await request.get(`${API}/rbac/roles?limit=100`, { headers: { Authorization: `Bearer ${token}` } });
  const roles = (await rolesRes.json()).data as { _id: string; name: string }[];
  const itRoleId = roles.find((r) => r.name === "IT")!._id;

  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KLK${suffix}`, name: `Khoa khoá sửa ${suffix}`, shortName: `LK-${suffix}` }))!;
  const username = `pwlock_it_${suffix}`;
  const userId = (await apiCall(request, token, "post", "/users", {
    username,
    password: ROLE_PASSWORD,
    fullName: `PW Lock IT ${suffix}`,
    role: itRoleId,
    department: departmentId,
  }))!;
  const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất khoá sửa DEV-149 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in khoá", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
  }))!;
  let workflowId: string | undefined;

  try {
    const templateId = (await apiCall(request, token, "post", "/workflows/templates", {
      name: `Quy trình khoá sửa ${suffix}`,
      steps: [{ stepOrder: 0, name: "Phòng Vật tư duyệt", role: "PHONG_VAT_TU_TTB" }],
    }))!;
    workflowId = (await apiCall(request, token, "post", "/workflows/submit", { documentId: proposalId, templateId }))!;

    await page.goto(`${baseURL}/login`);
    await page.getByLabel("Tên đăng nhập").fill(username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(ROLE_PASSWORD);
    await page.getByRole("button", { name: "Đăng nhập" }).click();
    await page.waitForURL(`${baseURL}/app`);

    const stepper = page.getByRole("region", { name: "Tóm tắt tài liệu" }).getByRole("list", { name: "Tiến trình duyệt" });
    await page.goto(`/app/documents/${proposalId}`);
    await expect(stepper.getByRole("listitem")).toHaveCount(1); // quy trình đã tải xong → kiểm nút mới có nghĩa
    await expect(page.getByRole("button", { name: "Sửa", exact: true })).toHaveCount(0);

    await apiCall(request, token, "post", `/workflows/${workflowId}/cancel`, {});
    workflowId = undefined;
    await page.reload();
    await expect(page.getByRole("button", { name: "Sửa", exact: true })).toBeVisible();
  } finally {
    if (workflowId) await request.post(`${API}/workflows/${workflowId}/cancel`, { headers: { Authorization: `Bearer ${token}` }, data: {} });
    await request.delete(`${API}/users/${userId}`, { headers: { Authorization: `Bearer ${token}` } });
  }
});

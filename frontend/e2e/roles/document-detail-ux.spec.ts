import { test, expect } from "@playwright/test";
import { AUTH_STATE_PATH } from "../global-setup.js";
import type { APIRequestContext } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USERNAME, API, apiCall, apiLogin } from "./roles.shared.js";

/** Id quy trình duyệt gần nhất của một tài liệu (GET — `apiCall` chỉ có POST/DELETE). */
async function reportWorkflowId(request: APIRequestContext, token: string, documentId: string): Promise<string> {
  const res = await request.get(`${API}/workflows/document/${documentId}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok()) throw new Error(`[roles] GET workflow của ${documentId} -> ${res.status()} ${await res.text()}`);
  return (await res.json()).data._id as string;
}

/**
 * FE-61/FE-62 — trải nghiệm trang chi tiết đề xuất: thẻ tóm tắt + thanh tiến trình duyệt, bố cục 2 cột (khung "Cần bạn xử lý" và tab
 * Quy trình/Lịch sử/Biên bản ở cột phải, xem được không cần cuộn), nhãn tiếng Việt thay vì mã kỹ thuật. Dùng ADMIN (`chromium` storageState)
 * và đặt trong nhóm `roles` để tài liệu tạo ra không làm lệch ảnh baseline Dashboard.
 */
const suffix = Date.now().toString().slice(-6);

test.use({ storageState: AUTH_STATE_PATH });

test.use({ viewport: { width: 1440, height: 900 } });

test("FE-61/62: chi tiết đề xuất — tiến trình duyệt, 2 cột xem không cần cuộn, tab cột phải", async ({ page, request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  // Khoa RIÊNG (không dùng khoa của roles.setup): teardown xoá khoa đó và sẽ bị chặn nếu còn tài liệu thuộc khoa.
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KUX${suffix}`, name: `Khoa UX ${suffix}`, shortName: `UX-${suffix}` }))!;
  const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất UX FE-61 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in UX", quantity: 2, unitPrice: 450000, totalPrice: 900000, note: "Hết mực" }], totalAmount: 900000 },
  }))!;
  const templateId = (await apiCall(request, token, "post", "/workflows/templates", {
    name: `Quy trình UX ${suffix}`,
    steps: [
      { stepOrder: 0, name: "Trưởng khoa duyệt", role: "ADMIN" },
      { stepOrder: 1, name: "Phòng Vật tư duyệt", role: "PHONG_VAT_TU_TTB" },
    ],
  }))!;
  const workflowId = (await apiCall(request, token, "post", "/workflows/submit", { documentId: proposalId, templateId }))!;
  await apiCall(request, token, "post", `/workflows/${workflowId}/approve`, { comment: "Đồng ý" });

  await page.goto(`/app/documents/${proposalId}`);

  // Nhãn tiếng Việt, không phải mã kỹ thuật PROPOSAL / PROPOSE_INK.
  const summary = page.getByRole("region", { name: "Tóm tắt tài liệu" });
  await expect(summary.getByText("Đề xuất thay mực")).toBeVisible();
  await expect(summary.getByText("PROPOSE_INK")).toHaveCount(0);

  // Thanh tiến trình: bước 1 xong, bước 2 đang chờ (aria-current="step").
  const stepper = summary.getByRole("list", { name: "Tiến trình duyệt" });
  await expect(stepper.getByRole("listitem")).toHaveCount(2);
  await expect(stepper.locator("[aria-current='step']")).toContainText("Phòng Vật tư duyệt");

  // FE-62 (Mẫu D, 2 cột): khung "Cần bạn xử lý" + tab Quy trình nằm ở CỘT PHẢI, thấy ngay không phải cuộn; có nút Duyệt thay.
  const action = page.getByRole("region", { name: "Cần bạn xử lý" });
  await expect(action.getByRole("button", { name: "Duyệt thay" })).toBeVisible();
  await expect(action).toBeInViewport({ ratio: 1 });
  await expect(summary).toBeInViewport({ ratio: 1 });
  // "Lập biên bản" luôn hiện sẵn ở đầu trang (không phải mở tab Biên bản mới thấy).
  await expect(page.getByRole("button", { name: "Lập biên bản" })).toBeInViewport({ ratio: 1 });
  const sideTabs = page.getByRole("tablist", { name: "Thông tin phụ của tài liệu" });
  await expect(sideTabs).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("tabpanel").filter({ hasText: "Trưởng khoa duyệt" })).toBeInViewport();
  const mainTabs = page.getByRole("tablist", { name: "Chế độ xem tài liệu" });
  const [actionBox, mainBox] = [await action.boundingBox(), await mainTabs.boundingBox()];
  expect(actionBox!.x).toBeGreaterThan(mainBox!.x + mainBox!.width); // cột phải nằm bên phải khối nội dung

  // Tài liệu có bản giấy → mặc định mở "Bản giấy"; sang "Nội dung" thấy bảng thiết bị.
  await expect(page.getByRole("tab", { name: "Bản giấy" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Nội dung" }).click();
  await expect(page.locator("#doc-content").getByRole("cell", { name: "Máy in UX" })).toBeVisible();

  // Tab cột phải: Lịch sử và Biên bản (có số lượng) chuyển ngay tại chỗ, không cuộn trang.
  await sideTabs.getByRole("tab", { name: "Lịch sử" }).click();
  await expect(page.getByText("Tài liệu chưa từng được chỉnh sửa lần nào.")).toBeVisible();
  await sideTabs.getByRole("tab", { name: /^Biên bản/ }).click();
  await expect(page.getByText("Chưa có biên bản nào tham chiếu tới đề xuất này.")).toBeVisible();

  // Bấm Duyệt thay → mở hộp xác nhận (chưa xác nhận để không đổi dữ liệu thêm).
  await action.getByRole("button", { name: "Duyệt thay" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("FE-63: biên bản cũng gửi duyệt được — nút Submit, chọn quy trình, hiện các bước và nút duyệt", async ({ page, request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KRP${suffix}`, name: `Khoa BB ${suffix}`, shortName: `BB-${suffix}` }))!;
  const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất cho biên bản FE-63 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in BB", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
  }))!;
  const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "REPORT",
    subType: "CONFIRM_STATUS",
    title: `Biên bản FE-63 ${suffix}`,
    department: departmentId,
    referenceTo: proposalId,
    meta: {},
  }))!;
  await apiCall(request, token, "post", "/workflows/templates", {
    name: `Quy trình biên bản ${suffix}`,
    steps: [
      { stepOrder: 0, name: "Trưởng khoa ký biên bản", role: "ADMIN" },
      { stepOrder: 1, name: "Phòng Vật tư xác nhận", role: "PHONG_VAT_TU_TTB" },
    ],
  });

  await page.goto(`/app/documents/${reportId}`);
  await expect(page.getByText("Tài liệu này chưa được gửi vào quy trình duyệt nào.")).toBeVisible();

  // Biên bản chưa gửi duyệt: nút "Submit vào workflow" hiện ở đầu trang (cùng nút "Về giấy đề xuất").
  await expect(page.getByRole("link", { name: "Về giấy đề xuất" })).toBeVisible();
  await page.getByRole("button", { name: "Submit vào workflow" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Quy trình duyệt").selectOption({ label: `Quy trình biên bản ${suffix} (2 bước)` });
  await dialog.getByRole("button", { name: "Submit", exact: true }).click();

  // Sau khi gửi: có các bước duyệt, nút Duyệt cho người đúng vai và nút Submit biến mất.
  const summary = page.getByRole("region", { name: "Tóm tắt tài liệu" });
  const stepper = summary.getByRole("list", { name: "Tiến trình duyệt" });
  await expect(stepper.getByRole("listitem")).toHaveCount(2);
  await expect(stepper.locator("[aria-current='step']")).toContainText("Trưởng khoa ký biên bản");
  await expect(page.getByRole("region", { name: "Cần bạn xử lý" }).getByRole("button", { name: "Duyệt" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit vào workflow" })).toHaveCount(0);
});

test("FE-64: giấy đề xuất có biên bản → thẻ tóm tắt hiện dòng Biên bản (link + trạng thái); chưa có biên bản thì không hiện", async ({ page, request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KLK${suffix}`, name: `Khoa LK ${suffix}`, shortName: `LK-${suffix}` }))!;
  const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất FE-64 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in LK", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
  }))!;

  // Chưa có biên bản → thẻ tóm tắt không có dòng "Biên bản".
  await page.goto(`/app/documents/${proposalId}`);
  const summary = page.getByRole("region", { name: "Tóm tắt tài liệu" });
  await expect(summary.getByText("Đề xuất thay mực")).toBeVisible();
  await expect(summary.getByText("Biên bản", { exact: true })).toHaveCount(0);
  // DEV-143: chưa có biên bản → nút "Xuất PDF" thường, không có nút "Chỉ tờ giấy".
  await expect(page.getByRole("button", { name: "Xuất PDF", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Chỉ tờ giấy" })).toHaveCount(0);

  const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "REPORT",
    subType: "CONFIRM_STATUS",
    title: `Biên bản FE-64 ${suffix}`,
    department: departmentId,
    referenceTo: proposalId,
    meta: {},
  }))!;

  // Có biên bản → dòng "Biên bản: mã — tiêu đề" bấm được, dẫn đúng sang trang biên bản.
  await page.goto(`/app/documents/${proposalId}`);
  await expect(summary.getByText("Biên bản", { exact: true })).toBeVisible();

  // DEV-150 (L3-06): PDF chỉ in kèm biên bản ĐÃ DUYỆT. Biên bản này mới tạo (chưa duyệt) → vẫn chỉ có nút "Xuất PDF" thường.
  await expect(page.getByRole("button", { name: "Xuất PDF", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Xuất PDF (kèm biên bản)" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Chỉ tờ giấy" })).toHaveCount(0);

  // Giấy khác có biên bản đã hoàn tất (ADMIN ghi nhận giấy đã ký) → có nút "kèm biên bản" (DEV-143: API không tham số) + "Chỉ tờ giấy" (withReports=false).
  const signedProposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất đã ký FE-76 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in KY", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
  }))!;
  await apiCall(request, token, "post", "/documents/proposal", {
    category: "REPORT",
    subType: "CONFIRM_STATUS",
    title: `Biên bản đã ký FE-76 ${suffix}`,
    department: departmentId,
    referenceTo: signedProposalId,
    markCompleted: true,
    meta: {},
  });
  await page.goto(`/app/documents/${signedProposalId}`);
  const withReportsBtn = page.getByRole("button", { name: "Xuất PDF (kèm biên bản)" });
  await expect(withReportsBtn).toBeVisible();
  const [kem] = await Promise.all([page.waitForRequest(/\/export-pdf(\?|$)/), withReportsBtn.click()]);
  expect(kem.url()).not.toContain("withReports");
  const [rieng] = await Promise.all([
    page.waitForRequest(/\/export-pdf\?withReports=false/),
    page.getByRole("button", { name: "Chỉ tờ giấy" }).click(),
  ]);
  expect(rieng.url()).toContain("withReports=false");

  await page.goto(`/app/documents/${proposalId}`);
  await summary.getByRole("link", { name: new RegExp(`Biên bản FE-64 ${suffix}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/app/documents/${reportId}$`));
});

test("FE-63: giấy đề xuất đã có quy trình → biên bản gửi duyệt đi theo luôn, không phải chọn lại", async ({ page, request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KIH${suffix}`, name: `Khoa KT ${suffix}`, shortName: `KT-${suffix}` }))!;
  const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất có quy trình FE-63 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in KT", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
  }))!;
  const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "REPORT",
    subType: "CONFIRM_STATUS",
    title: `Biên bản kế thừa quy trình ${suffix}`,
    department: departmentId,
    referenceTo: proposalId,
    meta: {},
  }))!;
  const templateName = `Quy trình kế thừa ${suffix}`;
  const templateId = (await apiCall(request, token, "post", "/workflows/templates", {
    name: templateName,
    steps: [
      { stepOrder: 0, name: "Trưởng khoa duyệt", role: "ADMIN" },
      { stepOrder: 1, name: "Phòng Vật tư duyệt", role: "PHONG_VAT_TU_TTB" },
    ],
  }))!;
  await apiCall(request, token, "post", "/workflows/submit", { documentId: proposalId, templateId });
  // [DEV-142/FE-65] Gửi giấy đề xuất giờ TỰ gửi luôn biên bản → muốn thấy lại nút gửi tay (+ quy trình kế thừa) thì huỷ quy trình biên bản trước.
  const autoWorkflowId = await reportWorkflowId(request, token, reportId);
  await apiCall(request, token, "post", `/workflows/${autoWorkflowId}/cancel`, {});

  await page.goto(`/app/documents/${reportId}`);
  await page.getByRole("button", { name: "Gửi duyệt lại" }).click();
  const dialog = page.getByRole("dialog");
  // Không có ô chọn quy trình; hiện sẵn tên quy trình của giấy đề xuất.
  await expect(dialog.getByText(templateName)).toBeVisible();
  await expect(dialog.getByLabel("Quy trình duyệt")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Submit", exact: true }).click();

  const stepper = page.getByRole("region", { name: "Tóm tắt tài liệu" }).getByRole("list", { name: "Tiến trình duyệt" });
  await expect(stepper.getByRole("listitem")).toHaveCount(2);
  await expect(stepper.locator("[aria-current='step']")).toContainText("Trưởng khoa duyệt");
});

test("FE-65: biên bản tự gửi duyệt theo giấy đề xuất — có sẵn các bước, nút Duyệt khoá tới khi giấy đề xuất duyệt xong", async ({ page, request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KAS${suffix}`, name: `Khoa TG ${suffix}`, shortName: `TG-${suffix}` }))!;
  const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất tự gửi biên bản FE-65 ${suffix}`,
    department: departmentId,
    meta: { items: [{ deviceName: "Máy in TG", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
  }))!;
  const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "REPORT",
    subType: "CONFIRM_STATUS",
    title: `Biên bản tự gửi FE-65 ${suffix}`,
    department: departmentId,
    referenceTo: proposalId,
    meta: {},
  }))!;
  const templateId = (await apiCall(request, token, "post", "/workflows/templates", {
    name: `Quy trình tự gửi ${suffix}`,
    steps: [
      { stepOrder: 0, name: "Trưởng khoa duyệt", role: "ADMIN" },
      { stepOrder: 1, name: "Phòng Vật tư duyệt", role: "PHONG_VAT_TU_TTB" },
    ],
  }))!;

  // Biên bản lập trước, giấy đề xuất chưa gửi: chưa có bước duyệt nào, vẫn có nút gửi tay.
  await page.goto(`/app/documents/${reportId}`);
  await expect(page.getByText("Tài liệu này chưa được gửi vào quy trình duyệt nào.")).toBeVisible();

  // Gửi giấy đề xuất duyệt → biên bản tự gửi theo: có sẵn 2 bước, KHÔNG còn nút gửi tay.
  const proposalWorkflowId = await apiCall(request, token, "post", "/workflows/submit", { documentId: proposalId, templateId });
  await page.goto(`/app/documents/${reportId}`);
  const stepper = page.getByRole("region", { name: "Tóm tắt tài liệu" }).getByRole("list", { name: "Tiến trình duyệt" });
  await expect(stepper.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Submit vào workflow" })).toHaveCount(0);

  // Giấy đề xuất còn chờ: nút Duyệt khoá + có lời giải thích + link về giấy đề xuất; Từ chối vẫn dùng được.
  const action = page.getByRole("region", { name: "Cần bạn xử lý" });
  await expect(action.getByRole("button", { name: /^Duyệt/ })).toBeDisabled();
  await expect(action.getByRole("button", { name: /^Từ chối/ })).toBeEnabled();
  await expect(action.getByText(/Nút Duyệt sẽ mở khi giấy đề xuất duyệt xong/)).toBeVisible();
  await expect(action.getByRole("link", { name: /^PR-/ })).toHaveAttribute("href", `/app/documents/${proposalId}`);

  // Trang giấy đề xuất hiện dòng Biên bản kèm nhãn trạng thái (FE-64).
  await page.goto(`/app/documents/${proposalId}`);
  const summary = page.getByRole("region", { name: "Tóm tắt tài liệu" });
  await expect(summary.getByRole("link", { name: new RegExp(`Biên bản tự gửi FE-65 ${suffix}`) })).toBeVisible();

  // Giấy đề xuất duyệt xong (ADMIN duyệt bước 1, rồi bước 2 — ADMIN duyệt thay) → nút Duyệt của biên bản mở.
  await apiCall(request, token, "post", `/workflows/${proposalWorkflowId}/approve`, {});
  await apiCall(request, token, "post", `/workflows/${proposalWorkflowId}/approve`, {});
  await page.goto(`/app/documents/${reportId}`);
  await expect(page.getByRole("region", { name: "Cần bạn xử lý" }).getByRole("button", { name: /^Duyệt/ })).toBeEnabled();
  await expect(page.getByText(/Nút Duyệt sẽ mở khi giấy đề xuất duyệt xong/)).toHaveCount(0);
});

test("DEV-149 L2-05: giấy 'Hoàn tất' không có quy trình (nhập bù đã ký) → KHÔNG hiện nút Submit; giấy chưa gửi duyệt vẫn hiện", async ({ page, request }) => {
  const token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
  const departmentId = (await apiCall(request, token, "post", "/departments", { code: `KSB${suffix}`, name: `Khoa SB ${suffix}`, shortName: `SB-${suffix}` }))!;
  const meta = { items: [{ deviceName: "Máy in SB", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 };
  const completedId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất đã ký hoàn tất DEV-149 ${suffix}`,
    department: departmentId,
    markCompleted: true,
    meta,
  }))!;
  const draftId = (await apiCall(request, token, "post", "/documents/proposal", {
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: `Đề xuất chưa gửi duyệt DEV-149 ${suffix}`,
    department: departmentId,
    meta,
  }))!;

  // Giấy chưa gửi duyệt: nút Submit hiện (đối chứng, tránh test "không thấy" vì trang chưa tải xong).
  await page.goto(`/app/documents/${draftId}`);
  await expect(page.getByRole("button", { name: "Submit vào workflow" })).toBeVisible();

  await page.goto(`/app/documents/${completedId}`);
  await expect(page.getByRole("region", { name: "Tóm tắt tài liệu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit vào workflow" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gửi duyệt lại" })).toHaveCount(0);
});

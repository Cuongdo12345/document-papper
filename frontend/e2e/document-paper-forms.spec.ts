import { test, expect } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USERNAME, API, apiCall, apiLogin } from "./roles/roles.shared.js";

/**
 * DEV-125 / FE-48 — form giấy đề xuất theo mẫu giấy thật, trên app thật (backend
 * Playwright + Vite dev). Kiểm cả lỗi đã sửa: mở form Sửa rồi Lưu KHÔNG được làm
 * mất bảng thiết bị (trước FE-48 giấy sửa chữa bị ghi đè thành `{issue}`).
 */
/** Id khoa theo mã (khoa dùng chung giữa các lần chạy nên có thể đã tồn tại → POST báo trùng). */
async function departmentIdByCode(request: import("@playwright/test").APIRequestContext, token: string, code: string): Promise<string> {
  const res = await request.get(`${API}/departments?search=${encodeURIComponent(code)}&limit=50`, { headers: { Authorization: `Bearer ${token}` } });
  const rows = ((await res.json()).data ?? []) as { _id: string; code: string }[];
  const normalize = (c: string) => c.replace(/\s+/g, "").toUpperCase();
  const found = rows.find((d) => normalize(d.code) === normalize(code));
  if (!found) throw new Error(`Không thấy khoa ${code}`);
  return found._id;
}

test.describe("Tài liệu — giấy đề xuất theo mẫu giấy (FE-48)", () => {
  const suffix = Date.now().toString().slice(-6);
  const deptName = `Khoa mẫu giấy ${suffix}`;
  const title = `Đề xuất thay mực FE-48 ${suffix}`;

  let departmentId = "";
  let token = "";

  test.beforeAll(async ({ request }) => {
    token = await apiLogin(request, ADMIN_USERNAME, ADMIN_PASSWORD);
    departmentId = (await apiCall(request, token, "post", "/departments", {
      code: `KMG${suffix}`,
      name: deptName,
      shortName: `Khoa MG-${suffix}`,
    }))!;
  });

  test("DEV-126/FE-49: bản giấy xem trước, điền nhanh khi sửa, điền hàng loạt nhiều biên bản", async ({ page, request }, testInfo) => {
    const tag = `HL${suffix}`;
    const ids: string[] = [];
    for (const n of [1, 2]) {
      const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
        category: "PROPOSAL",
        subType: "PROPOSE_INK",
        title: `Đề xuất ${tag}-${n}`,
        department: departmentId,
        meta: { items: [{ deviceName: `Máy in ${tag}-${n}`, quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
      }))!;
      ids.push(
        (await apiCall(request, token, "post", "/documents/proposal", {
          category: "REPORT",
          subType: "CONFIRM_STATUS",
          title: `Biên bản ${tag}-${n}`,
          department: departmentId,
          referenceTo: proposalId,
          meta: { inspectionResult: "Drum 35A", items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }], totalAmount: 220000 },
        }))!,
      );
    }

    // 1) Bản giấy: biên bản nhập từ Excel còn dòng chấm; thiết bị lấy từ giấy đề xuất tham chiếu.
    await page.goto(`/app/documents/${ids[0]}`);
    const paper = page.getByTestId("document-paper");
    await expect(paper.getByText("BIÊN BẢN", { exact: true })).toBeVisible();
    await expect(paper.getByText("Xác nhận tình trạng của thiết bị")).toBeVisible();
    await expect(paper.getByText(`- Máy in ${tag}-1`)).toBeVisible();
    await expect(paper.getByText("Kết quả kiểm tra: Drum 35A")).toBeVisible();
    await expect(paper.getByText(/Hướng khắc phục: …+/)).toBeVisible();
    await paper.screenshot({ path: testInfo.outputPath("05-ban-giay-truoc-khi-dien.png") });

    // 2) Sửa bằng biểu mẫu: điền nhanh bằng "Thêm tôi" + gợi ý hướng khắc phục → bản giấy cập nhật.
    await page.getByRole("button", { name: "Sửa bằng biểu mẫu" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Địa điểm lập biên bản").fill("khoa PW");
    await dialog.getByRole("button", { name: "Thêm tôi" }).click();
    await expect(dialog.getByLabel("Họ tên người 1")).not.toHaveValue("");
    await expect(dialog.getByLabel("Danh xưng người 1")).toHaveValue(""); // không đoán Ông/Bà
    await dialog.getByRole("button", { name: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị" }).click();
    await expect(dialog.getByLabel("Hướng khắc phục")).toHaveValue("Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị");
    await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(paper.getByText("Hôm nay,", { exact: false })).toContainText("tại khoa PW bao gồm:");
    await expect(paper.getByText("Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị")).toBeVisible();
    await paper.screenshot({ path: testInfo.outputPath("06-ban-giay-sau-khi-dien.png") });

    // 3) Điền hàng loạt từ danh sách: chọn 2 biên bản, điền chung; biên bản 1 đã có dữ liệu nên KHÔNG bị ghi đè (chỉ điền chỗ trống).
    await page.goto("/app/documents");
    await page.getByPlaceholder("Nhập mã hoặc tiêu đề...").fill(`Biên bản ${tag}`);
    await expect(page.getByRole("row").filter({ hasText: `Biên bản ${tag}-2` })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: `Biên bản ${tag}-1` })).toBeVisible();
    await page.getByLabel("Chọn tất cả dòng đang hiển thị").check();
    await page.getByRole("button", { name: "Điền thông tin biên bản" }).click();
    const bulk = page.getByRole("dialog");
    await bulk.getByLabel("Địa điểm lập biên bản").fill("phòng hàng loạt");
    // DEV-134: dòng người 1 đã điền sẵn người kiểm tra mặc định → ghi đè bằng người khác, không cần "Thêm người".
    await expect(bulk.getByLabel("Họ tên người 1")).toHaveValue("Đỗ Mạnh Cường");
    await bulk.getByLabel("Danh xưng người 1").selectOption("Bà");
    await bulk.getByLabel("Họ tên người 1").fill("Hồ Thị Thu Lan");
    await bulk.getByLabel("Chức danh người 1").fill("đại diện khoa PW");
    await page.screenshot({ path: testInfo.outputPath("07-dien-hang-loat.png"), fullPage: true });
    await bulk.getByRole("button", { name: /Điền cho 2 biên bản/ }).click();
    // Biên bản 1 đã được điền đủ ở bước 2 → không có gì để điền (không ghi đè); biên bản 2 được điền.
    await expect(bulk.getByTestId("bulk-fill-result")).toContainText("Đã điền 1 biên bản");
    await expect(bulk.getByTestId("bulk-fill-result")).toContainText("1 biên bản không có gì để điền");
    await page.screenshot({ path: testInfo.outputPath("08-ket-qua-dien-hang-loat.png"), fullPage: true });

    await bulk.getByRole("button", { name: "Đóng", exact: true }).last().click(); // nút ở chân modal (nút X trên tiêu đề cũng tên "Đóng")
    await page.goto(`/app/documents/${ids[1]}`);
    await expect(page.getByTestId("document-paper").getByText("Hôm nay,", { exact: false })).toContainText("tại phòng hàng loạt bao gồm:");
    await expect(page.getByTestId("document-paper").getByText("- Bà Hồ Thị Thu Lan - đại diện khoa PW")).toBeVisible();
    // Biên bản 1 đã nhập địa điểm "khoa PW" ở bước 2: chỉ điền chỗ trống nên địa điểm KHÔNG bị ghi đè.
    await page.goto(`/app/documents/${ids[0]}`);
    await expect(page.getByTestId("document-paper").getByText("Hôm nay,", { exact: false })).toContainText("tại khoa PW bao gồm:");
  });

  test("DEV-127/FE-50: lập biên bản từ giấy đề xuất ngay trên web (điền sẵn thiết bị + người kiểm tra), chặn lập lần 2", async ({ page, request }, testInfo) => {
    const tag = `LB${suffix}`;
    const inkId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: `Đề xuất thay mực ${tag}`,
      department: departmentId,
      meta: { items: [{ deviceName: `Máy in ${tag}`, quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
    }))!;
    const procurementId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_PROCUREMENT",
      title: `Đề xuất mua sắm ${tag}`,
      department: departmentId,
      meta: { items: [{ deviceName: "Ghế văn phòng", quantity: 2, unitPrice: 0, totalPrice: 0 }], totalAmount: 0 },
    }))!;

    // Giấy mua sắm/dự trù không có biên bản → không có nút.
    await page.goto(`/app/documents/${procurementId}`);
    await expect(page.getByRole("heading", { name: "Biên bản liên quan" })).toBeVisible();
    await expect(page.getByText("Chưa có biên bản nào tham chiếu tới đề xuất này.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Lập biên bản" })).toHaveCount(0);

    // Giấy thay mực: có nút; modal điền sẵn thiết bị từ giấy đề xuất và người đang đăng nhập.
    await page.goto(`/app/documents/${inkId}`);
    await page.getByRole("button", { name: "Lập biên bản" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Tiêu đề")).toHaveValue("Biên bản xác nhận tình trạng thiết bị");
    await expect(dialog.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy in ${tag}`);
    // DEV-134: người kiểm tra mặc định + địa điểm (tên viết tắt khoa của giấy đề xuất) điền sẵn, không phải gõ tay.
    await expect(dialog.getByLabel("Họ tên người 1")).toHaveValue("Đỗ Mạnh Cường");
    await expect(dialog.getByLabel("Danh xưng người 1")).toHaveValue("Ông");
    await expect(dialog.getByLabel("Chức danh người 1")).toHaveValue("nhân viên phòng KHTH - VTTBYT");
    await expect(dialog.getByLabel("Địa điểm lập biên bản")).toHaveValue(`khoa MG-${suffix}`);
    await dialog.getByLabel("Kết quả kiểm tra").fill("Hết mực, cần thay hộp mực mới");
    await dialog.getByRole("button", { name: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị" }).click();
    await page.screenshot({ path: testInfo.outputPath("09-lap-bien-ban.png"), fullPage: true });
    await dialog.getByRole("button", { name: "Lập biên bản", exact: true }).click();

    // Chuyển tới biên bản vừa lập: bản giấy đúng nội dung đã nhập.
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(inkId));
    const paper = page.getByTestId("document-paper");
    await expect(paper.getByText("Xác nhận tình trạng của thiết bị")).toBeVisible();
    await expect(paper.getByText("Hôm nay,", { exact: false })).toContainText(`tại khoa MG-${suffix} bao gồm:`);
    await expect(
      paper.getByText("- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:"),
    ).toBeVisible();
    await expect(paper.getByText(`- Máy in ${tag}`)).toBeVisible();
    await expect(paper.getByText("Kết quả kiểm tra: Hết mực, cần thay hộp mực mới")).toBeVisible();
    await expect(paper.getByText("Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị")).toBeVisible();
    await paper.screenshot({ path: testInfo.outputPath("10-bien-ban-vua-lap.png") });

    // Quay lại giấy đề xuất: biên bản hiện trong danh sách, nút lập biên bản ẩn (mỗi đề xuất 1 biên bản).
    await page.goto(`/app/documents/${inkId}`);
    await expect(page.getByRole("button", { name: /Biên bản xác nhận tình trạng thiết bị/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Lập biên bản" })).toHaveCount(0);

    // Backend cũng chặn lập lần 2 (409), không chỉ ẩn nút.
    const second = await request.post(`${API}/documents/proposal`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { category: "REPORT", subType: "CONFIRM_STATUS", title: "Trùng", department: departmentId, referenceTo: inkId, meta: {} },
    });
    expect(second.status()).toBe(409);
  });

  test("DEV-134/FE-54: điền hàng loạt để trống địa điểm → mỗi biên bản tự lấy theo khoa/phòng của nó, kèm người kiểm tra mặc định", async ({ page, request }) => {
    const tag = `DF${suffix}`;
    const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: `Đề xuất thay mực ${tag}`,
      department: departmentId,
      meta: { items: [{ deviceName: `Máy in ${tag}`, quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
    }))!;
    const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "REPORT",
      subType: "CONFIRM_STATUS",
      title: `Biên bản ${tag}`,
      department: departmentId,
      referenceTo: proposalId,
      meta: { inspectionResult: "Drum 35A", items: [], totalAmount: 0 }, // trống địa điểm + người kiểm tra
    }))!;

    await page.goto("/app/documents");
    await page.getByPlaceholder("Nhập mã hoặc tiêu đề...").fill(`Biên bản ${tag}`);
    await expect(page.getByRole("row").filter({ hasText: `Biên bản ${tag}` })).toBeVisible();
    await page.getByLabel("Chọn tất cả dòng đang hiển thị").check();
    await page.getByRole("button", { name: "Điền thông tin biên bản" }).click();
    const bulk = page.getByRole("dialog");
    // Không gõ gì: địa điểm để trống + ô "tự lấy theo phòng/khoa" mặc định bật; người kiểm tra đã điền sẵn.
    await expect(bulk.getByLabel("Địa điểm lập biên bản")).toHaveValue("");
    await expect(bulk.getByLabel(/tự lấy theo phòng\/khoa/)).toBeChecked();
    await expect(bulk.getByLabel("Họ tên người 1")).toHaveValue("Đỗ Mạnh Cường");
    await bulk.getByRole("button", { name: /Điền cho 1 biên bản/ }).click();
    await expect(bulk.getByTestId("bulk-fill-result")).toContainText("Đã điền 1 biên bản");

    const res = await request.get(`${API}/documents/${reportId}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(res.ok()).toBeTruthy();
    const meta = (await res.json()).data.meta as Record<string, any>;
    expect(meta.location).toBe(`khoa MG-${suffix}`);
    expect(meta.participants).toEqual([{ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" }]);
    expect(meta.inspectionResult).toBe("Drum 35A"); // dữ liệu có sẵn không bị đụng tới
  });

  test("DEV-135/FE-55: 2 loại biên bản — nhập người đại diện ở trang Khoa/phòng; biên bản của khoa tự có dòng đại diện + người sử dụng, biên bản KHTH thì không", async ({ page, request }, testInfo) => {
    const tag = `DD${suffix}`;
    const deptCode = `KDD${suffix}`;
    const khthCode = `PKHTH-VTTBYT`;
    const ddId = (await apiCall(request, token, "post", "/departments", {
      code: deptCode,
      name: `Phòng điều dưỡng ${suffix}`,
      shortName: `Phòng DD-${suffix}`,
    }))!;

    // 1) Nhập người đại diện trên giao diện Khoa/phòng.
    await page.goto("/app/departments");
    await page.locator("#dept-search").fill(deptCode);
    const row = page.getByRole("row").filter({ hasText: deptCode });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Sửa" }).click();
    const deptDialog = page.getByRole("dialog");
    await deptDialog.getByLabel("Danh xưng người đại diện").selectOption("Bà");
    await deptDialog.getByLabel(/Người đại diện khoa\/phòng/).fill("Mai Nhã Uyên");
    await deptDialog.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(page.getByRole("row").filter({ hasText: deptCode })).toContainText("Bà Mai Nhã Uyên");

    // 2) Lập biên bản từ giấy đề xuất của khoa: người đại diện đứng trước người kiểm tra; người sử dụng = người đại diện.
    const inkId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: `Đề xuất thay mực ${tag}`,
      department: ddId,
      meta: { items: [{ deviceName: `Máy tính ${tag}`, quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hỏng" }], totalAmount: 0 },
    }))!;
    await page.goto(`/app/documents/${inkId}`);
    await page.getByRole("button", { name: "Lập biên bản" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Họ tên người 1")).toHaveValue("Mai Nhã Uyên");
    await expect(dialog.getByLabel("Danh xưng người 1")).toHaveValue("Bà");
    await expect(dialog.getByLabel("Chức danh người 1")).toHaveValue(`đại diện phòng DD-${suffix}`);
    await expect(dialog.getByLabel("Họ tên người 2")).toHaveValue("Đỗ Mạnh Cường");
    await expect(dialog.getByLabel("Họ và tên người sử dụng")).toHaveValue("Mai Nhã Uyên");
    await dialog.getByLabel("Kết quả kiểm tra").fill("Hỏng ổ cứng");
    await dialog.getByRole("button", { name: "Lập biên bản", exact: true }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(inkId));
    const paper = page.getByTestId("document-paper");
    await expect(paper.getByText(`- Bà Mai Nhã Uyên - đại diện phòng DD-${suffix}`)).toBeVisible();
    await expect(paper.getByText("Họ và tên người sử dụng: Mai Nhã Uyên")).toBeVisible();
    await expect(paper.getByText("PHÒNG KHTH - VTTBYT", { exact: true })).toBeVisible();
    await paper.screenshot({ path: testInfo.outputPath("11-bien-ban-khoa.png") });

    // 3) Biên bản của Phòng KHTH-VTTBYT: không có dòng đại diện và không có dòng người sử dụng (khoa KHTH có thể đã có từ lần chạy trước).
    const khthId =
      (await apiCall(request, token, "post", "/departments", { code: khthCode, name: "Phòng KHTH-VTTBYT (kiểm thử)", shortName: "Phòng KHTH-VTTBYT", representativeSalutation: "Ông", representativeName: "Không được dùng" }).catch(() => null)) ?? (await departmentIdByCode(request, token, khthCode));
    const khthInk = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: `Đề xuất KHTH ${tag}`,
      department: khthId,
      meta: { items: [{ deviceName: `Máy chủ ${tag}`, quantity: 1, unitPrice: 0, totalPrice: 0 }], totalAmount: 0 },
    }))!;
    await page.goto(`/app/documents/${khthInk}`);
    await page.getByRole("button", { name: "Lập biên bản" }).click();
    const khthDialog = page.getByRole("dialog");
    await expect(khthDialog.getByLabel("Họ tên người 1")).toHaveValue("Đỗ Mạnh Cường");
    await expect(khthDialog.getByLabel("Họ tên người 2")).toHaveCount(0);
    await khthDialog.getByRole("button", { name: "Lập biên bản", exact: true }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(khthInk));
    const khthPaper = page.getByTestId("document-paper");
    await expect(khthPaper.getByText("Hôm nay,", { exact: false })).toBeVisible();
    await expect(khthPaper.getByText("Họ và tên người sử dụng", { exact: false })).toHaveCount(0);
    await expect(khthPaper.getByText("Không được dùng", { exact: false })).toHaveCount(0);
  });

  test("DEV-128/FE-51: sửa trực tiếp trên bản giấy — biên bản (gõ vào giấy, giữ chi phí và repairResult) và giấy đề xuất (giữ đơn giá)", async ({ page, request }, testInfo) => {
    const tag = `TT${suffix}`;
    const getMeta = async (id: string) => {
      const res = await request.get(`${API}/documents/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).data.meta as Record<string, any>;
    };

    const inkId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: `Đề xuất mực ${tag}`,
      department: departmentId,
      meta: {
        items: [
          { deviceName: `Máy in ${tag}`, quantity: 2, unitPrice: 50000, totalPrice: 100000, note: "Hết mực" },
          { deviceName: `Máy scan ${tag}`, quantity: 1, unitPrice: 30000, totalPrice: 30000 },
        ],
        totalAmount: 130000,
      },
    }))!;
    const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "REPORT",
      subType: "CONFIRM_STATUS",
      title: `Biên bản ${tag}`,
      department: departmentId,
      referenceTo: inkId,
      meta: {
        inspectionResult: "Drum 35A",
        repairResult: "UNREPAIRABLE",
        items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }],
        totalAmount: 220000,
      },
    }))!;

    // 1) Biên bản: sửa trực tiếp trên giấy.
    await page.goto(`/app/documents/${reportId}`);
    await page.getByRole("button", { name: "Sửa trực tiếp trên giấy" }).click();
    const editor = page.getByTestId("paper-editor");
    await expect(editor.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy in ${tag}`); // lấy từ giấy đề xuất
    await expect(editor.getByRole("button", { name: "Lưu bản giấy" })).toBeDisabled(); // chưa sửa gì
    await editor.getByLabel("Địa điểm lập biên bản").fill("phòng gõ trực tiếp");
    await editor.getByRole("button", { name: "Thêm tôi" }).click();
    await expect(editor.getByLabel("Họ tên người 3")).not.toHaveValue(""); // 2 dòng trống mặc định + người vừa thêm
    await editor.getByLabel("Danh xưng người 3").selectOption("Ông");
    await editor.getByRole("button", { name: "Xoá người 1" }).click();
    await editor.getByRole("button", { name: "Xoá người 1" }).click(); // hai dòng trống đầu
    await editor.getByRole("button", { name: "Thêm thiết bị" }).click();
    await editor.getByLabel("Thiết bị kiểm tra 2").fill(`Máy photo ${tag}`);
    await editor.getByLabel("Kết quả kiểm tra").fill("Hết mực, thay drum");
    await editor.getByRole("button", { name: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị" }).click();
    await page.screenshot({ path: testInfo.outputPath("11-sua-truc-tiep-bien-ban.png"), fullPage: true });
    await editor.getByRole("button", { name: "Lưu bản giấy" }).click();

    const paper = page.getByTestId("document-paper");
    await expect(page.getByTestId("paper-editor")).toHaveCount(0);
    await expect(paper.getByText("Hôm nay,", { exact: false })).toContainText("tại phòng gõ trực tiếp bao gồm:");
    await expect(paper.getByText(`- Máy photo ${tag}`)).toBeVisible();
    await expect(paper.getByText("Kết quả kiểm tra: Hết mực, thay drum")).toBeVisible();
    await expect(paper.getByText("Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị")).toBeVisible();
    await expect(paper.getByText(/- Ông .+ tiến hành/)).toBeVisible();
    const reportMeta = await getMeta(reportId);
    expect(reportMeta.location).toBe("phòng gõ trực tiếp");
    expect(reportMeta.inspectedDevices).toEqual([`Máy in ${tag}`, `Máy photo ${tag}`]);
    expect(reportMeta.repairResult).toBe("UNREPAIRABLE"); // trường bản giấy không in vẫn còn
    expect(reportMeta.totalAmount).toBe(220000);
    expect(reportMeta.items).toHaveLength(1);

    // 2) Giấy đề xuất: sửa ghi chú + thêm dòng, đơn giá cũ KHÔNG được mất.
    await page.goto(`/app/documents/${inkId}`);
    await page.getByRole("button", { name: "Sửa trực tiếp trên giấy" }).click();
    const editor2 = page.getByTestId("paper-editor");
    await editor2.getByLabel("Tình trạng dòng 2").fill("Kẹt giấy");
    await editor2.getByRole("button", { name: "Thêm dòng thiết bị" }).click();
    await editor2.getByLabel("Tên thiết bị dòng 3").fill(`Chuột ${tag}`);
    await editor2.getByLabel("Số lượng dòng 3").fill("3");
    await editor2.getByRole("button", { name: "Lưu bản giấy" }).click();
    await expect(page.getByTestId("paper-editor")).toHaveCount(0);
    const paper2 = page.getByTestId("document-paper");
    await expect(paper2.getByRole("cell", { name: "Kẹt giấy" })).toBeVisible();
    await expect(paper2.getByRole("cell", { name: `Chuột ${tag}` })).toBeVisible();
    const inkMeta = await getMeta(inkId);
    expect(inkMeta.items).toEqual([
      { deviceName: `Máy in ${tag}`, quantity: 2, unitPrice: 50000, totalPrice: 100000, note: "Hết mực" },
      { deviceName: `Máy scan ${tag}`, quantity: 1, unitPrice: 30000, totalPrice: 30000, note: "Kẹt giấy" },
      { deviceName: `Chuột ${tag}`, quantity: 3, unitPrice: 0, totalPrice: 0 },
    ]);
    expect(inkMeta.totalAmount).toBe(130000);

    // 3) Huỷ khi đã gõ dở: hỏi lại, đồng ý thì bỏ thay đổi.
    await page.getByRole("button", { name: "Sửa trực tiếp trên giấy" }).click();
    await page.getByTestId("paper-editor").getByLabel("Đơn vị báo (in trong câu dẫn)").fill("Đơn vị tạm");
    page.once("dialog", (d) => d.accept());
    await page.getByTestId("paper-editor").getByRole("button", { name: "Huỷ" }).click();
    await expect(page.getByTestId("paper-editor")).toHaveCount(0);
    expect((await getMeta(inkId)).reportingUnit).not.toBe("Đơn vị tạm");
  });

  test("biên bản nhập từ Excel (tạo qua API): Sửa theo khuôn B, giữ linh kiện/chi phí", async ({ page, request }, testInfo) => {
    const proposalId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: `Đề xuất cho biên bản ${suffix}`,
      department: departmentId,
      meta: { items: [{ deviceName: "Máy in Canon", quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
    }))!;
    const reportId = (await apiCall(request, token, "post", "/documents/proposal", {
      category: "REPORT",
      subType: "CONFIRM_STATUS",
      title: `Biên bản xác nhận ${suffix}`,
      department: departmentId,
      referenceTo: proposalId,
      // Dạng biên bản nhập từ Excel (chưa có trường mới).
      meta: { inspectionResult: "Drum 35A", items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }], totalAmount: 220000 },
    }))!;

    await page.goto(`/app/documents/${reportId}`);
    await page.getByRole("button", { name: "Sửa", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Địa điểm lập biên bản").fill(`khoa MG-${suffix}`);
    await dialog.getByRole("button", { name: "Thêm người" }).click();
    await dialog.getByLabel("Danh xưng người 1").selectOption("Bà");
    await dialog.getByLabel("Họ tên người 1").fill("Hồ Thị Thu Lan");
    await dialog.getByLabel("Chức danh người 1").fill(`đại diện khoa MG-${suffix}`);
    await dialog.getByRole("button", { name: "Thêm thiết bị" }).click();
    await dialog.getByLabel("Thiết bị kiểm tra 1").fill("Hộp mực");
    await dialog.getByLabel("Kết quả kiểm tra").fill("Máy in bị sọc, in đen thay drum");
    await dialog.getByLabel("Hướng khắc phục").fill("Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị");
    // Linh kiện + chi phí cũ được nạp sẵn trong mục thu gọn.
    await expect(dialog.getByLabel("Linh kiện dòng 1", { exact: true })).toHaveValue("Drum 35A");
    await page.screenshot({ path: testInfo.outputPath("03-sua-bien-ban.png"), fullPage: true });
    await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(dialog).toHaveCount(0);

    const content = page.locator("div", { has: page.getByRole("heading", { name: "Nội dung", exact: true }) }).last();
    await expect(content.getByText(`Địa điểm: khoa MG-${suffix}`)).toBeVisible();
    await expect(content.getByText(`Bà Hồ Thị Thu Lan - đại diện khoa MG-${suffix}`)).toBeVisible();
    await expect(content.getByText("Tên thiết bị: Hộp mực")).toBeVisible();
    await expect(content.getByText("Kết quả kiểm tra: Máy in bị sọc, in đen thay drum")).toBeVisible();
    await expect(content.getByRole("cell", { name: "Drum 35A" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("04-chi-tiet-bien-ban.png"), fullPage: true });
  });

  test("tạo giấy thay mực → chi tiết đúng cột 'Tình trạng'; Sửa → Lưu vẫn giữ bảng thiết bị", async ({ page }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    const failedRequests: string[] = [];
    page.on("response", (res) => {
      if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    });

    await page.goto("/app/documents/create");
    await page.getByLabel("Loại đề xuất").selectOption("PROPOSE_INK");
    await page.getByLabel("Tiêu đề").fill(title);
    await page.locator("#doc-department").selectOption({ label: deptName });

    // Khuôn A: không còn ô "Mô tả sự cố"; cột 4 tên theo loại giấy.
    await expect(page.getByText("Mô tả sự cố")).toHaveCount(0);
    await page.getByLabel("Đơn vị báo (in trong câu dẫn)").fill("Bộ phận công nghệ thông tin");
    await page.getByLabel("Tên thiết bị dòng 1").fill("Máy in HP 107a");
    await page.getByLabel("Số lượng dòng 1").fill("2");
    await page.getByLabel("Tình trạng dòng 1").fill("Hết mực");
    await page.screenshot({ path: testInfo.outputPath("01-tao-giay-thay-muc.png"), fullPage: true });
    await page.getByRole("button", { name: "Tạo mới" }).click();

    await page.waitForURL(/\/app\/documents\/[a-f0-9]{24}$/);
    const content = page.locator("div", { has: page.getByRole("heading", { name: "Nội dung", exact: true }) }).last();
    await expect(content.getByRole("columnheader", { name: "Tình trạng" })).toBeVisible();
    await expect(content.getByRole("cell", { name: "Máy in HP 107a" })).toBeVisible();
    await expect(content.getByRole("cell", { name: "Hết mực" })).toBeVisible();
    await expect(content.getByText("Bộ phận công nghệ thông tin")).toBeVisible();
    // Không nhập giá → không hiện cột tiền.
    await expect(content.getByRole("columnheader", { name: "Đơn giá" })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("02-chi-tiet.png"), fullPage: true });

    // Sửa → bảng thiết bị nạp đủ → đổi tình trạng → Lưu.
    await page.getByRole("button", { name: "Sửa", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Tên thiết bị dòng 1")).toHaveValue("Máy in HP 107a");
    await expect(dialog.getByLabel("Số lượng dòng 1")).toHaveValue("2");
    await dialog.getByLabel("Tình trạng dòng 1").fill("Hết mực, in mờ");
    await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(content.getByRole("cell", { name: "Máy in HP 107a" })).toBeVisible();
    await expect(content.getByRole("cell", { name: "Hết mực, in mờ" })).toBeVisible();
    await expect(content.getByText("Bộ phận công nghệ thông tin")).toBeVisible();

    // 404 DỰ KIẾN, có từ trước FE-48: trang chi tiết hỏi workflow của tài liệu chưa gửi duyệt
    // (`GET /api/workflows/document/:id` → 404 "chưa được submit workflow nào"); trình duyệt
    // in kèm 1 dòng console "Failed to load resource ... 404". Mọi lỗi HTTP khác vẫn làm test đỏ.
    const isExpectedWorkflow404 = (r: string) => /^404 GET .*\/api\/workflows\/document\/[a-f0-9]{24}$/.test(r);
    expect(failedRequests.filter((r) => !isExpectedWorkflow404(r))).toEqual([]);
    expect(consoleErrors.filter((e) => !/Failed to load resource: .*status of 404/.test(e))).toEqual([]);
  });
});

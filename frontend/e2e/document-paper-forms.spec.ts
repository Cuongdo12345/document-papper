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
    await expect(paper.getByText("Kiểm tra tình trạng hư hỏng của trang thiết bị")).toBeVisible();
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
    await expect(paper.getByText("Hôm nay,", { exact: false })).toContainText("tại khoa PW gồm:");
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
    await expect(page.getByTestId("document-paper").getByText("Hôm nay,", { exact: false })).toContainText("tại phòng hàng loạt gồm:");
    await expect(page.getByTestId("document-paper").getByText("- Bà Hồ Thị Thu Lan - đại diện khoa PW")).toBeVisible();
    // Biên bản 1 đã nhập địa điểm "khoa PW" ở bước 2: chỉ điền chỗ trống nên địa điểm KHÔNG bị ghi đè.
    await page.goto(`/app/documents/${ids[0]}`);
    await expect(page.getByTestId("document-paper").getByText("Hôm nay,", { exact: false })).toContainText("tại khoa PW gồm:");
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
    // FE-62: "Biên bản" là tab ở cột phải (trước đây là khối riêng có tiêu đề "Biên bản liên quan").
    await page.getByRole("tab", { name: /^Biên bản/ }).click();
    await expect(page.getByText("Chưa có biên bản nào tham chiếu tới đề xuất này.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Lập biên bản" })).toHaveCount(0);

    // Giấy thay mực: có nút; modal điền sẵn thiết bị từ giấy đề xuất và người đang đăng nhập.
    await page.goto(`/app/documents/${inkId}`);
    await page.getByRole("button", { name: "Lập biên bản" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Tiêu đề")).toHaveValue("Biên bản xác nhận tình trạng thiết bị");
    await expect(dialog.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy in ${tag}`);
    // DEV-134: người kiểm tra mặc định + địa điểm (tên viết tắt khoa của giấy đề xuất) điền sẵn, không phải gõ tay.
    // DEV-141: biên bản của khoa luôn có sẵn dòng đại diện (khoa chưa nhập tên → để trống gõ tên), rồi mới đến người kiểm tra.
    await expect(dialog.getByLabel("Họ tên người 1")).toHaveValue("");
    await expect(dialog.getByLabel("Chức danh người 1")).toHaveValue(`đại diện khoa MG-${suffix}`);
    await expect(dialog.getByLabel("Họ tên người 2")).toHaveValue("Đỗ Mạnh Cường");
    await expect(dialog.getByLabel("Danh xưng người 2")).toHaveValue("Ông");
    await expect(dialog.getByLabel("Chức danh người 2")).toHaveValue("nhân viên phòng KHTH - VTTBYT");
    await expect(dialog.getByTestId("paper-subtitle-rule")).toBeVisible(); // gạch ngắn dưới tiêu đề phụ, đúng mẫu
    await expect(dialog.getByLabel("Địa điểm lập biên bản")).toHaveValue(`Khoa MG-${suffix}`);
    await dialog.getByLabel("Kết quả kiểm tra").fill("Hết mực, cần thay hộp mực mới");
    await dialog.getByRole("button", { name: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị" }).click();
    await page.screenshot({ path: testInfo.outputPath("09-lap-bien-ban.png"), fullPage: true });
    await dialog.getByRole("button", { name: "Lập biên bản", exact: true }).click();

    // Chuyển tới biên bản vừa lập: bản giấy đúng nội dung đã nhập.
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(inkId));
    const paper = page.getByTestId("document-paper");
    await expect(paper.getByText("Kiểm tra tình trạng hư hỏng của trang thiết bị")).toBeVisible();
    await expect(paper.getByText("Hôm nay,", { exact: false })).toContainText(`tại Khoa MG-${suffix} gồm:`);
    await expect(
      paper.getByText("- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:"),
    ).toBeVisible();
    await expect(paper.getByText(`- Máy in ${tag}`)).toBeVisible();
    await expect(paper.getByText("Kết quả kiểm tra: Hết mực, cần thay hộp mực mới")).toBeVisible();
    await expect(paper.getByText("Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị")).toBeVisible();
    await paper.screenshot({ path: testInfo.outputPath("10-bien-ban-vua-lap.png") });

    // Quay lại giấy đề xuất: biên bản hiện trong danh sách, nút lập biên bản ẩn (mỗi đề xuất 1 biên bản).
    // FE-62: trang biên bản có nút về thẳng giấy đề xuất mà nó tham chiếu (cả liên kết ở thẻ tóm tắt).
    const backLink = page.getByRole("link", { name: "Về giấy đề xuất" });
    await expect(backLink).toHaveAttribute("href", `/app/documents/${inkId}`);
    await backLink.click();
    await expect(page).toHaveURL(new RegExp(`/app/documents/${inkId}$`));
    await page.getByRole("tab", { name: /^Biên bản/ }).click(); // FE-62: "Biên bản" là tab ở cột phải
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
    expect(meta.location).toBe(`Khoa MG-${suffix}`);
    expect(meta.participants).toEqual([{ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" }]);
    expect(meta.inspectionResult).toBe("Drum 35A"); // dữ liệu có sẵn không bị đụng tới
  });

  test("DEV-135/FE-55: 2 loại biên bản — nhập người đại diện ở trang Khoa/phòng; biên bản của khoa tự có dòng đại diện, biên bản KHTH thì không (DEV-141: cả hai đều không có dòng người sử dụng)", async ({ page, request }, testInfo) => {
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
    await expect(dialog.getByText("Họ và tên người sử dụng", { exact: false })).toHaveCount(0); // DEV-141: mẫu khoa không có dòng này
    await dialog.getByLabel("Kết quả kiểm tra").fill("Hỏng ổ cứng");
    await dialog.getByRole("button", { name: "Lập biên bản", exact: true }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(inkId));
    const paper = page.getByTestId("document-paper");
    await expect(paper.getByText(`- Bà Mai Nhã Uyên - đại diện phòng DD-${suffix}`)).toBeVisible();
    await expect(paper.getByText("Họ và tên người sử dụng", { exact: false })).toHaveCount(0);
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
    await expect(paper.getByText("Hôm nay,", { exact: false })).toContainText("tại phòng gõ trực tiếp gồm:");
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

    // FE-62: tài liệu có bản giấy thì mặc định mở tab "Bản giấy"; chuyển sang tab "Nội dung" để kiểm khối dữ liệu.
    await page.getByRole("tab", { name: "Nội dung" }).click();
    const content = page.locator("#doc-content");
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
    // DEV-139/FE-56: mặc định là "Bản giấy"; test này kiểm form cũ nên chuyển sang "Biểu mẫu".
    await page.getByRole("tab", { name: "Biểu mẫu" }).click();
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
    // FE-62: tài liệu có bản giấy thì mặc định mở tab "Bản giấy"; chuyển sang tab "Nội dung" để kiểm khối dữ liệu.
    await page.getByRole("tab", { name: "Nội dung" }).click();
    const content = page.locator("#doc-content");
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

    // 404 DỰ KIẾN với backend cũ (trước DEV-154): trang chi tiết hỏi workflow của tài liệu chưa gửi duyệt
    // (`GET /api/workflows/document/:id` → 404 "chưa được submit workflow nào"); từ DEV-154 trả 200 `data: null` nên
    // không còn 404 này, bộ lọc giữ lại vô hại. Mọi lỗi HTTP khác vẫn làm test đỏ.
    const isExpectedWorkflow404 = (r: string) => /^404 GET .*\/api\/workflows\/document\/[a-f0-9]{24}$/.test(r);
    expect(failedRequests.filter((r) => !isExpectedWorkflow404(r))).toEqual([]);
    expect(consoleErrors.filter((e) => !/Failed to load resource: .*status of 404/.test(e))).toEqual([]);
  });

  test("DEV-139/FE-56: tạo giấy đề xuất bằng cách gõ trên bản giấy — ngày giấy, nhắc loại giấy, sửa chữa không cần tài sản, đã ký hoàn tất", async ({ page, request }, testInfo) => {
    const tag = `BG${suffix}`;
    const getDoc = async (id: string) => {
      const res = await request.get(`${API}/documents/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).data as { documentCode: string; createdAt: string; workflowStatus: string; subType: string; relatedAsset?: string; meta: Record<string, any> };
    };

    await page.goto("/app/documents/create");
    await expect(page.getByRole("tab", { name: "Bản giấy" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Chọn khoa/phòng để hiện tờ giấy.")).toBeVisible();
    await page.getByLabel("Khoa/Phòng", { exact: true }).selectOption(departmentId);

    // 1) Tờ giấy thay mực hiện đúng tiêu đề, đơn vị theo khoa; chọn ngày cũ → ngày trên giấy đổi theo.
    const paper = page.getByTestId("document-paper");
    await expect(paper.getByText("GIẤY ĐỀ XUẤT THAY MỰC", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Đơn vị báo (in trong câu dẫn)")).toHaveValue(`Khoa MG-${suffix}`);
    await page.getByLabel("Ngày giấy").fill("2026-09-29");
    await expect(paper.getByText("ngày 29 tháng 09 năm 2026")).toBeVisible();
    // Ngày tương lai không chọn được (chặn ở ô ngày + không dựng giấy).
    await page.getByLabel("Ngày giấy").fill("2999-01-01");
    await expect(page.getByText("Chọn ngày giấy hợp lệ (không ở tương lai) để hiện tờ giấy.")).toBeVisible();
    await page.getByLabel("Ngày giấy").fill("2026-09-29");
    await expect(paper.getByText("ngày 29 tháng 09 năm 2026")).toBeVisible();

    // 2) Gõ "Mực sạc" nhưng chọn loại giấy dự trù → nhắc (chỉ nhắc), bấm đổi → quay lại giấy thay mực.
    await page.getByLabel("Loại giấy").selectOption("PROPOSE_PROCUREMENT");
    await expect(paper.getByText("GIẤY ĐỀ XUẤT DỰ TRÙ", { exact: true })).toBeVisible();
    await page.getByLabel("Tên thiết bị dòng 1").fill(`Máy in ${tag}`);
    await page.getByLabel("Ghi chú dòng 1").fill("Mực sạc – phòng PW");
    const hints = page.getByTestId("paper-hints");
    await expect(hints).toContainText("Nội dung giống giấy đề xuất thay mực");
    await page.screenshot({ path: testInfo.outputPath("12-nhac-loai-giay.png"), fullPage: true });
    await hints.getByRole("button", { name: /Đổi sang “Giấy đề xuất thay mực”/ }).click();
    await expect(page.getByLabel("Loại giấy")).toHaveValue("PROPOSE_INK");
    await expect(paper.getByText("GIẤY ĐỀ XUẤT THAY MỰC", { exact: true })).toBeVisible();
    await expect(page.getByTestId("paper-hints")).toHaveCount(0); // sạc mực đúng loại giấy: hết nhắc
    await page.getByLabel("Số lượng dòng 1").fill("2");
    await page.getByLabel("Tình trạng dòng 1").fill("Mực sạc – phòng PW");

    // 3) Lưu giấy → sang trang chi tiết; dữ liệu đúng ngày giấy, mã giấy theo năm của ngày, đang chờ duyệt.
    await page.getByRole("button", { name: "Lưu giấy" }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname));
    const inkId = page.url().split("/").pop()!;
    const ink = await getDoc(inkId);
    expect(ink.createdAt.slice(0, 10)).toBe("2026-09-29");
    expect(ink.documentCode).toMatch(/-2026-\d{4}$/);
    expect(ink.workflowStatus).toBe("pending");
    expect(ink.meta.items).toEqual([expect.objectContaining({ deviceName: `Máy in ${tag}`, quantity: 2, note: "Mực sạc – phòng PW" })]);
    await expect(page.getByTestId("document-paper").getByText("ngày 29 tháng 09 năm 2026")).toBeVisible();

    // 4) Nhập lại đúng giấy đó → nhắc trùng; linh kiện máy in → nhắc giấy thay mực cùng ngày + biên bản.
    await page.goto("/app/documents/create");
    await page.getByLabel("Khoa/Phòng", { exact: true }).selectOption(departmentId);
    await page.getByLabel("Ngày giấy").fill("2026-09-29");
    await page.getByLabel("Tên thiết bị dòng 1").fill(`Máy in ${tag}`);
    await page.getByLabel("Tình trạng dòng 1").fill("Thay linh kiện – phòng PW");
    await expect(page.getByTestId("paper-hints")).toContainText("Linh kiện máy in");
    await expect(page.getByTestId("paper-hints")).toContainText("trùng tên thiết bị");
    await expect(page.getByTestId("paper-hints")).toContainText("Khoa này đã có giấy đề xuất thay mực cùng ngày");

    // 5) Giấy sửa chữa KHÔNG chọn tài sản vẫn lưu được; "Đã ký, hoàn tất" (ADMIN) → trạng thái completed.
    await page.getByLabel("Loại giấy").selectOption("PROPOSE_REPAIR");
    await expect(paper.getByText("GIẤY BÁO SỬA CHỮA THIẾT BỊ", { exact: true })).toBeVisible();
    await expect(page.getByText("Tài sản liên quan (không bắt buộc)")).toBeVisible();
    await page.getByLabel("Tên thiết bị dòng 1").fill(`Sửa điện thoại bàn ${tag}`);
    await page.getByLabel("Tình trạng dòng 1").fill("Mất tiếng");
    await page.getByLabel("Ngày giấy").fill("2026-08-15");
    await page.getByLabel(/Đã ký, hoàn tất/).check();
    await page.getByRole("button", { name: "Lưu giấy" }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(inkId));
    const repair = await getDoc(page.url().split("/").pop()!);
    expect(repair.subType).toBe("PROPOSE_REPAIR");
    expect(repair.relatedAsset).toBeUndefined();
    expect(repair.workflowStatus).toBe("completed");
    expect(repair.createdAt.slice(0, 10)).toBe("2026-08-15");

    // 6) Lập biên bản bằng bản giấy từ giấy thay mực: thiết bị + người kiểm tra + địa điểm điền sẵn; gõ kết quả rồi lưu.
    await page.goto(`/app/documents/${inkId}`);
    await page.getByRole("button", { name: "Lập biên bản" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("tab", { name: "Bản giấy" })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByTestId("document-paper").getByText("BIÊN BẢN", { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy in ${tag}`);
    await expect(dialog.getByLabel("Họ tên người 2")).toHaveValue("Đỗ Mạnh Cường");
    await expect(dialog.getByLabel("Địa điểm lập biên bản")).toHaveValue(`Khoa MG-${suffix}`);
    await dialog.getByLabel("Ngày giấy").fill("2026-09-30");
    await expect(dialog.getByTestId("document-paper").getByText("ngày 30 tháng 09 năm 2026")).toBeVisible();
    await expect(dialog.getByLabel("Họ tên người 2")).toHaveValue("Đỗ Mạnh Cường"); // đổi ngày không mất chữ đã điền
    await dialog.getByLabel("Kết quả kiểm tra").fill("Hết mực, cần thay hộp mực mới");
    await dialog.getByRole("button", { name: "Lập biên bản", exact: true }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(inkId));
    const report = await getDoc(page.url().split("/").pop()!);
    expect(report.subType).toBe("CONFIRM_STATUS");
    expect(report.createdAt.slice(0, 10)).toBe("2026-09-30");
    expect(report.meta.inspectionResult).toBe("Hết mực, cần thay hộp mực mới");
    expect(report.meta.location).toBe(`Khoa MG-${suffix}`);
    await expect(page.getByTestId("document-paper").getByText("Kết quả kiểm tra: Hết mực, cần thay hộp mực mới")).toBeVisible();
    await page.getByTestId("document-paper").screenshot({ path: testInfo.outputPath("13-bien-ban-tu-ban-giay.png") });
  });

  test("DEV-140/FE-57: lập luôn biên bản ngay ở màn tạo giấy đề xuất (giấy + biên bản lưu cùng lúc, biên bản theo thiết bị đang gõ)", async ({ page, request }, testInfo) => {
    const tag = `LL${suffix}`;
    const getJson = async (path: string) => {
      const res = await request.get(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).data;
    };

    await page.goto("/app/documents/create");
    await page.getByLabel("Khoa/Phòng", { exact: true }).selectOption(departmentId);
    const proposalPaper = page.getByTestId("document-paper").first();
    await expect(proposalPaper.getByText("GIẤY ĐỀ XUẤT THAY MỰC", { exact: true })).toBeVisible();

    // Giấy dự trù: không có biên bản đi kèm → không có ô "Lập luôn".
    await page.getByLabel("Loại giấy").selectOption("PROPOSE_PROCUREMENT");
    await expect(page.getByTestId("inline-report-section")).toHaveCount(0);
    await page.getByLabel("Loại giấy").selectOption("PROPOSE_INK");

    // Chưa tích: chưa hiện tờ biên bản.
    await page.getByLabel("Ngày giấy").fill("2026-09-20");
    await page.getByLabel("Tên thiết bị dòng 1").fill(`Máy in ${tag} A`);
    await page.getByLabel("Tình trạng dòng 1").fill("Thay linh kiện – phòng PW");
    const section = page.getByTestId("inline-report-section");
    await expect(section).toBeVisible();
    await expect(page.getByTestId("inline-report-paper")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Lưu giấy", exact: true })).toBeVisible();

    // Tích "Lập luôn": tờ biên bản hiện ngay bên dưới, thiết bị + người kiểm tra + địa điểm điền sẵn.
    await section.getByLabel(/Lập luôn biên bản xác nhận tình trạng thiết bị/).check();
    const report = page.getByTestId("inline-report-paper");
    await expect(report.getByTestId("document-paper").getByText("BIÊN BẢN", { exact: true })).toBeVisible();
    await expect(report.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy in ${tag} A`);
    await expect(report.getByLabel("Chức danh người 1")).toHaveValue(`đại diện khoa MG-${suffix}`); // DEV-141: dòng đại diện luôn có sẵn
    await expect(report.getByLabel("Họ tên người 2")).toHaveValue("Đỗ Mạnh Cường");
    await expect(report.getByLabel("Địa điểm lập biên bản")).toHaveValue(`Khoa MG-${suffix}`);
    await expect(report.getByTestId("document-paper").getByText("ngày 20 tháng 09 năm 2026")).toBeVisible();
    await expect(page.getByRole("button", { name: "Lưu giấy và biên bản" })).toBeVisible();

    // Sửa tên thiết bị ở giấy đề xuất → biên bản đổi theo (chưa sửa tay ô thiết bị của biên bản).
    await page.getByLabel("Tên thiết bị dòng 1").fill(`Máy in ${tag} B`);
    await expect(report.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy in ${tag} B`);
    // Gõ kết quả kiểm tra, rồi đổi ngày: chữ đã gõ không mất.
    await report.getByLabel("Kết quả kiểm tra").fill("Hỏng trống từ, cần thay");
    await page.getByLabel("Ngày giấy").fill("2026-09-21");
    await expect(report.getByTestId("document-paper").getByText("ngày 21 tháng 09 năm 2026")).toBeVisible();
    await expect(report.getByLabel("Kết quả kiểm tra")).toHaveValue("Hỏng trống từ, cần thay");
    await section.screenshot({ path: testInfo.outputPath("14-lap-luon-bien-ban.png") });

    // Lưu: giấy đề xuất + biên bản cùng lúc, cùng ngày; biên bản trỏ đúng về giấy đề xuất.
    await page.getByRole("button", { name: "Lưu giấy và biên bản" }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname));
    const proposalId = page.url().split("/").pop()!;
    const proposal = await getJson(`/documents/${proposalId}`);
    expect(proposal.createdAt.slice(0, 10)).toBe("2026-09-21");
    expect(proposal.meta.items).toEqual([expect.objectContaining({ deviceName: `Máy in ${tag} B` })]);
    const related = await getJson(`/documents/${proposalId}/reports`);
    expect(related.totalReports).toBe(1);
    const saved = related.reports[0];
    expect(saved.subType).toBe("CONFIRM_STATUS");
    expect(saved.title).toBe("Biên bản xác nhận tình trạng thiết bị");
    expect(saved.createdAt.slice(0, 10)).toBe("2026-09-21");
    expect(saved.meta.inspectionResult).toBe("Hỏng trống từ, cần thay");
    expect(saved.meta.inspectedDevices).toEqual([`Máy in ${tag} B`]);
    expect(saved.meta.location).toBe(`Khoa MG-${suffix}`);
    await page.getByRole("tab", { name: /^Biên bản/ }).click(); // FE-62: "Biên bản" là tab ở cột phải
    await expect(page.getByRole("button", { name: /Biên bản xác nhận tình trạng thiết bị/ })).toBeVisible();

    // Giấy sửa chữa: biên bản kiểm tra hư hỏng; thiết bị bị lỗi nhập ở biên bản → KHÔNG lưu gì (kiểm trước khi lưu giấy).
    await page.goto("/app/documents/create");
    await page.getByLabel("Khoa/Phòng", { exact: true }).selectOption(departmentId);
    await page.getByLabel("Loại giấy").selectOption("PROPOSE_REPAIR");
    await page.getByLabel("Tên thiết bị dòng 1").fill(`Máy vi tính ${tag}`);
    await page.getByLabel("Tình trạng dòng 1").fill("Thay RAM");
    await page.getByTestId("inline-report-section").getByLabel(/Lập luôn biên bản kiểm tra tình trạng hư hỏng/).check();
    const repairReport = page.getByTestId("inline-report-paper");
    await expect(repairReport.getByLabel("Thiết bị kiểm tra 1")).toHaveValue(`Máy vi tính ${tag}`);
    await repairReport.getByLabel("Họ tên người 1").fill("");
    await repairReport.getByLabel("Chức danh người 1").fill("nhân viên");
    let createCalls = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/documents/proposal")) createCalls += 1;
    });
    await page.getByRole("button", { name: "Lưu giấy và biên bản" }).click();
    await expect(page.getByRole("alert")).toContainText("Biên bản: Người 1: nhập họ tên");
    await expect(page).toHaveURL(/\/app\/documents\/create$/);
    expect(createCalls).toBe(0); // lỗi nhập ở biên bản chặn trước khi lưu, không lưu giấy đề xuất nửa chừng
    // Sửa lại đủ họ tên → lưu được cả hai.
    await repairReport.getByLabel("Họ tên người 1").fill("Đỗ Mạnh Cường");
    await page.getByRole("button", { name: "Lưu giấy và biên bản" }).click();
    await page.waitForURL((url) => /\/app\/documents\/[a-f0-9]{24}$/.test(url.pathname) && !url.pathname.endsWith(proposalId));
    const repairId = page.url().split("/").pop()!;
    const repairReports = await getJson(`/documents/${repairId}/reports`);
    expect(repairReports.totalReports).toBe(1);
    expect(repairReports.reports[0].subType).toBe("CHECK_DAMAGE");
    expect(createCalls).toBe(2); // 1 lưu giấy đề xuất + 1 lưu biên bản
  });
});

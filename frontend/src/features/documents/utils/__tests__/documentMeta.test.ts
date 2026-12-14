import { describe, expect, it } from "vitest";
import {
  DEFAULT_REPORT_INSPECTOR,
  REMEDY_SUGGESTIONS,
  REPORT_DEFAULT_TITLE,
  REPORT_SUBTYPE_FOR_PROPOSAL,
  currentUserAsParticipant,
  formValuesToMeta,
  getMetaShape,
  getProposalRows,
  isDepartmentReport,
  metaToFormValues,
  reportDefaultsFromProposal,
  reportLocationFromDepartment,
  reportRepresentativeFromDepartment,
} from "../documentMeta";

describe("documentMeta — getMetaShape (FE-48: 2 khuôn giấy)", () => {
  it("3 loại giấy đề xuất → proposal, 2 loại biên bản → report, MANUAL → raw", () => {
    expect(getMetaShape("PROPOSE_REPAIR")).toBe("proposal");
    expect(getMetaShape("PROPOSE_INK")).toBe("proposal");
    expect(getMetaShape("PROPOSE_PROCUREMENT")).toBe("proposal");
    expect(getMetaShape("CHECK_DAMAGE")).toBe("report");
    expect(getMetaShape("CONFIRM_STATUS")).toBe("report");
    expect(getMetaShape("MANUAL")).toBe("raw");
  });
});

describe("documentMeta — getProposalRows (đọc mọi dạng đã có trong DB)", () => {
  it("dạng items (46/47 giấy sửa chữa trong DB dev là dạng này, từ Excel)", () => {
    expect(
      getProposalRows({ items: [{ deviceName: "Máy in", quantity: 2, unitPrice: 100, totalPrice: 200, note: "Kẹt giấy" }], totalAmount: 200 }),
    ).toEqual([{ name: "Máy in", quantity: 2, note: "Kẹt giấy", unitPrice: 100, totalPrice: 200 }]);
  });

  it("dạng cũ {issue}: thành 1 dòng, tình trạng = issue, tên để người sửa điền", () => {
    expect(getProposalRows({ issue: "Không lên nguồn" })).toEqual([
      { name: "", quantity: 1, note: "Không lên nguồn", unitPrice: 0, totalPrice: 0 },
    ]);
  });

  it("dạng cũ {printerModel, quantity, unitPrice} của giấy thay mực", () => {
    expect(getProposalRows({ printerModel: "Canon 2900", quantity: 2, unitPrice: 50 })).toEqual([
      { name: "Canon 2900", quantity: 2, note: "", unitPrice: 50, totalPrice: 100 },
    ]);
  });
});

describe("documentMeta — formValuesToMeta", () => {
  it("giấy sửa chữa → bảng thiết bị; đơn giá bỏ trống (NaN) tính là 0; ghi chú rỗng không lưu", () => {
    const result = formValuesToMeta("PROPOSE_REPAIR", {
      reportingUnit: "  Bộ phận công nghệ thông tin ",
      items: [
        { name: "Máy tính", quantity: 1, unitPrice: Number.NaN, note: "Hỏng nguồn" },
        { name: "Màn hình", quantity: 2, unitPrice: 0, note: "  " },
      ],
    });
    expect(result).toEqual({
      reportingUnit: "Bộ phận công nghệ thông tin",
      items: [
        { deviceName: "Máy tính", quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hỏng nguồn" },
        { deviceName: "Màn hình", quantity: 2, unitPrice: 0, totalPrice: 0 },
      ],
      totalAmount: 0,
    });
  });

  it("giấy thay mực: giữ cấu trúc cũ (deviceName/unitPrice/totalPrice/totalAmount) cho Dashboard/Excel", () => {
    const result = formValuesToMeta("PROPOSE_INK", {
      items: [
        { name: "Máy in", quantity: 2, unitPrice: 100000, note: "Hết mực" },
        { name: "Mực scan", quantity: 1, unitPrice: 50000 },
      ],
    });
    expect(result).toEqual({
      items: [
        { deviceName: "Máy in", quantity: 2, unitPrice: 100000, totalPrice: 200000, note: "Hết mực" },
        { deviceName: "Mực scan", quantity: 1, unitPrice: 50000, totalPrice: 50000 },
      ],
      totalAmount: 250000,
    });
  });

  it("sửa giấy dạng cũ {issue}: bỏ khoá cũ, chuyển sang items, GIỮ khoá lạ khác", () => {
    const result = formValuesToMeta(
      "PROPOSE_REPAIR",
      { reportingUnit: "", items: [{ name: "Máy tính Dell", quantity: 1, unitPrice: 0, note: "Không lên nguồn" }] },
      { issue: "Không lên nguồn", customFlag: true },
    );
    expect(result).toEqual({
      customFlag: true,
      items: [{ deviceName: "Máy tính Dell", quantity: 1, unitPrice: 0, totalPrice: 0, note: "Không lên nguồn" }],
      totalAmount: 0,
    });
  });

  it("biên bản: lưu trường mới theo mẫu giấy, bỏ người tham gia không có tên, giữ inspectionResult/items/totalAmount", () => {
    const result = formValuesToMeta("CHECK_DAMAGE", {
      location: "phòng TCKT",
      participants: [
        { salutation: "Bà", fullName: "Nguyễn Thị Nữ Thúy", position: "phòng TCKT" },
        { salutation: "Ông", fullName: "  ", position: "" },
      ],
      inspectedDevices: [{ name: "Máy tính" }, { name: "" }],
      inspectionResult: "Hỏng mainboard",
      remedy: "Đề xuất liên hệ công ty",
      items: [{ name: "Mainboard", quantity: 1, unitPrice: 1500000 }],
    });
    expect(result).toEqual({
      location: "phòng TCKT",
      participants: [{ salutation: "Bà", fullName: "Nguyễn Thị Nữ Thúy", position: "phòng TCKT" }],
      inspectedDevices: ["Máy tính"],
      remedy: "Đề xuất liên hệ công ty",
      inspectionResult: "Hỏng mainboard",
      items: [{ description: "Mainboard", quantity: 1, unitPrice: 1500000, totalPrice: 1500000 }],
      totalAmount: 1500000,
    });
  });

  it("🔒 sửa biên bản KHÔNG làm mất `repairResult` (quyết định sửa xong/thanh lý tài sản khi duyệt)", () => {
    const result = formValuesToMeta(
      "CHECK_DAMAGE",
      { inspectionResult: "Không sửa được", items: [], participants: [], inspectedDevices: [] },
      { repairResult: "UNREPAIRABLE", inspectionResult: "cũ", location: "cũ", items: [{ description: "x" }], totalAmount: 5 },
    );
    expect(result).toEqual({ repairResult: "UNREPAIRABLE", inspectionResult: "Không sửa được", items: [], totalAmount: 0 });
  });

  it("MANUAL (raw fallback) -> parse JSON hợp lệ", () => {
    expect(formValuesToMeta("MANUAL", { rawMetaJson: '{"note":"hướng dẫn sử dụng"}' })).toEqual({
      note: "hướng dẫn sử dụng",
    });
  });

  it("MANUAL (raw fallback) -> JSON không hợp lệ vẫn không throw, giữ nguyên chuỗi", () => {
    expect(formValuesToMeta("MANUAL", { rawMetaJson: "{invalid" })).toEqual({ raw: "{invalid" });
  });
});

describe("documentMeta — formValuesToMeta giữ tiền đã lưu (DEV-150, F3-01)", () => {
  // Giấy lập từ bảng kê: 3 × 66.667 nhưng thành tiền lưu 200.000, tổng giấy 200.000 (DEV-138: số đã lưu là chuẩn).
  const stored = {
    items: [{ deviceName: "Ổ cứng", quantity: 3, unitPrice: 66667, totalPrice: 200000 }],
    totalAmount: 200000,
  };

  it("sửa giấy mà không đổi dòng hàng → giữ nguyên thành tiền và tổng đã lưu, không tính lại SL × đơn giá", () => {
    const values = metaToFormValues("PROPOSE_PROCUREMENT", stored);
    expect(formValuesToMeta("PROPOSE_PROCUREMENT", values, stored)).toEqual(stored);
  });

  it("giấy lưu thành tiền 0 dù đơn giá > 0 (PR-PTCHC-2026-0050) vẫn giữ 0", () => {
    const zero = { items: [{ deviceName: "Chuyển máy", quantity: 1, unitPrice: 500000, totalPrice: 0 }], totalAmount: 0 };
    expect(formValuesToMeta("PROPOSE_REPAIR", metaToFormValues("PROPOSE_REPAIR", zero), zero)).toEqual(zero);
  });

  it("đổi số lượng của dòng đó thì tính lại như cũ; dòng khác không đổi vẫn giữ tiền đã lưu", () => {
    const two = {
      items: [
        { deviceName: "Ổ cứng", quantity: 3, unitPrice: 66667, totalPrice: 200000 },
        { deviceName: "RAM", quantity: 2, unitPrice: 100, totalPrice: 200 },
      ],
      totalAmount: 200200,
    };
    const values = metaToFormValues("PROPOSE_PROCUREMENT", two);
    values.items![0].quantity = 4;
    const result = formValuesToMeta("PROPOSE_PROCUREMENT", values, two) as { items: { totalPrice: number }[]; totalAmount: number };
    expect(result.items.map((i) => i.totalPrice)).toEqual([266668, 200]);
    expect(result.totalAmount).toBe(266868);
  });

  it("thêm hoặc xoá dòng → tổng cộng lại từ các dòng, không dùng tổng cũ", () => {
    const values = metaToFormValues("PROPOSE_PROCUREMENT", stored);
    values.items = [...values.items!, { name: "Cáp", quantity: 2, unitPrice: 50, note: "" }];
    const added = formValuesToMeta("PROPOSE_PROCUREMENT", values, stored) as { totalAmount: number };
    expect(added.totalAmount).toBe(200100);
    const removed = formValuesToMeta("PROPOSE_PROCUREMENT", { ...values, items: [] }, stored) as { totalAmount: number };
    expect(removed.totalAmount).toBe(0);
  });

  it("biên bản: linh kiện không đổi giữ tiền đã lưu", () => {
    const report = { inspectionResult: "x", items: [{ description: "Drum", quantity: 3, unitPrice: 66667, totalPrice: 200000 }], totalAmount: 200000 };
    const result = formValuesToMeta("CONFIRM_STATUS", metaToFormValues("CONFIRM_STATUS", report), report) as { items: unknown[]; totalAmount: number };
    expect(result.items).toEqual(report.items);
    expect(result.totalAmount).toBe(200000);
  });

  it("lập giấy mới (không có meta cũ) vẫn tính SL × đơn giá", () => {
    const result = formValuesToMeta("PROPOSE_REPAIR", { items: [{ name: "Máy in", quantity: 2, unitPrice: 100, note: "" }] }) as { totalAmount: number };
    expect(result.totalAmount).toBe(200);
  });
});

describe("documentMeta — metaToFormValues (round-trip với dữ liệu thật)", () => {
  it("🔒 giấy sửa chữa dạng items (từ Excel) mở form sửa KHÔNG mất bảng thiết bị (lỗi trước FE-48)", () => {
    const meta = {
      items: [{ deviceName: "Máy in Canon LBP2900", quantity: 1, unitPrice: 500000, totalPrice: 500000, note: "Hỏng trục cuốn giấy" }],
      totalAmount: 500000,
    };
    const values = metaToFormValues("PROPOSE_REPAIR", meta);
    expect(values.items).toEqual([{ name: "Máy in Canon LBP2900", quantity: 1, unitPrice: 500000, note: "Hỏng trục cuốn giấy" }]);
    expect(formValuesToMeta("PROPOSE_REPAIR", values, meta)).toEqual({
      items: [{ deviceName: "Máy in Canon LBP2900", quantity: 1, unitPrice: 500000, totalPrice: 500000, note: "Hỏng trục cuốn giấy" }],
      totalAmount: 500000,
    });
  });

  it("biên bản cũ từ Excel: đọc linh kiện; trường mới để trống", () => {
    const meta = {
      inspectionResult: "Drum 35A, Trục sạc",
      items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }],
      totalAmount: 220000,
    };
    expect(metaToFormValues("CONFIRM_STATUS", meta)).toEqual({
      location: "",
      participants: [],
      inspectedDevices: [],
      inspectionResult: "Drum 35A, Trục sạc",
      remedy: "",
      deviceUser: "",
      items: [{ name: "Drum 35A", quantity: 1, unitPrice: 220000, note: "" }],
    });
  });

  it("giấy đề xuất không có dòng nào → 1 dòng trống để luôn có hàng nhập liệu", () => {
    expect(metaToFormValues("PROPOSE_PROCUREMENT", { items: [], totalAmount: 0 })).toEqual({
      reportingUnit: "",
      items: [{ name: "", quantity: 1, unitPrice: 0, note: "" }],
    });
  });
});

describe("documentMeta — điền nhanh (FE-49)", () => {
  it("currentUserAsParticipant: tên người dùng + chức danh theo khoa; KHÔNG đoán danh xưng Ông/Bà", () => {
    expect(currentUserAsParticipant({ fullName: "Đỗ Mạnh Cường", department: { name: "Phòng KHTH - VTTBYT" } })).toEqual({
      salutation: "",
      fullName: "Đỗ Mạnh Cường",
      position: "nhân viên Phòng KHTH - VTTBYT",
    });
  });

  it("currentUserAsParticipant: thiếu khoa → chức danh để trống; thiếu user → rỗng, không throw", () => {
    expect(currentUserAsParticipant({ fullName: "A" })).toEqual({ salutation: "", fullName: "A", position: "" });
    expect(currentUserAsParticipant(undefined)).toEqual({ salutation: "", fullName: "", position: "" });
  });

  it("REMEDY_SUGGESTIONS có câu của mẫu giấy thật", () => {
    expect(REMEDY_SUGGESTIONS).toContain("Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị");
  });

  it("người tham gia không có tên bị bỏ khi lưu (không lưu dòng rỗng do bấm 'Thêm tôi' rồi quên điền)", () => {
    const meta = formValuesToMeta("CONFIRM_STATUS", {
      participants: [{ salutation: "", fullName: "", position: "nhân viên Phòng X" }],
      inspectionResult: "x",
      items: [],
    });
    expect(meta.participants).toBeUndefined();
  });
});

describe("documentMeta — lập biên bản từ giấy đề xuất (DEV-127/FE-50)", () => {
  it("chỉ giấy sửa chữa và thay mực lập được biên bản, đúng cặp loại với backend; giấy mua sắm không có", () => {
    expect(REPORT_SUBTYPE_FOR_PROPOSAL.PROPOSE_REPAIR).toBe("CHECK_DAMAGE");
    expect(REPORT_SUBTYPE_FOR_PROPOSAL.PROPOSE_INK).toBe("CONFIRM_STATUS");
    expect(REPORT_SUBTYPE_FOR_PROPOSAL.PROPOSE_PROCUREMENT).toBeUndefined();
    expect(REPORT_DEFAULT_TITLE.CHECK_DAMAGE).toBe("Biên bản kiểm tra tình trạng hư hỏng");
    expect(REPORT_DEFAULT_TITLE.CONFIRM_STATUS).toBe("Biên bản xác nhận tình trạng thiết bị");
  });

  it("điền sẵn (DEV-134): thiết bị từ giấy đề xuất, người kiểm tra mặc định, địa điểm theo khoa/phòng; kết quả/hướng khắc phục để trống", () => {
    const defaults = reportDefaultsFromProposal(
      { items: [{ deviceName: "Máy in HP 107a", quantity: 2 }, { deviceName: "  Máy quét  ", quantity: 1 }] },
      { name: "Phòng Tài Chính Kế Toán", shortName: "Phòng TCKT" },
    );
    expect(defaults.inspectedDevices).toEqual([{ name: "Máy in HP 107a" }, { name: "Máy quét" }]);
    expect(defaults.participants).toEqual([
      { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" },
    ]);
    expect(defaults.location).toBe("Phòng TCKT");
    expect(defaults.inspectionResult).toBe("");
    expect(defaults.remedy).toBe("");
    expect(defaults.items).toEqual([]);
  });

  it("giấy đề xuất dạng cũ {issue} (không có tên thiết bị) → không điền dòng thiết bị rỗng; thiếu khoa → địa điểm rỗng", () => {
    const defaults = reportDefaultsFromProposal({ issue: "Không lên nguồn" }, undefined);
    expect(defaults.inspectedDevices).toEqual([]);
    expect(defaults.location).toBe("");
    expect(defaults.participants?.[0]?.fullName).toBe("Đỗ Mạnh Cường");
  });

  it("DEFAULT_REPORT_INSPECTOR: mỗi lần điền sẵn là bản sao mới (sửa form không làm đổi hằng số)", () => {
    const a = reportDefaultsFromProposal({}, undefined);
    a.participants![0].fullName = "Người khác";
    expect(DEFAULT_REPORT_INSPECTOR.fullName).toBe("Đỗ Mạnh Cường");
    expect(reportDefaultsFromProposal({}, undefined).participants![0].fullName).toBe("Đỗ Mạnh Cường");
  });

  it("reportLocationFromDepartment: giống backend — giữ nguyên chữ hoa Phòng/Khoa/Bộ phận, giữ mã viết tắt, thiếu tên → rỗng", () => {
    expect(reportLocationFromDepartment({ name: "Phòng KHTH", shortName: "Phòng KHTH-VTTBYT" })).toBe("Phòng KHTH-VTTBYT");
    expect(reportLocationFromDepartment({ name: "Khoa Khám bệnh", shortName: "Khoa KBĐK-HSCC" })).toBe("Khoa KBĐK-HSCC");
    expect(reportLocationFromDepartment({ name: "Bộ phận công nghệ thông tin" })).toBe("Bộ phận công nghệ thông tin");
    expect(reportLocationFromDepartment({ name: "Phòng Điều Dưỡng" })).toBe("Phòng Điều Dưỡng"); // không có shortName → tên đầy đủ
    expect(reportLocationFromDepartment({ name: "KHTH" })).toBe("KHTH");
    expect(reportLocationFromDepartment({ name: "Phòngban" })).toBe("Phòngban");
    expect(reportLocationFromDepartment(null)).toBe("");
    expect(reportLocationFromDepartment({})).toBe("");
  });

  it("giá trị điền sẵn đổi thành meta biên bản đúng khuôn B: LƯU người kiểm tra mặc định + địa điểm theo khoa (DEV-134), chuỗi rỗng bị bỏ", () => {
    const defaults = reportDefaultsFromProposal(
      { items: [{ deviceName: "Máy in", quantity: 1 }] },
      { name: "Phòng Tài Chính Kế Toán", shortName: "Phòng TCKT" },
    );
    const meta = formValuesToMeta("CONFIRM_STATUS", { ...defaults, inspectionResult: "Hết mực" });
    expect(meta).toEqual({
      location: "Phòng TCKT",
      participants: [{ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" }],
      inspectedDevices: ["Máy in"],
      inspectionResult: "Hết mực",
      items: [],
      totalAmount: 0,
    });
  });

  it("thiếu khoa của giấy đề xuất → không lưu địa điểm rỗng (không bịa)", () => {
    const meta = formValuesToMeta("CONFIRM_STATUS", { ...reportDefaultsFromProposal({}, null), inspectionResult: "x" });
    expect(meta.location).toBeUndefined();
    expect(meta.participants).toHaveLength(1);
  });
});

describe("documentMeta — 2 loại biên bản: của khoa/phòng và của Phòng KHTH-VTTBYT (DEV-135/FE-55)", () => {
  const PHONG_DD = {
    name: "Phòng Điều Dưỡng",
    code: "PĐD",
    shortName: "Phòng Điều dưỡng",
    representativeSalutation: "Bà",
    representativeName: "Mai Nhã Uyên",
  };
  const KHTH = { name: "Phòng KHTH", code: "PKHTH - VTTBYT", shortName: "Phòng KHTH-VTTBYT", representativeSalutation: "Ông", representativeName: "Không dùng" };

  it("isDepartmentReport: khoa/phòng thường (và khoa chưa rõ) là biên bản của khoa; KHTH và CNTT thì không", () => {
    expect(isDepartmentReport(PHONG_DD)).toBe(true);
    expect(isDepartmentReport(null)).toBe(true);
    expect(isDepartmentReport(KHTH)).toBe(false);
    expect(isDepartmentReport({ code: "cntt" })).toBe(false);
  });

  it("reportRepresentativeFromDepartment: giống backend; thiếu tên người đại diện hoặc là KHTH → null (không bịa)", () => {
    expect(reportRepresentativeFromDepartment(PHONG_DD)).toEqual({ salutation: "Bà", fullName: "Mai Nhã Uyên", position: "đại diện phòng Điều dưỡng" });
    expect(reportRepresentativeFromDepartment({ ...PHONG_DD, representativeName: "  " })).toBeNull();
    expect(reportRepresentativeFromDepartment(KHTH)).toBeNull();
    expect(reportRepresentativeFromDepartment(undefined)).toBeNull();
  });

  it("điền sẵn của khoa: người đại diện đứng TRƯỚC người kiểm tra, KHÔNG điền người sử dụng (DEV-141)", () => {
    const d = reportDefaultsFromProposal({ items: [{ deviceName: "Máy tính", quantity: 1 }] }, PHONG_DD);
    expect(d.participants).toEqual([
      { salutation: "Bà", fullName: "Mai Nhã Uyên", position: "đại diện phòng Điều dưỡng" },
      { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" },
    ]);
    expect(d.deviceUser).toBe("");
    expect(d.location).toBe("Phòng Điều dưỡng");
  });

  it("điền sẵn: khoa chưa nhập người đại diện, hoặc là KHTH → chỉ người kiểm tra, không có người sử dụng", () => {
    for (const dept of [{ name: "Phòng TCKT", code: "PTCKT" }, KHTH]) {
      const d = reportDefaultsFromProposal({}, dept);
      expect(d.participants).toHaveLength(1);
      expect(d.participants![0].fullName).toBe("Đỗ Mạnh Cường");
      expect(d.deviceUser).toBe("");
    }
  });

  it("lưu: deviceUser vào meta biên bản khi có nhập, chuỗi rỗng bị bỏ; sửa meta cũ giữ deviceUser khi form không đổi nó", () => {
    const d = reportDefaultsFromProposal({}, PHONG_DD);
    expect(formValuesToMeta("CHECK_DAMAGE", { ...d, inspectionResult: "Hỏng ổ cứng" }).deviceUser).toBeUndefined();
    expect(formValuesToMeta("CHECK_DAMAGE", { ...d, deviceUser: "Mai Nhã Uyên", inspectionResult: "x" }).deviceUser).toBe("Mai Nhã Uyên");
    expect(formValuesToMeta("CHECK_DAMAGE", { ...reportDefaultsFromProposal({}, KHTH), inspectionResult: "x" }).deviceUser).toBeUndefined();
    const meta = { location: "phòng A", deviceUser: "Nguyễn Văn A", inspectionResult: "x" };
    expect(metaToFormValues("CHECK_DAMAGE", meta).deviceUser).toBe("Nguyễn Văn A");
  });
});

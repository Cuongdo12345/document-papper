import { describe, expect, it } from "vitest";
import {
  REMEDY_SUGGESTIONS,
  REPORT_DEFAULT_TITLE,
  REPORT_SUBTYPE_FOR_PROPOSAL,
  currentUserAsParticipant,
  formValuesToMeta,
  getMetaShape,
  getProposalRows,
  metaToFormValues,
  reportDefaultsFromProposal,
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

  it("điền sẵn: thiết bị lấy từ giấy đề xuất, người đăng nhập là người kiểm tra đầu tiên, các ô nhập tay để trống", () => {
    const defaults = reportDefaultsFromProposal(
      { items: [{ deviceName: "Máy in HP 107a", quantity: 2 }, { deviceName: "  Máy quét  ", quantity: 1 }] },
      { fullName: "Đỗ Mạnh Cường", department: { name: "Phòng CNTT" } },
    );
    expect(defaults.inspectedDevices).toEqual([{ name: "Máy in HP 107a" }, { name: "Máy quét" }]);
    expect(defaults.participants).toEqual([{ salutation: "", fullName: "Đỗ Mạnh Cường", position: "nhân viên Phòng CNTT" }]);
    expect(defaults.location).toBe("");
    expect(defaults.inspectionResult).toBe("");
    expect(defaults.remedy).toBe("");
    expect(defaults.items).toEqual([]);
  });

  it("giấy đề xuất dạng cũ {issue} (không có tên thiết bị) → không điền dòng thiết bị rỗng", () => {
    const defaults = reportDefaultsFromProposal({ issue: "Không lên nguồn" }, undefined);
    expect(defaults.inspectedDevices).toEqual([]);
    expect(defaults.participants).toEqual([{ salutation: "", fullName: "", position: "" }]);
  });

  it("giá trị điền sẵn đổi thành meta biên bản đúng khuôn B (không lưu người không tên, chuỗi rỗng bị bỏ)", () => {
    const defaults = reportDefaultsFromProposal({ items: [{ deviceName: "Máy in", quantity: 1 }] }, undefined);
    const meta = formValuesToMeta("CONFIRM_STATUS", { ...defaults, inspectionResult: "Hết mực" });
    expect(meta).toEqual({ inspectedDevices: ["Máy in"], inspectionResult: "Hết mực", items: [], totalAmount: 0 });
  });
});

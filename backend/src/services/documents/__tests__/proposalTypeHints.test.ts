import { DocumentSubType } from "../../../models/documents/document.model";
import { classifyRow, hasPrinterPartRow, suggestProposalHints } from "../proposalTypeHints";

const { PROPOSE_INK, PROPOSE_REPAIR, PROPOSE_PROCUREMENT, CONFIRM_STATUS, CHECK_DAMAGE } = DocumentSubType;

describe("classifyRow (DEV-139, theo DEV-133 mục 4.2bis)", () => {
  it.each([
    [{ name: "Máy in", note: "Mực sạc – phòng TCKT" }, "REFILL"],
    [{ name: "Mực sạc máy in HP 1020" }, "REFILL"],
    [{ name: "Nạp mực máy in" }, "REFILL"],
    [{ name: "Drum máy in Canon 2900" }, "PRINTER_PART"],
    [{ name: "Máy in", note: "Thay linh kiện – phòng KD" }, "PRINTER_PART"],
    [{ name: "Gạt mực" }, "PRINTER_PART"],
    [{ name: "Sửa máy in kẹt giấy" }, "REPAIR"],
    [{ name: "Sửa điện thoại" }, "REPAIR"],
    [{ name: "Máy in", note: "kẹt giấy" }, "REPAIR"],
    [{ name: "RAM 8GB" }, "COMPUTER_PART"],
    [{ name: "Ổ cứng SSD 256" }, "COMPUTER_PART"],
    [{ name: "Màn hình Dell 22 inch" }, "COMPUTER_PART"],
    [{ name: "Chuột, bàn phím" }, "COMPUTER_PART"],
    [{ name: "Cable mạng" }, "PROCUREMENT"],
    [{ name: "Nẹp điện" }, "PROCUREMENT"],
    [{ name: "Camera hành lang" }, "PROCUREMENT"],
    [{ name: "Máy chấm công" }, "NONE"],
    [{ name: "", note: "" }, "NONE"],
  ])("%j → %s", (row, expected) => {
    expect(classifyRow(row)).toBe(expected);
  });
});

describe("suggestProposalHints", () => {
  const ink = [{ name: "Máy in", note: "Mực sạc – phòng TCKT" }];

  it("giấy thay mực chỉ có sạc mực: không nhắc gì", () => {
    expect(suggestProposalHints(PROPOSE_INK, ink)).toEqual([]);
  });

  it("sạc mực nhưng chọn giấy dự trù hoặc sửa chữa: nhắc đổi sang giấy thay mực", () => {
    for (const subType of [PROPOSE_PROCUREMENT, PROPOSE_REPAIR]) {
      const hints = suggestProposalHints(subType, ink);
      expect(hints).toHaveLength(1);
      expect(hints[0]).toMatchObject({ code: "LOOKS_LIKE_INK", level: "warning", suggestedSubType: PROPOSE_INK, rows: [1] });
    }
  });

  it("“Sửa…” trên giấy dự trù hoặc thay mực: nhắc đổi sang giấy báo sửa chữa; trên giấy sửa chữa thì không nhắc", () => {
    const rows = [{ name: "Sửa điện thoại bàn" }];
    expect(suggestProposalHints(PROPOSE_PROCUREMENT, rows)[0]).toMatchObject({ code: "LOOKS_LIKE_REPAIR", suggestedSubType: PROPOSE_REPAIR });
    expect(suggestProposalHints(PROPOSE_INK, rows)[0]).toMatchObject({ code: "LOOKS_LIKE_REPAIR", suggestedSubType: PROPOSE_REPAIR });
    expect(suggestProposalHints(PROPOSE_REPAIR, rows)).toEqual([]);
  });

  it("linh kiện máy in trên giấy thay mực: chỉ báo thông tin, kèm biên bản xác nhận tình trạng", () => {
    const hints = suggestProposalHints(PROPOSE_INK, [{ name: "Máy in", note: "Thay linh kiện – phòng KD" }, { name: "Drum" }]);
    expect(hints).toHaveLength(1);
    expect(hints[0]).toMatchObject({ code: "PRINTER_PART", level: "info", suggestedReportSubType: CONFIRM_STATUS, rows: [1, 2] });
    expect(hints[0].suggestedSubType).toBeUndefined();
  });

  it("linh kiện máy in trên giấy dự trù hoặc sửa chữa: nhắc chuyển sang giấy thay mực + biên bản xác nhận", () => {
    const hints = suggestProposalHints(PROPOSE_PROCUREMENT, [{ name: "Gạt mực" }]);
    expect(hints[0]).toMatchObject({ code: "PRINTER_PART", level: "warning", suggestedSubType: PROPOSE_INK, suggestedReportSubType: CONFIRM_STATUS });
  });

  it("linh kiện máy tính trên giấy sửa chữa: chỉ báo thông tin, kèm biên bản kiểm tra hư hỏng", () => {
    const hints = suggestProposalHints(PROPOSE_REPAIR, [{ name: "Máy vi tính", note: "RAM 8GB" }]);
    expect(hints[0]).toMatchObject({ code: "COMPUTER_PART", level: "info", suggestedReportSubType: CHECK_DAMAGE });
    expect(hints[0].suggestedSubType).toBeUndefined();
  });

  it("linh kiện máy tính trên giấy dự trù: nhắc chuyển sang giấy sửa chữa + biên bản kiểm tra hư hỏng", () => {
    const hints = suggestProposalHints(PROPOSE_PROCUREMENT, [{ name: "Ổ cứng SSD" }]);
    expect(hints[0]).toMatchObject({ code: "COMPUTER_PART", level: "warning", suggestedSubType: PROPOSE_REPAIR, suggestedReportSubType: CHECK_DAMAGE });
  });

  it("cable/nẹp/camera trên giấy thay mực hoặc sửa chữa: nhắc sang giấy dự trù; trên giấy dự trù thì không nhắc", () => {
    const rows = [{ name: "Cable mạng 305m" }];
    expect(suggestProposalHints(PROPOSE_INK, rows)[0]).toMatchObject({ code: "LOOKS_LIKE_PROCUREMENT", suggestedSubType: PROPOSE_PROCUREMENT });
    expect(suggestProposalHints(PROPOSE_REPAIR, rows)[0]).toMatchObject({ code: "LOOKS_LIKE_PROCUREMENT" });
    expect(suggestProposalHints(PROPOSE_PROCUREMENT, rows)).toEqual([]);
  });

  it("dòng trống hoặc không nhận ra: không nhắc, không bịa", () => {
    expect(suggestProposalHints(PROPOSE_PROCUREMENT, [{ name: "" }, { name: "Máy chấm công" }])).toEqual([]);
    expect(suggestProposalHints(PROPOSE_INK, [])).toEqual([]);
  });

  it("nhiều dòng khác nhau: mỗi nhắc ghi đúng số dòng", () => {
    const hints = suggestProposalHints(PROPOSE_PROCUREMENT, [{ name: "Cable mạng" }, { name: "Mực sạc máy in" }, { name: "Sửa quạt" }]);
    expect(hints.map((h) => [h.code, h.rows])).toEqual([
      ["LOOKS_LIKE_INK", [2]],
      ["LOOKS_LIKE_REPAIR", [3]],
    ]);
  });
});

describe("hasPrinterPartRow", () => {
  it("true khi có linh kiện máy in, false khi chỉ sạc mực", () => {
    expect(hasPrinterPartRow([{ name: "Drum" }])).toBe(true);
    expect(hasPrinterPartRow([{ name: "Máy in", note: "Mực sạc" }])).toBe(false);
  });
});

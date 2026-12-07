import { describe, expect, it } from "vitest";
import { emptyRow } from "../paperEdit";
import {
  PAPER_PROPOSAL_SUB_TYPES,
  PAPER_SUB_TYPE_GUIDE,
  PAPER_SUB_TYPE_LABEL,
  blankProposalEditState,
  defaultPaperTitle,
  isPaperProposalSubType,
  paperEditToDraftMeta,
  vnToday,
} from "../paperCreate";

describe("paperCreate (DEV-139/FE-56)", () => {
  it("mỗi loại giấy có tên và lời giải thích chọn loại", () => {
    for (const st of PAPER_PROPOSAL_SUB_TYPES) {
      expect(PAPER_SUB_TYPE_LABEL[st]).toBeTruthy();
      expect(PAPER_SUB_TYPE_GUIDE[st].length).toBeGreaterThan(20);
      expect(defaultPaperTitle(st)).toBe(PAPER_SUB_TYPE_LABEL[st]);
    }
    expect(isPaperProposalSubType("PROPOSE_INK")).toBe(true);
    expect(isPaperProposalSubType("CHECK_DAMAGE")).toBe(false);
  });

  it("vnToday theo giờ Việt Nam (UTC 18:30 đã là ngày hôm sau ở VN)", () => {
    expect(vnToday(new Date("2026-12-07T03:00:00Z"))).toBe("2026-12-07");
    expect(vnToday(new Date("2026-12-07T18:30:00Z"))).toBe("2026-12-08");
    expect(vnToday(new Date("2026-12-07T16:59:00Z"))).toBe("2026-12-07");
  });

  it("giấy trắng có đúng 1 dòng thiết bị trống, mỗi lần gọi một khoá dòng riêng", () => {
    const a = blankProposalEditState();
    const b = blankProposalEditState();
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0]).toMatchObject({ srcIndex: null, name: "", quantity: "1", note: "" });
    expect(a.rows[0].key).not.toBe(b.rows[0].key);
  });

  it("meta tạm: bỏ dòng trống, số lượng sai coi là 1, ghi chú rỗng thì bỏ", () => {
    const state = blankProposalEditState();
    expect(paperEditToDraftMeta(state)).toEqual({});

    state.rows = [
      { ...emptyRow(), name: " Máy in ", quantity: "2", note: "Mực sạc" },
      { ...emptyRow(), name: "Cable", quantity: "abc", note: "  " },
      { ...emptyRow() },
      { ...emptyRow(), name: "", quantity: "1", note: "Sửa gấp" },
    ];
    expect(paperEditToDraftMeta(state)).toEqual({
      items: [
        { deviceName: "Máy in", quantity: 2, note: "Mực sạc" },
        { deviceName: "Cable", quantity: 1 },
        { deviceName: "", quantity: 1, note: "Sửa gấp" },
      ],
    });
  });
});

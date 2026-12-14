import { describe, expect, it } from "vitest";
import { paperSlotLabels } from "@/features/signatures/utils/slotLabels";

describe("paperSlotLabels (DEV-146/FE-73)", () => {
  it("biên bản của khoa: ô người lập hiện là 'Người sử dụng', ô KHTH hiện là 'Người kiểm tra'", () => {
    expect(
      paperSlotLabels({ kind: "report", signers: ["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"], signerSlots: ["preparer", "khth"] }),
    ).toEqual({ preparer: "Người sử dụng", khth: "Người kiểm tra" });
  });

  it("ô trống của biên bản KHTH (nhãn rỗng, không có ô chọn) bị bỏ qua", () => {
    expect(paperSlotLabels({ kind: "report", signers: ["", "NGƯỜI KIỂM TRA"], signerSlots: [null, "khth"] })).toEqual({ khth: "Người kiểm tra" });
  });

  it("giấy đề xuất giữ nhãn mặc định (không đổi nhãn)", () => {
    expect(
      paperSlotLabels({ kind: "proposal", signers: ["Phòng KHTH-VTTBYT", "P.Trưởng khoa/phòng", "Người lập"], signerSlots: ["khth", "head", "preparer"] }),
    ).toEqual({});
  });

  it("giấy không có ô chọn chữ ký → không có nhãn", () => {
    expect(paperSlotLabels({ kind: "report", signers: ["NGƯỜI SỬ DỤNG"] })).toEqual({});
  });
});

import { describe, expect, it } from "vitest";
import { displayToIso, isoToDisplay, maskDateText } from "../dateInput";

describe("isoToDisplay", () => {
  it("đổi yyyy-mm-dd sang dd/mm/yyyy", () => {
    expect(isoToDisplay("2026-01-05")).toBe("05/01/2026");
    expect(isoToDisplay("2024-02-29")).toBe("29/02/2024");
  });

  it("rỗng, sai dạng hoặc không phải ngày thật thì trả chuỗi rỗng", () => {
    expect(isoToDisplay("")).toBe("");
    expect(isoToDisplay("05/01/2026")).toBe("");
    expect(isoToDisplay("2026-02-30")).toBe("");
    expect(isoToDisplay("2026-13-01")).toBe("");
  });
});

describe("displayToIso", () => {
  it("đổi dd/mm/yyyy sang yyyy-mm-dd", () => {
    expect(displayToIso("05/01/2026")).toBe("2026-01-05");
    expect(displayToIso("29/02/2024")).toBe("2024-02-29");
  });

  it("chưa gõ đủ hoặc ngày không tồn tại thì trả null", () => {
    expect(displayToIso("")).toBeNull();
    expect(displayToIso("05/01/20")).toBeNull();
    expect(displayToIso("31/02/2026")).toBeNull();
    expect(displayToIso("29/02/2025")).toBeNull(); // 2025 không nhuận
    expect(displayToIso("00/01/2026")).toBeNull();
    expect(displayToIso("01/13/2026")).toBeNull();
  });
});

describe("maskDateText", () => {
  it("tự chèn dấu / khi gõ từng số", () => {
    expect(maskDateText("0")).toBe("0");
    expect(maskDateText("05")).toBe("05");
    expect(maskDateText("050")).toBe("05/0");
    expect(maskDateText("0501")).toBe("05/01");
    expect(maskDateText("05012")).toBe("05/01/2");
    expect(maskDateText("05012026")).toBe("05/01/2026");
  });

  it("xoá lùi qua dấu / không bị kẹt", () => {
    expect(maskDateText("05/")).toBe("05");
    expect(maskDateText("05/01/")).toBe("05/01");
  });

  it("bỏ ký tự không phải số và cắt ở 8 chữ số", () => {
    expect(maskDateText("ab05-01x2026")).toBe("05/01/2026");
    expect(maskDateText("050120261234")).toBe("05/01/2026");
  });

  it("dán chuỗi ISO thì đổi sang dd/mm/yyyy", () => {
    expect(maskDateText("2026-01-05")).toBe("05/01/2026");
  });
});

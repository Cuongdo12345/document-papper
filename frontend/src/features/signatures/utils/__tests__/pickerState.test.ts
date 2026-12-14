import { describe, expect, it } from "vitest";
import { resolvePickerState } from "../pickerState";

describe("resolvePickerState — F3-03: chữ ký đã gắn rồi bị ẩn không được hiện là 'Để trống'", () => {
  const active = ["sig-1", "sig-2"];

  it("chưa chọn / chủ động để trống → Để trống", () => {
    expect(resolvePickerState(undefined, active)).toEqual({ current: null, hiddenId: null });
    expect(resolvePickerState(null, active)).toEqual({ current: null, hiddenId: null });
  });

  it("chọn một chữ ký còn hiện → chọn đúng chữ ký đó", () => {
    expect(resolvePickerState("sig-2", active)).toEqual({ current: "sig-2", hiddenId: null });
  });

  it("chữ ký đã gắn nhưng đã bị ẩn (không còn trong danh sách) → vẫn coi là đang chọn nó, đánh dấu đã ẩn", () => {
    expect(resolvePickerState("sig-ẩn", active)).toEqual({ current: "sig-ẩn", hiddenId: "sig-ẩn" });
  });
});

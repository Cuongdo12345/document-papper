import { itemAmount, buildInspectionText } from "../parse-doc";

describe("itemAmount — thành tiền 1 hạng mục dùng chung khi export", () => {
  it("ưu tiên totalPrice đã lưu (3 × 66.667 lưu 200.000, không phải 200.001)", () => {
    expect(itemAmount({ quantity: 3, unitPrice: 66667, totalPrice: 200000 })).toBe(200000);
  });

  it("totalPrice đã lưu bằng 0 vẫn là 0 (dòng bảng kê 0 đồng có đơn giá 500.000) — KHÔNG tính lại SL × đơn giá", () => {
    expect(itemAmount({ quantity: 1, unitPrice: 500000, totalPrice: 0 })).toBe(0);
    expect(itemAmount({ quantity: 1, unitPrice: 500000, totalPrice: "0" })).toBe(0);
  });

  it("không có totalPrice (thiếu / null / rỗng / không phải số) → số lượng × đơn giá", () => {
    expect(itemAmount({ quantity: 2, unitPrice: 500 })).toBe(1000);
    expect(itemAmount({ quantity: 2, unitPrice: 500, totalPrice: null })).toBe(1000);
    expect(itemAmount({ quantity: 2, unitPrice: 500, totalPrice: "" })).toBe(1000);
    expect(itemAmount({ quantity: 2, unitPrice: 500, totalPrice: "abc" })).toBe(1000);
  });

  it("thiếu số lượng/đơn giá → 0, KHÔNG phải NaN (NaN từng lan sang dòng tổng)", () => {
    expect(itemAmount({})).toBe(0);
    expect(itemAmount({ quantity: 2 })).toBe(0);
    expect(itemAmount(undefined)).toBe(0);
    expect(Number.isNaN(itemAmount({ deviceName: "x" }))).toBe(false);
  });
});

describe("buildInspectionText — cộng tiền theo itemAmount", () => {
  it("tổng dùng totalPrice đã lưu, chuỗi vẫn ghi SL và đơn giá để đọc lại", () => {
    const { text, total } = buildInspectionText([
      { description: "Camera", quantity: 3, unitPrice: 66667, totalPrice: 200000 },
      { description: "Gạt", quantity: 1, unitPrice: 50000 },
    ]);
    expect(total).toBe(250000);
    expect(text).toBe("Camera | SL:3 | 66667; Gạt | SL:1 | 50000");
  });
});

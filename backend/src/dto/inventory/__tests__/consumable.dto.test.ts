// DEV-153 (L6-08, F6-01): số lượng vật tư là số nguyên; ô để trống ở form Sửa ("") nghĩa là xoá nhóm / nhóm cha.
import {
  CreateConsumableItemDTO,
  UpdateConsumableItemDTO,
  CreateConsumableTransactionDTO,
  ConsumableRequestItemDTO,
  UpdateConsumableCategoryDTO,
} from "../consumable.dto";

const OID = "507f1f77bcf86cd799439011";

describe("consumable.dto — số lượng là số nguyên (L6-08)", () => {
  it("giao dịch nhập/xuất: 0.5 và 1.5 bị từ chối bằng câu rõ nghĩa; 3 hợp lệ", () => {
    const bad = CreateConsumableTransactionDTO.safeParse({ type: "IN", quantity: 1.5 });
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error?.issues)).toContain("số nguyên");
    expect(CreateConsumableTransactionDTO.safeParse({ type: "OUT", quantity: 0.5 }).success).toBe(false);
    expect(CreateConsumableTransactionDTO.safeParse({ type: "OUT", quantity: 0 }).success).toBe(false);
    expect(CreateConsumableTransactionDTO.safeParse({ type: "IN", quantity: "3" }).success).toBe(true);
  });

  it("tạo vật tư: tồn ban đầu và ngưỡng phải là số nguyên ≥ 0", () => {
    const base = { name: "Găng tay", unit: "hộp", department: OID };
    expect(CreateConsumableItemDTO.safeParse({ ...base, initialQuantity: 0.5 }).success).toBe(false);
    expect(CreateConsumableItemDTO.safeParse({ ...base, minStockThreshold: 2.5 }).success).toBe(false);
    expect(CreateConsumableItemDTO.safeParse({ ...base, initialQuantity: 4, minStockThreshold: 2 }).success).toBe(true);
    expect(CreateConsumableItemDTO.parse(base)).toMatchObject({ initialQuantity: 0, minStockThreshold: 0 });
  });

  it("dòng đề xuất: số lượng nguyên, đơn giá được lẻ", () => {
    expect(ConsumableRequestItemDTO.safeParse({ consumableItem: OID, quantity: 1.5, unitPrice: 1000 }).success).toBe(false);
    expect(ConsumableRequestItemDTO.safeParse({ consumableItem: OID, quantity: 2, unitPrice: 1000.5 }).success).toBe(true);
  });
});

describe("consumable.dto — xoá giá trị bằng \"\"/null (F6-01)", () => {
  it("sửa vật tư: category \"\" hoặc null → null (xoá nhóm); không gửi → không đổi; id sai vẫn bị từ chối", () => {
    expect(UpdateConsumableItemDTO.parse({ category: "" }).category).toBeNull();
    expect(UpdateConsumableItemDTO.parse({ category: null }).category).toBeNull();
    expect(UpdateConsumableItemDTO.parse({ category: OID }).category).toBe(OID);
    expect(UpdateConsumableItemDTO.parse({}).category).toBeUndefined();
    expect(UpdateConsumableItemDTO.safeParse({ category: "abc" }).success).toBe(false);
  });

  it("sửa nhóm vật tư: parentCategory \"\" hoặc null → null (đưa về nhóm gốc)", () => {
    expect(UpdateConsumableCategoryDTO.parse({ parentCategory: "" }).parentCategory).toBeNull();
    expect(UpdateConsumableCategoryDTO.parse({ parentCategory: null }).parentCategory).toBeNull();
    expect(UpdateConsumableCategoryDTO.parse({ name: "X" }).parentCategory).toBeUndefined();
    expect(UpdateConsumableCategoryDTO.safeParse({ parentCategory: "abc" }).success).toBe(false);
  });
});

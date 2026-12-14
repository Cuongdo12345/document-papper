// (Roadmap B4 — Quản lý nhà cung cấp & hợp đồng bảo trì, 2026-09-16)
// Regression test cho `vendor.service.ts`. Mock Model — không dùng DB thật,
// cùng pattern `assetMaintenancePlan.service.test.ts`.
jest.mock("../../../models/vendors/vendor.model", () => ({
  Vendor: {
    create: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
    findById: jest.fn(),
    findOne: jest.fn(),
  },
}));
// DEV-153: ngừng hợp tác nhà cung cấp kiểm hợp đồng còn hiệu lực.
jest.mock("../../../models/vendors/contract.model", () => ({
  Contract: { countDocuments: jest.fn() },
}));

import { Vendor } from "../../../models/vendors/vendor.model";
import { Contract } from "../../../models/vendors/contract.model";
import {
  createVendorService,
  getAllVendorsService,
  getVendorByIdService,
  updateVendorService,
  bulkDeleteVendorService,
  bulkRestoreVendorService,
} from "../vendor.service";

const mockedVendor = Vendor as any;
const mockedContract = Contract as any;
/** `Vendor.findOne(...).select(...)` — trả về chuỗi gọi được await. */
const mockFindOneResult = (doc: any) => mockedVendor.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(doc) });
const VENDOR_ID = "507f1f77bcf86cd799439011";

const makeVendorDoc = (overrides: any = {}) => ({
  _id: VENDOR_ID,
  name: "Công ty ABC",
  isActive: true,
  save: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

describe("createVendorService (Roadmap B4)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindOneResult(null);
  });

  it("DEV-153 (L6-13): trùng mã số thuế → 409, không tạo", async () => {
    mockFindOneResult(makeVendorDoc({ name: "Công ty cũ", taxCode: "0312345678" }));

    await expect(createVendorService({ name: "Công ty mới", taxCode: " 0312345678 " }, "user-1")).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("mã số thuế 0312345678"),
    });
    expect(mockedVendor.create).not.toHaveBeenCalled();
  });

  it("DEV-153 (L6-13): trùng tên nhà cung cấp đã ngừng hợp tác → 409 kèm gợi ý khôi phục", async () => {
    mockFindOneResult(makeVendorDoc({ name: "Công ty ABC", isActive: false }));

    await expect(createVendorService({ name: "công ty abc" }, "user-1")).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("khôi phục"),
    });
    // So tên không phân biệt hoa/thường, khớp trọn tên (không phải chứa).
    const filter = mockedVendor.findOne.mock.calls[0][0];
    expect(filter.$or[0].name).toEqual({ $regex: "^công ty abc$", $options: "i" });
  });

  it("DEV-153 (L6-13): không nhập mã số thuế → không dò theo mã số thuế rỗng", async () => {
    mockedVendor.create.mockResolvedValue(makeVendorDoc());
    await createVendorService({ name: "Công ty ABC", taxCode: "  " }, "user-1");
    const filter = mockedVendor.findOne.mock.calls[0][0];
    expect(filter.$or).toHaveLength(1);
  });

  it("tạo thành công, email rỗng được chuyển thành undefined", async () => {
    mockedVendor.create.mockResolvedValue(makeVendorDoc());

    await createVendorService({ name: "Công ty ABC", email: "" }, "user-1");

    expect(mockedVendor.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Công ty ABC", email: undefined, createdBy: "user-1" }),
    );
  });
});

describe("getAllVendorsService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("mặc định chỉ lấy isActive=true", async () => {
    const query: any = { sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedVendor.find.mockReturnValue(query);
    mockedVendor.countDocuments.mockResolvedValue(0);

    await getAllVendorsService({});

    expect(mockedVendor.find).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }));
  });
});

describe("getVendorByIdService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("ID không hợp lệ → 400", async () => {
    await expect(getVendorByIdService("bad-id")).rejects.toMatchObject({ status: 400 });
  });

  it("không tìm thấy → 404", async () => {
    mockedVendor.findById.mockResolvedValue(null);
    await expect(getVendorByIdService(VENDOR_ID)).rejects.toMatchObject({ status: 404 });
  });
});

describe("updateVendorService (Roadmap B4)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindOneResult(null);
    mockedContract.countDocuments.mockResolvedValue(0);
  });

  it("DEV-153 (L6-03): còn hợp đồng đang hiệu lực → 409, không ngừng hợp tác", async () => {
    const vendorDoc = makeVendorDoc();
    mockedVendor.findById.mockResolvedValue(vendorDoc);
    mockedContract.countDocuments.mockResolvedValue(2);

    await expect(updateVendorService(VENDOR_ID, { isActive: false }, "user-2")).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("2 hợp đồng đang hiệu lực"),
    });
    expect(vendorDoc.isActive).toBe(true);
    expect(vendorDoc.save).not.toHaveBeenCalled();
    // Chỉ tính hợp đồng còn "active" và chưa quá ngày kết thúc.
    expect(mockedContract.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ vendor: VENDOR_ID, status: "active", endDate: { $gte: expect.any(Date) } }),
    );
  });

  it("DEV-153 (L6-03): khôi phục (isActive=true) không kiểm hợp đồng", async () => {
    const vendorDoc = makeVendorDoc({ isActive: false });
    mockedVendor.findById.mockResolvedValue(vendorDoc);

    await updateVendorService(VENDOR_ID, { isActive: true }, "user-2");

    expect(mockedContract.countDocuments).not.toHaveBeenCalled();
    expect(vendorDoc.isActive).toBe(true);
  });

  it("DEV-153 (L6-13): đổi tên trùng nhà cung cấp khác → 409; giữ nguyên tên/MST thì không dò", async () => {
    const vendorDoc = makeVendorDoc({ taxCode: "111" });
    mockedVendor.findById.mockResolvedValue(vendorDoc);
    mockFindOneResult(makeVendorDoc({ _id: "other", name: "Công ty XYZ" }));

    await expect(updateVendorService(VENDOR_ID, { name: "Công ty XYZ" }, "user-2")).rejects.toMatchObject({ status: 409 });
    expect(mockedVendor.findOne.mock.calls[0][0]._id).toEqual({ $ne: VENDOR_ID });

    mockedVendor.findOne.mockClear();
    await updateVendorService(VENDOR_ID, { name: "Công ty ABC", taxCode: "111", phone: "0900" }, "user-2");
    expect(mockedVendor.findOne).not.toHaveBeenCalled();
  });

  it("sửa field + isActive, gọi save", async () => {
    const vendorDoc = makeVendorDoc();
    mockedVendor.findById.mockResolvedValue(vendorDoc);

    await updateVendorService(VENDOR_ID, { name: "Tên mới", isActive: false }, "user-2");

    expect(vendorDoc.name).toBe("Tên mới");
    expect(vendorDoc.isActive).toBe(false);
    expect(vendorDoc.updatedBy).toBe("user-2");
    expect(vendorDoc.save).toHaveBeenCalledTimes(1);
  });
});

describe("bulkDeleteVendorService (DEV-060)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedContract.countDocuments.mockResolvedValue(0);
  });

  it("DEV-153 (L6-03): nhà cung cấp còn hợp đồng hiệu lực bị báo lỗi, không chặn các nhà cung cấp còn lại", async () => {
    const vendorDoc = makeVendorDoc();
    mockedVendor.findById.mockResolvedValue(vendorDoc);
    mockedContract.countDocuments.mockResolvedValue(1);

    const result = await bulkDeleteVendorService([VENDOR_ID], "user-3");

    expect(vendorDoc.isActive).toBe(true);
    expect(result.deletedIds).toEqual([]);
    expect(result.failed[0].message).toContain("1 hợp đồng đang hiệu lực");
  });

  it("set isActive=false cho từng vendor tìm thấy, báo lỗi cho id không tồn tại", async () => {
    const vendorDoc = makeVendorDoc();
    mockedVendor.findById.mockImplementation((id: string) => (id === VENDOR_ID ? Promise.resolve(vendorDoc) : Promise.resolve(null)));

    const result = await bulkDeleteVendorService([VENDOR_ID, "507f1f77bcf86cd799439099"], "user-3");

    expect(vendorDoc.isActive).toBe(false);
    expect(result.deletedIds).toEqual([VENDOR_ID]);
    expect(result.failed).toEqual([{ id: "507f1f77bcf86cd799439099", message: "Không tìm thấy nhà cung cấp" }]);
  });
});

describe("bulkRestoreVendorService (DEV-062)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("set isActive=true cho từng vendor tìm thấy, báo lỗi cho id không tồn tại", async () => {
    const vendorDoc = makeVendorDoc({ isActive: false });
    mockedVendor.findById.mockImplementation((id: string) => (id === VENDOR_ID ? Promise.resolve(vendorDoc) : Promise.resolve(null)));

    const result = await bulkRestoreVendorService([VENDOR_ID, "507f1f77bcf86cd799439099"], "user-3");

    expect(vendorDoc.isActive).toBe(true);
    expect(result.deletedIds).toEqual([VENDOR_ID]);
    expect(result.failed).toEqual([{ id: "507f1f77bcf86cd799439099", message: "Không tìm thấy nhà cung cấp" }]);
  });
});

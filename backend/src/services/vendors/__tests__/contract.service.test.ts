// (Roadmap B4 — Quản lý nhà cung cấp & hợp đồng bảo trì, 2026-09-16)
// Regression test cho `contract.service.ts`. Mock Model — không dùng DB
// thật, cùng pattern `assetMaintenancePlan.service.test.ts`.
jest.mock("../../../models/vendors/vendor.model", () => ({
  Vendor: { findOne: jest.fn() },
}));
jest.mock("../../../models/vendors/contract.model", () => ({
  Contract: {
    create: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
    findById: jest.fn(),
  },
}));
jest.mock("../../../models/assets/asset.model", () => ({
  Asset: { find: jest.fn() },
}));

import { Vendor } from "../../../models/vendors/vendor.model";
import { Contract } from "../../../models/vendors/contract.model";
import { Asset } from "../../../models/assets/asset.model";
import { ContractStatus } from "../../../interfaces/vendors/contract.interface";
import {
  createContractService,
  getAllContractsService,
  getContractsForAssetService,
  getContractByIdService,
  updateContractService,
  cancelContractService,
  restoreContractService,
} from "../contract.service";

const mockedVendor = Vendor as any;
const mockedContract = Contract as any;
const mockedAsset = Asset as any;
/** DEV-153: `Asset.find(...).select(...)` — các id này là tài sản còn hoạt động (đọc cả lúc dò tên tài sản lỗi). */
const mockActiveAssets = (ids: string[]) =>
  mockedAsset.find.mockImplementation(() => ({
    select: jest.fn().mockResolvedValue(ids.map((id) => ({ _id: id, assetCode: "TS-" + id.slice(-2), name: "Máy " + id.slice(-2) }))),
  }));
const DAY = 86400000;

const VENDOR_ID = "507f1f77bcf86cd799439001";
const ASSET_ID_1 = "507f1f77bcf86cd799439011";
const ASSET_ID_2 = "507f1f77bcf86cd799439012";
const CONTRACT_ID = "507f1f77bcf86cd799439022";

const makeContractDoc = (overrides: any = {}) => {
  const doc: any = {
    _id: CONTRACT_ID,
    vendor: VENDOR_ID,
    assets: [ASSET_ID_1],
    title: "Hợp đồng bảo trì máy X-quang",
    status: ContractStatus.ACTIVE,
    endDate: new Date(Date.now() + 60 * 86400000), // 60 ngày sau — chưa hết hạn
    save: jest.fn().mockResolvedValue(undefined),
    toObject() {
      const { save, populate, toObject, ...rest } = doc;
      return rest;
    },
    ...overrides,
  };
  doc.populate = jest.fn().mockResolvedValue(doc);
  return doc;
};

describe("createContractService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("vendor không tồn tại/không active → 404, không chạm Asset/Contract", async () => {
    mockedVendor.findOne.mockResolvedValue(null);

    await expect(
      createContractService({ vendor: VENDOR_ID, assets: [ASSET_ID_1], title: "A", startDate: new Date(), endDate: new Date(Date.now() + DAY) }),
    ).rejects.toMatchObject({ status: 404 });
    expect(mockedAsset.find).not.toHaveBeenCalled();
  });

  it("có asset không tồn tại/không active trong danh sách → 400", async () => {
    mockedVendor.findOne.mockResolvedValue({ _id: VENDOR_ID });
    mockActiveAssets([ASSET_ID_1]); // chỉ 1/2 asset hợp lệ

    await expect(
      createContractService({
        vendor: VENDOR_ID,
        assets: [ASSET_ID_1, ASSET_ID_2],
        title: "A",
        startDate: new Date(),
        endDate: new Date(Date.now() + DAY),
      }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringContaining(ASSET_ID_2) }); // DEV-153 (L6-02): nêu rõ tài sản nào
  });

  it("DEV-153 (L6-05): ngày kết thúc không sau ngày bắt đầu → 400", async () => {
    mockedVendor.findOne.mockResolvedValue({ _id: VENDOR_ID });
    mockActiveAssets([ASSET_ID_1]);
    const d = new Date("2026-06-01T00:00:00Z");

    await expect(
      createContractService({ vendor: VENDOR_ID, assets: [ASSET_ID_1], title: "A", startDate: d, endDate: d }),
    ).rejects.toMatchObject({ status: 400 });
    expect(mockedContract.create).not.toHaveBeenCalled();
  });

  it("DEV-153 (L6-06): tài sản trùng trong danh sách chỉ được lưu một lần", async () => {
    mockedVendor.findOne.mockResolvedValue({ _id: VENDOR_ID });
    mockActiveAssets([ASSET_ID_1]);
    mockedContract.create.mockResolvedValue(makeContractDoc());

    await createContractService(
      { vendor: VENDOR_ID, assets: [ASSET_ID_1, ASSET_ID_1], title: "A", startDate: new Date(), endDate: new Date(Date.now() + DAY) },
      "user-1",
    );

    expect(mockedContract.create).toHaveBeenCalledWith(expect.objectContaining({ assets: [ASSET_ID_1] }));
  });

  it("thành công — tạo với status ACTIVE, gắn isExpired=false", async () => {
    mockedVendor.findOne.mockResolvedValue({ _id: VENDOR_ID });
    mockActiveAssets([ASSET_ID_1]);
    const contractDoc = makeContractDoc();
    mockedContract.create.mockResolvedValue(contractDoc);

    const result = await createContractService(
      { vendor: VENDOR_ID, assets: [ASSET_ID_1], title: "Hợp đồng bảo trì máy X-quang", startDate: new Date(), endDate: new Date(Date.now() + 60 * DAY) },
      "user-1",
    );

    expect(mockedContract.create).toHaveBeenCalledWith(
      expect.objectContaining({ vendor: VENDOR_ID, status: ContractStatus.ACTIVE, createdBy: "user-1" }),
    );
    expect(result.isExpired).toBe(false);
  });
});

describe("getAllContractsService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("expiringWithinDays → filter status ACTIVE + endDate $lte ngưỡng", async () => {
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedContract.find.mockReturnValue(query);
    mockedContract.countDocuments.mockResolvedValue(0);

    await getAllContractsService({ expiringWithinDays: 30 });

    const filterArg = mockedContract.find.mock.calls[0][0];
    expect(filterArg.status).toBe(ContractStatus.ACTIVE);
    expect(filterArg.endDate.$lte).toBeInstanceOf(Date);
  });

  it("filter theo asset — match asset nằm trong mảng assets[]", async () => {
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedContract.find.mockReturnValue(query);
    mockedContract.countDocuments.mockResolvedValue(0);

    await getAllContractsService({ asset: ASSET_ID_1 });

    expect(mockedContract.find).toHaveBeenCalledWith(expect.objectContaining({ assets: ASSET_ID_1 }));
  });

  // ⚠️ Regression (2026-09-16, user báo lọc "Còn hiệu lực" trả về CẢ hợp
  // đồng đã hết hạn — cả 2 đều status="active" trong DB, chỉ khác isExpired
  // tính thêm). 3 case dưới verify status="expired" (giá trị lọc, KHÔNG phải
  // enum thật) dịch đúng sang status=active + endDate $lt now, và
  // status="active" giờ LOẠI TRỪ hợp đồng đã hết hạn (thêm endDate $gte now).
  it('status="expired" → filter status ACTIVE + endDate $lt hiện tại (KHÔNG phải enum thật)', async () => {
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedContract.find.mockReturnValue(query);
    mockedContract.countDocuments.mockResolvedValue(0);

    await getAllContractsService({ status: "expired" });

    const filterArg = mockedContract.find.mock.calls[0][0];
    expect(filterArg.status).toBe(ContractStatus.ACTIVE);
    expect(filterArg.endDate.$lt).toBeInstanceOf(Date);
  });

  it('status="active" → filter status ACTIVE + endDate $gte hiện tại (loại trừ đã hết hạn)', async () => {
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedContract.find.mockReturnValue(query);
    mockedContract.countDocuments.mockResolvedValue(0);

    await getAllContractsService({ status: "active" });

    const filterArg = mockedContract.find.mock.calls[0][0];
    expect(filterArg.status).toBe(ContractStatus.ACTIVE);
    expect(filterArg.endDate.$gte).toBeInstanceOf(Date);
  });

  it('status="cancelled" → filter status CANCELLED, không thêm điều kiện endDate', async () => {
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedContract.find.mockReturnValue(query);
    mockedContract.countDocuments.mockResolvedValue(0);

    await getAllContractsService({ status: "cancelled" });

    expect(mockedContract.find).toHaveBeenCalledWith({ status: ContractStatus.CANCELLED });
  });
});

describe("getContractsForAssetService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("ID tài sản không hợp lệ → 400", async () => {
    await expect(getContractsForAssetService("bad-id")).rejects.toMatchObject({ status: 400 });
  });

  it("trả về mọi hợp đồng chứa asset này, gắn isExpired", async () => {
    const expiredContract = makeContractDoc({ endDate: new Date(Date.now() - 86400000) });
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockResolvedValue([expiredContract]) };
    mockedContract.find.mockReturnValue(query);

    const result = await getContractsForAssetService(ASSET_ID_1);

    expect(result[0].isExpired).toBe(true);
  });
});

describe("getContractByIdService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("không tìm thấy → 404", async () => {
    mockedContract.findById.mockResolvedValue(null);
    await expect(getContractByIdService(CONTRACT_ID)).rejects.toMatchObject({ status: 404 });
  });
});

describe("updateContractService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("hợp đồng đã cancelled → 400, không cho sửa", async () => {
    mockedContract.findById.mockResolvedValue(makeContractDoc({ status: ContractStatus.CANCELLED }));
    await expect(updateContractService(CONTRACT_ID, { title: "Sửa" })).rejects.toMatchObject({ status: 400 });
  });

  it("đổi endDate → reset expiryAlertSentAt về null", async () => {
    const contractDoc = makeContractDoc({ expiryAlertSentAt: new Date() });
    mockedContract.findById.mockResolvedValue(contractDoc);
    const newEndDate = new Date(Date.now() + 90 * 86400000);

    await updateContractService(CONTRACT_ID, { endDate: newEndDate }, "user-2");

    expect(contractDoc.endDate).toBe(newEndDate);
    expect(contractDoc.expiryAlertSentAt).toBeNull();
  });

  it("đổi assets → chỉ kiểm tài sản MỚI thêm (DEV-153 L6-02)", async () => {
    const contractDoc = makeContractDoc();
    mockedContract.findById.mockResolvedValue(contractDoc);
    mockActiveAssets([ASSET_ID_2]);

    await updateContractService(CONTRACT_ID, { assets: [ASSET_ID_1, ASSET_ID_2] }, "user-2");

    expect(mockedAsset.find).toHaveBeenCalledWith({ _id: { $in: [ASSET_ID_2] }, isActive: true });
    expect(contractDoc.assets).toEqual([ASSET_ID_1, ASSET_ID_2]);
  });

  it("DEV-153 (L6-02): giữ nguyên danh sách có tài sản đã xoá mềm vẫn sửa được thông tin khác (không gọi kiểm tài sản)", async () => {
    const contractDoc = makeContractDoc({ assets: [ASSET_ID_1, ASSET_ID_2] });
    mockedContract.findById.mockResolvedValue(contractDoc);

    await updateContractService(CONTRACT_ID, { title: "Tên mới", assets: [ASSET_ID_1, ASSET_ID_2] }, "user-2");

    expect(mockedAsset.find).not.toHaveBeenCalled();
    expect(contractDoc.title).toBe("Tên mới");
    expect(contractDoc.save).toHaveBeenCalled();
  });

  it("DEV-153 (L6-06): danh sách tài sản trùng được khử trùng", async () => {
    const contractDoc = makeContractDoc();
    mockedContract.findById.mockResolvedValue(contractDoc);
    mockActiveAssets([ASSET_ID_2]);

    await updateContractService(CONTRACT_ID, { assets: [ASSET_ID_2, ASSET_ID_2] }, "user-2");

    expect(contractDoc.assets).toEqual([ASSET_ID_2]);
  });

  it("DEV-153 (L6-05): đổi ngày kết thúc về trước ngày bắt đầu đã lưu → 400, không lưu", async () => {
    const contractDoc = makeContractDoc({ startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-06-01T00:00:00Z") });
    mockedContract.findById.mockResolvedValue(contractDoc);

    await expect(updateContractService(CONTRACT_ID, { endDate: new Date("2026-01-01T00:00:00Z") })).rejects.toMatchObject({ status: 400 });
    await expect(updateContractService(CONTRACT_ID, { startDate: new Date("2028-01-01T00:00:00Z") })).rejects.toMatchObject({ status: 400 });
    expect(contractDoc.save).not.toHaveBeenCalled();
  });
});

describe("isExpired theo ngày giờ VN (DEV-153 L6-09)", () => {
  afterEach(() => jest.useRealTimers());

  it("hợp đồng kết thúc 'hôm nay' (00:00Z) lúc 10:00 VN vẫn còn hiệu lực; sang ngày hôm sau mới hết hạn", async () => {
    jest.useFakeTimers();
    const endDate = new Date("2026-12-13T00:00:00Z"); // ngày 13/12 (07:00 VN)

    jest.setSystemTime(new Date("2026-12-13T03:00:00Z")); // 10:00 VN ngày 13/12
    mockedContract.findById.mockResolvedValue(makeContractDoc({ endDate }));
    expect((await getContractByIdService(CONTRACT_ID)).isExpired).toBe(false);

    jest.setSystemTime(new Date("2026-12-13T17:00:00Z")); // 00:00 VN ngày 14/12
    mockedContract.findById.mockResolvedValue(makeContractDoc({ endDate }));
    expect((await getContractByIdService(CONTRACT_ID)).isExpired).toBe(true);
  });

  it('lọc status="expired"/"active" dùng mốc 00:00 giờ VN của hôm nay', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-13T03:00:00Z"));
    const query: any = { populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue([]) };
    mockedContract.find.mockReturnValue(query);
    mockedContract.countDocuments.mockResolvedValue(0);

    await getAllContractsService({ status: "expired" });
    await getAllContractsService({ status: "active" });

    const startOfToday = new Date("2026-12-12T17:00:00Z"); // 00:00 VN ngày 13/12
    expect(mockedContract.find.mock.calls[0][0].endDate).toEqual({ $lt: startOfToday });
    expect(mockedContract.find.mock.calls[1][0].endDate).toEqual({ $gte: startOfToday });
  });
});

describe("cancelContractService (Roadmap B4)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("set đúng status/cancelledAt/cancelledBy/cancelReason", async () => {
    const contractDoc = makeContractDoc();
    mockedContract.findById.mockResolvedValue(contractDoc);

    await cancelContractService(CONTRACT_ID, "user-3", "Chấm dứt hợp tác với NCC");

    expect(contractDoc.status).toBe(ContractStatus.CANCELLED);
    expect(contractDoc.cancelledBy).toBe("user-3");
    expect(contractDoc.cancelledAt).toBeInstanceOf(Date);
    expect(contractDoc.cancelReason).toBe("Chấm dứt hợp tác với NCC");
  });

  it("hợp đồng đã cancelled → 400, không cho huỷ lại", async () => {
    mockedContract.findById.mockResolvedValue(makeContractDoc({ status: ContractStatus.CANCELLED }));
    await expect(cancelContractService(CONTRACT_ID, "user-1")).rejects.toMatchObject({ status: 400 });
  });
});

describe("restoreContractService (DEV-058)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("set status về ACTIVE, xoá cancelledAt/cancelledBy/cancelReason", async () => {
    const contractDoc = makeContractDoc({
      status: ContractStatus.CANCELLED,
      cancelledAt: new Date(),
      cancelledBy: "user-3",
      cancelReason: "Chấm dứt hợp tác với NCC",
    });
    mockedContract.findById.mockResolvedValue(contractDoc);

    await restoreContractService(CONTRACT_ID, "user-4");

    expect(contractDoc.status).toBe(ContractStatus.ACTIVE);
    expect(contractDoc.cancelledAt).toBeUndefined();
    expect(contractDoc.cancelledBy).toBeUndefined();
    expect(contractDoc.cancelReason).toBeUndefined();
    expect(contractDoc.updatedBy).toBe("user-4");
  });

  it("hợp đồng đang active (chưa huỷ) → 400, không cho khôi phục", async () => {
    mockedContract.findById.mockResolvedValue(makeContractDoc({ status: ContractStatus.ACTIVE }));
    await expect(restoreContractService(CONTRACT_ID, "user-1")).rejects.toMatchObject({ status: 400 });
  });
});

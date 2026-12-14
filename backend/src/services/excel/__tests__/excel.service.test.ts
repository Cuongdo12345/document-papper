import ExcelJS from "exceljs";

/**
 * DEV-025/ARCH-21 — regression test: `importDocumentsExcel()` trước đây đọc
 * `Document.findOne` (dò trùng lặp Proposal) TRƯỚC khi vào `withTransaction`
 * — window TOCTOU. Nay đọc lại NGAY BÊN TRONG transaction (`.session(session)`).
 * Mock toàn bộ Model + `withTransaction` — không dùng DB thật.
 *
 * `document.model.ts` export CẢ model Mongoose LẪN enum `DocumentCategory`
 * — factory thủ công (giữ enum thật qua `requireActual`, chỉ mock những gì
 * service dùng: `findOne`/`create`), tránh lỗi Jest automock vào nội bộ
 * Mongoose Model (đã gặp ở DEV-022, `assetAssignment.service.test.ts`).
 */
jest.mock("../../../models/documents/document.model", () => ({
  ...jest.requireActual("../../../models/documents/document.model"),
  Document: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock("../../../models/departments/department.model", () => ({
  __esModule: true,
  default: { find: jest.fn(), findById: jest.fn() },
}));
jest.mock("../../../models/importAudit/importhistory.model", () => ({
  ImportHistory: { create: jest.fn().mockResolvedValue({}) },
}));
jest.mock("../../../shared/utils/generateDocumentCode", () => ({
  generateDocumentCode: jest.fn().mockResolvedValue("PR-NOI-2026-0001"),
}));
jest.mock("../../../models/documents/documentVersion.model", () => ({
  DocumentVersion: { countDocuments: jest.fn(() => ({ session: jest.fn().mockResolvedValue(0) })), create: jest.fn().mockResolvedValue([{}]) },
}));
jest.mock("../../../shared/utils/withTransaction");

import { Document } from "../../../models/documents/document.model";
import Department from "../../../models/departments/department.model";
import { withTransaction } from "../../../shared/utils/withTransaction";
import { importDocumentsExcel } from "../excel.service";

const ADMIN_ACTOR = { isAdmin: true };

const mockedDocument = Document as any;
const mockedDepartment = Department as any;
const mockedWithTransaction = withTransaction as unknown as jest.Mock;

const FAKE_SESSION = { id: "fake-session" };

// `Document.findOne(...).sort(...).session(session)` (DEV-144: ưu tiên bản đang hiển thị). Trả về spy `session` để kiểm tra.
const mockFindOneResult = (value: unknown) => {
  const session = jest.fn().mockResolvedValue(value);
  mockedDocument.findOne.mockReturnValue({ sort: jest.fn().mockReturnValue({ session }) });
  return session;
};

// `withTransaction(fn)` thật sẽ mở session/transaction — mock chỉ gọi thẳng
// callback với 1 session giả, đúng pattern đã dùng ở assetAssignment test.
mockedWithTransaction.mockImplementation(async (fn: any) => fn(FAKE_SESSION));

const buildImportWorkbook = async (row: {
  subType: string;
  department: string;
  title: string;
  deviceName: string;
  createdAt: Date;
  quantity: number;
  unitPrice: number;
}) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sheet1");
  sheet.getRow(1).values = [
    ,
    "Mã giấy",
    "Loại giấy",
    "Khoa",
    "Tiêu đề",
    "Tên thiết bị",
    "Ngày đề xuất",
    "Số lượng",
    "Giá tiền",
    "Ghi chú",
    "Kiểm tra",
  ];
  sheet.getRow(2).values = [
    ,
    "",
    row.subType,
    row.department,
    row.title,
    row.deviceName,
    row.createdAt,
    row.quantity,
    row.unitPrice,
    "",
    "",
  ];
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

describe("importDocumentsExcel — dò trùng lặp Proposal trong transaction (DEV-025/ARCH-21)", () => {
  const rowInput = {
    subType: "PROPOSE_REPAIR",
    department: "Khoa Nội",
    title: "Đề xuất sửa máy X",
    deviceName: "Máy X",
    createdAt: new Date("2026-01-15T00:00:00.000Z"),
    quantity: 1,
    unitPrice: 100000,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockedWithTransaction.mockImplementation(async (fn: any) => fn(FAKE_SESSION));
    mockedDepartment.find.mockResolvedValue([
      { _id: "dept-noi", name: "Khoa Nội", code: "NOI" },
    ]);
  });

  it("đọc trùng lặp NGAY BÊN TRONG withTransaction (dùng đúng session), không phải trước", async () => {
    mockFindOneResult(null);
    mockedDocument.create.mockResolvedValue([
      { _id: "doc-1", meta: { items: [], totalAmount: 0 } },
    ]);

    const buffer = await buildImportWorkbook(rowInput);
    await importDocumentsExcel(buffer, "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(mockedWithTransaction).toHaveBeenCalledTimes(1);
    expect(mockedDocument.findOne).toHaveBeenCalledTimes(1);

    // Regression guard cốt lõi: nếu ai đó VÔ TÌNH đưa lại `Document.findOne`
    // ra NGOÀI `withTransaction` (quay lại bug ARCH-21), lệnh gọi
    // `findOne` sẽ xảy ra TRƯỚC `withTransaction` — invocationCallOrder sẽ
    // nhỏ hơn thay vì lớn hơn.
    const withTransactionOrder = mockedWithTransaction.mock.invocationCallOrder[0];
    const findOneOrder = mockedDocument.findOne.mock.invocationCallOrder[0];
    expect(findOneOrder).toBeGreaterThan(withTransactionOrder);

    // `.session(session)` phải nhận ĐÚNG session mà `withTransaction` cấp
    // cho callback (không phải session rời rạc/không có session).
    const sortResult = (mockedDocument.findOne.mock.results[0].value as any).sort.mock.results[0].value;
    const sessionCallArg = sortResult.session.mock.calls[0][0];
    expect(sessionCallArg).toBe(FAKE_SESSION);
  });

  it("proposal đã tồn tại (đọc được NGAY TRONG transaction) → update, KHÔNG tạo trùng lặp", async () => {
    const existingProposal = {
      _id: "doc-existing",
      meta: { items: [], totalAmount: 0 },
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    mockFindOneResult(existingProposal);

    const buffer = await buildImportWorkbook(rowInput);
    const result = await importDocumentsExcel(buffer, "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    expect(mockedDocument.create).not.toHaveBeenCalled();
    expect(existingProposal.save).toHaveBeenCalledWith({ session: FAKE_SESSION });
    // DEV-144: `meta` là Mixed — thiếu markModified thì save() không ghi gì.
    expect(existingProposal.markModified).toHaveBeenCalledWith("meta");
  });

  it("DEV-144: giấy đã duyệt/đã ẩn/đang duyệt → BỎ QUA dòng (báo ở errors), không save, không tạo trùng", async () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ workflowStatus: "approved" }, /đã duyệt/],
      [{ workflowStatus: "completed" }, /đã duyệt/],
      [{ isActive: false }, /ẩn/],
      [{ workflowStatus: "pending", workflowInstanceId: "wf-1" }, /quy trình/],
    ];
    for (const [patch, text] of cases) {
      const existing = {
        _id: "doc-existing",
        isActive: true,
        workflowStatus: "pending",
        meta: { items: [], totalAmount: 0 },
        markModified: jest.fn(),
        save: jest.fn(),
        ...patch,
      };
      mockFindOneResult(existing);

      const result = await importDocumentsExcel(await buildImportWorkbook(rowInput), "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

      expect(result).toMatchObject({ created: 0, updated: 0 });
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].message).toMatch(text);
      expect(existing.save).not.toHaveBeenCalled();
      expect(mockedDocument.create).not.toHaveBeenCalled();
    }
  });

  it("DEV-144: giấy nháp nhiều thiết bị → chỉ thay dòng trùng tên thiết bị, giữ dòng khác, tính lại tổng", async () => {
    const existing = {
      _id: "doc-existing",
      meta: {
        items: [
          { deviceName: "Máy X", quantity: 9, unitPrice: 1, totalPrice: 9 },
          { deviceName: "Máy Z", quantity: 1, unitPrice: 50, totalPrice: 50 },
        ],
        totalAmount: 59,
      },
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    mockFindOneResult(existing);

    await importDocumentsExcel(await buildImportWorkbook({ ...rowInput, deviceName: "Máy X" }), "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(existing.meta.items).toHaveLength(2);
    expect(existing.meta.items[0]).toMatchObject({ deviceName: "Máy X", quantity: 1, unitPrice: 100000, totalPrice: 100000 });
    expect(existing.meta.items[1]).toMatchObject({ deviceName: "Máy Z", totalPrice: 50 });
    expect(existing.meta.totalAmount).toBe(100050);
  });

  it("proposal chưa tồn tại → create, không gọi update/save", async () => {
    mockFindOneResult(null);
    mockedDocument.create.mockResolvedValue([
      { _id: "doc-1", meta: { items: [], totalAmount: 0 } },
    ]);

    const buffer = await buildImportWorkbook(rowInput);
    const result = await importDocumentsExcel(buffer, "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    expect(mockedDocument.create).toHaveBeenCalledTimes(1);
  });
});

describe("importDocumentsExcel — khoa đã xoá mềm (BR-06/DEV-100)", () => {
  const rowInput = {
    subType: "PROPOSE_REPAIR",
    department: "Khoa Nội",
    title: "Đề xuất sửa máy X",
    deviceName: "Máy X",
    createdAt: new Date("2026-01-15T00:00:00.000Z"),
    quantity: 1,
    unitPrice: 100000,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockedWithTransaction.mockImplementation(async (fn: any) => fn(FAKE_SESSION));
  });

  it("tên khoa chỉ khớp khoa ĐÃ XOÁ → lỗi \"đã bị xoá\" theo dòng, KHÔNG tạo tài liệu", async () => {
    mockedDepartment.find.mockResolvedValue([{ _id: "dept-noi", name: "Khoa Nội", code: "NOI", isActive: false }]);

    const result = await importDocumentsExcel(await buildImportWorkbook(rowInput), "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(result.created).toBe(0);
    expect(result.errors).toEqual([{ row: 2, message: `Khoa/phòng "Khoa Nội" đã bị xoá (ngừng hoạt động)` }]);
    expect(mockedDocument.create).not.toHaveBeenCalled();
  });

  it("tên khoa trùng 1 khoa đã xoá VÀ 1 khoa đang hoạt động → dùng khoa đang hoạt động", async () => {
    // Khoa đang hoạt động đứng TRƯỚC trong kết quả query: nếu map ghi đè theo thứ tự, khoa đã xoá sẽ thắng.
    mockedDepartment.find.mockResolvedValue([
      { _id: "dept-noi-moi", name: "Khoa Nội", code: "NOI2", isActive: true },
      { _id: "dept-noi-cu", name: "khoa nội", code: "NOI", isActive: false },
    ]);
    mockFindOneResult(null);
    mockedDocument.create.mockResolvedValue([{ _id: "doc-1", meta: { items: [], totalAmount: 0 } }]);

    const result = await importDocumentsExcel(await buildImportWorkbook(rowInput), "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(result.errors).toEqual([]);
    expect(result.created).toBe(1);
    expect(mockedDocument.create.mock.calls[0][0][0].department).toBe("dept-noi-moi");
  });

  it("DEV-150 (L3-04): người nhập không phải ADMIN chỉ nhập được cho khoa của mình — dòng khoa khác bị báo lỗi, không ghi", async () => {
    mockedDepartment.find.mockResolvedValue([{ _id: "dept-noi", name: "Khoa Nội", code: "NOI", isActive: true }]);
    mockFindOneResult(null);
    const buffer = await buildImportWorkbook(rowInput);

    const other = await importDocumentsExcel(buffer, "user-1", {
      actor: { isAdmin: false, callerDepartment: "dept-khac" },
      fileName: "test.xlsx",
    });
    expect(other.created).toBe(0);
    expect(other.errors).toHaveLength(1);
    expect(other.errors[0].message).toMatch(/không có quyền nhập giấy cho khoa/);
    expect(mockedDocument.create).not.toHaveBeenCalled();

    const noDepartment = await importDocumentsExcel(buffer, "user-1", { actor: { isAdmin: false }, dryRun: true });
    expect(noDepartment.errors).toHaveLength(1); // thiếu khoa → fail-closed

    mockedDocument.create.mockResolvedValue([{ _id: "doc-1", meta: { items: [], totalAmount: 0 } }]);
    const own = await importDocumentsExcel(buffer, "user-1", {
      actor: { isAdmin: false, callerDepartment: "dept-noi" },
      fileName: "test.xlsx",
    });
    expect(own.errors).toEqual([]);
    expect(own.created).toBe(1);

    mockedDocument.create.mockClear();
    const allDepartments = await importDocumentsExcel(buffer, "user-1", {
      actor: { isAdmin: false, canCreateAllDepartments: true, callerDepartment: "dept-khac" },
      fileName: "test.xlsx",
    });
    expect(allDepartments.created).toBe(1);
  });

  it("DEV-150 (L3-03): dò giấy trùng theo NGÀY giờ VN, không theo đúng thời điểm", async () => {
    mockFindOneResult(null);
    await importDocumentsExcel(await buildImportWorkbook(rowInput), "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    const filter = mockedDocument.findOne.mock.calls[0][0];
    // rowInput.createdAt = 2026-01-15 (ô ngày của Excel) → cả ngày 15/01/2026 giờ VN: [14/01 17:00Z, 15/01 17:00Z)
    expect(filter.createdAt.$gte.toISOString()).toBe("2026-01-14T17:00:00.000Z");
    expect(filter.createdAt.$lt.toISOString()).toBe("2026-01-15T17:00:00.000Z");
  });

  it("DEV-150 (L3-04): nhánh cập nhật lưu bản cũ vào lịch sử phiên bản", async () => {
    const { DocumentVersion } = jest.requireMock("../../../models/documents/documentVersion.model");
    const existing = {
      _id: "doc-existing",
      title: "Đề xuất sửa máy X",
      meta: { items: [{ deviceName: "Máy X", quantity: 9, unitPrice: 1, totalPrice: 9 }], totalAmount: 9 },
      createdBy: "creator",
      createdAt: new Date("2026-01-15T00:00:00.000Z"),
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    mockFindOneResult(existing);

    await importDocumentsExcel(await buildImportWorkbook(rowInput), "user-1", { actor: ADMIN_ACTOR, fileName: "test.xlsx" });

    expect(DocumentVersion.create).toHaveBeenCalledTimes(1);
    const [[version], opts] = DocumentVersion.create.mock.calls[0];
    expect(version).toMatchObject({ document: "doc-existing", versionNumber: 1, editedBy: "creator" });
    expect(version.meta.items[0]).toMatchObject({ quantity: 9, totalPrice: 9 }); // bản CŨ, không phải bản đã cập nhật
    expect(opts).toEqual({ session: FAKE_SESSION });
    expect((existing as any).updatedBy).toBe("user-1");
  });
});

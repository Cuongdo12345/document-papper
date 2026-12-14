import ExcelJS from "exceljs";
import { PassThrough } from "stream";

/**
 * File mẫu import tài liệu (`getImportExcelTemplate`) — kiểm tra: mẫu khớp validator header, không có dòng dữ
 * liệu mồ côi (import không tạo giấy từ dòng ví dụ), có danh sách chọn khoa/loại giấy, và import đọc được
 * cả tên tiếng Việt của loại giấy lẫn ô số có công thức.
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
jest.mock("../../../shared/utils/withTransaction");

import { Document } from "../../../models/documents/document.model";
import Department from "../../../models/departments/department.model";
import { withTransaction } from "../../../shared/utils/withTransaction";
import { getImportExcelTemplate, importDocumentsExcel } from "../excel.service";
import { IMPORT_COLUMNS, validateImportHeaderRow } from "../../../shared/helpers/importHeaderValidator.helper";
import { resolveProposalSubType } from "../../../shared/constants/excel.constants";

const ADMIN_ACTOR = { isAdmin: true };

const mockedDocument = Document as any;
const mockedDepartment = Department as any;
(withTransaction as unknown as jest.Mock).mockImplementation(async (fn: any) => fn({ id: "session" }));

const NOI = { _id: "dept-noi", name: "Khoa Nội", code: "NOI", isActive: true };
const NGOAI = { _id: "dept-ngoai", name: "Khoa Ngoại", code: "NGOAI", isActive: true };

/** Gọi hàm tạo mẫu với `res` giả (stream), trả buffer file và workbook đã đọc lại. */
const downloadTemplate = async () => {
  mockedDepartment.find.mockReturnValue({ sort: () => ({ lean: async () => [NGOAI, NOI] }) });
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  stream.on("data", (c: Buffer) => chunks.push(c));
  const res: any = Object.assign(stream, { setHeader: jest.fn(), headersSent: false });
  await getImportExcelTemplate(res);
  const buffer = Buffer.concat(chunks);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  return { buffer, workbook };
};

describe("getImportExcelTemplate — file mẫu import tài liệu", () => {
  it("sheet ĐẦU TIÊN là \"Import\", tiêu đề khớp đúng validator và import không báo lệch cột", async () => {
    const { workbook } = await downloadTemplate();

    expect(workbook.worksheets[0].name).toBe("Import");
    expect(workbook.worksheets.map((w) => w.name)).toEqual(["Import", "Hướng dẫn", "Ví dụ", "Danh mục khoa"]);
    expect(() => validateImportHeaderRow(workbook.worksheets[0])).not.toThrow();
    IMPORT_COLUMNS.forEach(({ index, header }) => expect(workbook.worksheets[0].getRow(1).getCell(index).value).toBe(header));
  });

  it("sheet Import KHÔNG có dòng dữ liệu nào (rowCount = 1) → import file mẫu trắng tạo 0 giấy", async () => {
    const { buffer, workbook } = await downloadTemplate();

    expect(workbook.worksheets[0].rowCount).toBe(1);

    mockedDepartment.find.mockResolvedValue([]);
    const result = await importDocumentsExcel(buffer, "user-1", { actor: ADMIN_ACTOR, dryRun: true });
    expect(result).toMatchObject({ totalRows: 0, created: 0, errors: [] });
  });

  it("có sheet Danh mục khoa (đúng tên các khoa đang hoạt động) và danh sách chọn ở cột Loại giấy / Khoa", async () => {
    const { workbook } = await downloadTemplate();

    const deptSheet = workbook.getWorksheet("Danh mục khoa")!;
    expect([deptSheet.getCell("A2").value, deptSheet.getCell("A3").value]).toEqual(["Khoa Ngoại", "Khoa Nội"]);
    expect(mockedDepartment.find).toHaveBeenCalledWith({ isActive: { $ne: false } }, { name: 1 });

    const imports = workbook.worksheets[0] as any;
    const models = Object.values(imports.dataValidations.model) as any[];
    expect(models.some((v) => v.type === "list" && String(v.formulae[0]).includes("Đề xuất mực in"))).toBe(true);
    expect(models.some((v) => v.type === "list" && String(v.formulae[0]).includes("'Danh mục khoa'!$A$2:$A$3"))).toBe(true);
  });

  it("tiêu đề cột bắt buộc (xanh) khác cột không bắt buộc (xám) và có chú thích khi rê chuột", async () => {
    const { workbook } = await downloadTemplate();
    const header = workbook.worksheets[0].getRow(1);

    const fill = (col: number) => (header.getCell(col).fill as any).fgColor.argb;
    expect(fill(2)).not.toBe(fill(1)); // Loại giấy (bắt buộc) ≠ Mã giấy (không bắt buộc)
    expect(fill(9)).toBe(fill(1)); // Ghi chú cũng là cột không bắt buộc
    expect(header.getCell(3).note).toBeTruthy();
  });
});

describe("importDocumentsExcel — đọc file làm từ mẫu mới", () => {
  // DEV-144 (T1): test này chập chờn (đỏ 1/3 lần) vì mỗi lần `fillRow` dựng lại cả file mẫu bằng ExcelJS (~1 giây/lần, chậm hơn
  // khi cả bộ jest chạy song song) → vượt timeout mặc định 5 giây. Dựng mẫu 1 LẦN, và nới timeout cho cả nhóm.
  jest.setTimeout(30_000);
  let templateBuffer: Buffer;
  beforeAll(async () => {
    templateBuffer = (await downloadTemplate()).buffer;
  });

  const fillRow = async (values: unknown[]) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(templateBuffer as any);
    const sheet = workbook.worksheets[0];
    sheet.getRow(2).values = [, ...values] as any;
    return Buffer.from(await workbook.xlsx.writeBuffer());
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // `findOne` vừa dùng được kiểu `await findOne(...).sort(...)` (dry-run) vừa kiểu `.sort(...).session(...)` (trong transaction).
    const emptyQuery: any = { session: async () => null, then: (resolve: any) => Promise.resolve(null).then(resolve) };
    emptyQuery.sort = () => emptyQuery;
    mockedDocument.findOne.mockReturnValue(emptyQuery);
    mockedDocument.create.mockResolvedValue([{ _id: "new-doc" }]);
  });

  it("nhận tên tiếng Việt của loại giấy (từ danh sách chọn) và ô số là công thức", async () => {
    const buffer = await fillRow([
      "", "Đề xuất mua sắm", "Khoa Nội", "Dự trù tháng 9", "Chuột", new Date(Date.UTC(2026, 8, 15)),
      { formula: "1+1", result: 2 }, { formula: "250000*2", result: 500000 }, "", "",
    ]);
    mockedDepartment.find.mockResolvedValue([NOI]);

    const result = await importDocumentsExcel(buffer, "user-1", { actor: ADMIN_ACTOR });

    expect(result.errors).toEqual([]);
    expect(result.created).toBe(1);
    const created = mockedDocument.create.mock.calls[0][0][0];
    expect(created.subType).toBe("PROPOSE_PROCUREMENT");
    expect(created.meta.items[0]).toMatchObject({ quantity: 2, unitPrice: 500000, totalPrice: 1000000 });
    expect(created.meta.totalAmount).toBe(1000000);
  });

  it("vẫn nhận mã cũ PROPOSE_INK; loại giấy lạ vẫn báo \"không hợp lệ\" (không bị nuốt thành \"thiếu\")", async () => {
    const inkFile = await fillRow(["", "PROPOSE_INK", "Khoa Nội", "Mực", "Mực HP", new Date(Date.UTC(2026, 8, 1)), 1, 1000, "", ""]);
    const badFile = await fillRow(["", "Đề xuất lạ", "Khoa Nội", "X", "Y", new Date(Date.UTC(2026, 8, 1)), 1, 1000, "", ""]);
    mockedDepartment.find.mockResolvedValue([NOI]); // đặt SAU `fillRow` (hàm này dùng chung mock `find` để dựng mẫu)

    const ok = await importDocumentsExcel(inkFile, "user-1", { actor: ADMIN_ACTOR, dryRun: true });
    expect(ok).toMatchObject({ created: 1, errors: [] });

    const bad = await importDocumentsExcel(badFile, "user-1", { actor: ADMIN_ACTOR, dryRun: true });
    expect(bad.errors).toEqual([{ row: 2, message: "Loại giấy không hợp lệ" }]);
  });
});

describe("resolveProposalSubType", () => {
  it.each([
    ["Đề xuất sửa chữa", "PROPOSE_REPAIR"],
    ["  đề xuất MỰC   in ", "PROPOSE_INK"],
    ["PROPOSE_PROCUREMENT", "PROPOSE_PROCUREMENT"],
    ["propose_ink", "PROPOSE_INK"],
  ])("%s → %s", (input, expected) => expect(resolveProposalSubType(input)).toBe(expected));

  it.each([[""], [undefined], [null], ["Đề xuất lạ"], ["CHECK_DAMAGE"]])("%p → không nhận ra", (input) =>
    expect(resolveProposalSubType(input)).toBeUndefined(),
  );
});

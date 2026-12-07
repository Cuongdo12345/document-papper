/**
 * DEV-130 (đợt 3, 2026-12-04) — E2E: `previewSupplierStatement` đọc khoa THẬT trong MongoDB in-memory
 * (tên gọi khác), KHÔNG ghi gì vào DB. Kiểm: gán khoa theo `aliases` của khoa đang hoạt động; khoa đã xoá mềm
 * không còn giữ tên; khoa cũ chưa có trường `aliases` không làm hỏng việc đọc; DB không đổi sau khi xem trước.
 */
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import Department from "../../models/departments/department.model";
import { Document } from "../../models/documents/document.model";
import { SupplierStatement } from "../../models/supplierStatements/supplierStatement.model";
import { SupplierStatementLine } from "../../models/supplierStatements/supplierStatementLine.model";
import { previewSupplierStatement } from "../../services/documents/supplierStatementPreview";
import { parseStatementMeta } from "../../services/documents/statementMeta.validator";
import { buildStatementMetaInput } from "../../services/documents/supplierStatementPreview";
import {
  LINH_KIEN,
  VPP,
  buildStatementWorkbook,
  d,
} from "../../services/documents/__tests__/supplierStatementTestFile";

describe("E2E — Xem trước bảng kê (DEV-130 đợt 3)", () => {
  let kdId: string;
  let ptcktId: string;

  const file = () =>
    buildStatementWorkbook([
      {
        name: VPP,
        rows: [
          { date: d(2026, 5, 4), dept: "Dược", desc: "Mực sạc", unit: "hộp", qty: 2, price: 120_000 },
          { date: d(2026, 5, 4), dept: "dược,  THU PHÍ", desc: "Sửa chữa mạng", qty: 1, price: 500_001 },
          { date: d(2026, 5, 5), dept: "Khoa đã xoá", desc: "Nẹp 2F", qty: 1, price: 85_000 },
          { date: d(2026, 5, 5), dept: "Khoa cũ", desc: "Chuột B100", qty: 1, price: 100_000 },
        ],
        pdfTotal: 925_001,
      },
      { name: LINH_KIEN, rows: [], pdfTotal: 0 },
    ]);

  beforeAll(async () => {
    await startE2EDatabase();
    const [kd, ptckt] = await Department.create([
      { code: "KD", name: "Khoa Dược", aliases: ["Dược"] },
      { code: "PTCKT", name: "Phòng Tài chính Kế toán", aliases: ["Thu Phí"] },
    ]);
    kdId = String(kd._id);
    ptcktId = String(ptckt._id);
    // Khoa đã xoá mềm vẫn giữ tên cũ trong DB nhưng KHÔNG được dùng để đối chiếu.
    await Department.create({ code: "DEL", name: "Khoa đã xoá", aliases: ["Khoa đã xoá"], isActive: false });
    // Khoa cũ chưa từng có trường `aliases`.
    await Department.collection.insertOne({ code: "OLD", name: "Khoa cũ", isActive: true, createdAt: new Date() });
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("gán khoa theo tên gọi khác của khoa đang hoạt động; chia đều nhiều khoa", async () => {
    const p = await previewSupplierStatement(await file(), "Bang ke cong no Thang 05-2026.xlsx");
    expect(p.errorCount).toBe(0);
    expect(p.lines[0].allocations).toEqual([{ department: kdId, amount: 240_000 }]);
    // 500.001 chia 2: phần lẻ vào khoa đầu (KD)
    expect(p.lines[1].allocations).toEqual([
      { department: kdId, amount: 250_001 },
      { department: ptcktId, amount: 250_000 },
    ]);
  });

  it("khoa đã xoá mềm / khoa không có tên gọi khác → dòng chưa gán, chặn xác nhận, vẫn lưu nháp được", async () => {
    const p = await previewSupplierStatement(await file(), "Bang ke cong no Thang 05-2026.xlsx");
    expect(p.lines[2].allocations).toEqual([]);
    expect(p.lines[3].allocations).toEqual([]);
    expect(p.unassignedCount).toBe(2);
    expect(p.canSave).toBe(true);
    expect(p.canConfirm).toBe(false);
    expect(() =>
      parseStatementMeta(buildStatementMetaInput(p, { id: kdId, name: "Cường Thịnh" })),
    ).not.toThrow();
  });

  it("xem trước KHÔNG ghi gì vào DB (không có tài liệu, khoa không đổi)", async () => {
    const before = await Department.find().select("code aliases updatedAt").lean();
    await previewSupplierStatement(await file(), "Bang ke cong no Thang 05-2026.xlsx");
    expect(await Document.countDocuments()).toBe(0);
    // DEV-133: bảng kê nay ở bảng riêng — cũng không được ghi gì.
    expect(await SupplierStatement.countDocuments()).toBe(0);
    expect(await SupplierStatementLine.countDocuments()).toBe(0);
    expect(await Department.find().select("code aliases updatedAt").lean()).toEqual(before);
  });
});

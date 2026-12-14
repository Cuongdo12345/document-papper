/**
 * DEV-150 (Đợt 3 rà soát) — E2E qua HTTP THẬT (supertest + MongoDB in-memory) cho nhập Excel đề xuất:
 *  - L3-02: ô ngày kiểu SỐ (serial) không còn lệch 1 ngày (05/09/2026 → đúng ngày 05/09 giờ VN, không phải 04/09 23:53).
 *  - L3-03: dò giấy trùng theo NGÀY giờ VN → dòng Excel cập nhật đúng giấy lập trên web (mang giờ lập khác 07:00).
 *  - L3-04: người nhập (IT, không phải ADMIN) chỉ nhập được cho khoa của mình; nhánh cập nhật ghi lịch sử phiên bản.
 * CLAUDE.md §18: route nhập vẫn kiểm 401 (không token) / 403 (USER thiếu DOCUMENT_EXCEL_IMPORT).
 */
import request from "supertest";
import ExcelJS from "exceljs";
import { Types } from "mongoose";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document, DocumentCategory } from "../../models/documents/document.model";
import { DocumentVersion } from "../../models/documents/documentVersion.model";
import { IMPORT_COLUMNS } from "../../shared/helpers/importHeaderValidator.helper";

const PASSWORD = "Password123";
const IMPORT_URL = "/api/export/import-proposal";
/** Số serial Excel của 05/09/2026. */
const SERIAL_05_09_2026 = 46270;

describe("E2E — DEV-150: nhập Excel đề xuất (ngày, dò trùng theo ngày, quyền theo khoa)", () => {
  let app: import("express").Express;
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    const { deptA } = await seedDepartments();
    await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin A", roleId: roleIds.ADMIN, departmentId: deptA });
    await seedUser({ username: "it_a", password: PASSWORD, fullName: "IT khoa A", roleId: roleIds.IT, departmentId: deptA });
    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    for (const u of ["admin_a", "it_a", "user_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  const buildFile = async (rows: Array<{ department: string; title: string; device: string; date: unknown }>) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sheet1");
    ws.addRow(IMPORT_COLUMNS.map((c) => c.header));
    for (const r of rows) ws.addRow(["", "PROPOSE_INK", r.department, r.title, r.device, r.date, 1, 100, "", ""]);
    return Buffer.from(await wb.xlsx.writeBuffer());
  };

  const importFile = (who: string | null, file: Buffer) => {
    const req = request(app).post(IMPORT_URL);
    return (who ? req.set(as(who)) : req).attach("file", file, {
      filename: "de-xuat.xlsx",
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  };

  it("không token -> 401; USER thiếu quyền nhập Excel -> 403", async () => {
    const file = await buildFile([{ department: "Khoa A (test)", title: "Quyền", device: "Máy", date: SERIAL_05_09_2026 }]);
    expect((await importFile(null, file)).status).toBe(401);
    expect((await importFile("user_a", file)).status).toBe(403);
    expect(await Document.countDocuments({ title: "Quyền" })).toBe(0);
  });

  it("L3-02: ô ngày kiểu số serial -> đúng ngày 05/09/2026 (07:00 giờ VN), không lệch về 04/09", async () => {
    const res = await importFile("admin_a", await buildFile([{ department: "Khoa A (test)", title: "Đề xuất serial", device: "Máy serial", date: SERIAL_05_09_2026 }]));
    expect(res.body.data).toMatchObject({ created: 1, errors: [] });
    const doc = await Document.findOne({ title: "Đề xuất serial" }).lean();
    expect(new Date(doc!.createdAt as Date).toISOString()).toBe("2026-09-05T00:00:00.000Z");
  });

  it("L3-02: chuỗi '5/9/2026' và '05/09/2026' cho cùng một thời điểm (nhập lại không tạo giấy trùng)", async () => {
    const first = await importFile("admin_a", await buildFile([{ department: "Khoa A (test)", title: "Đề xuất chuỗi", device: "Máy chuỗi", date: "5/9/2026" }]));
    expect(first.body.data).toMatchObject({ created: 1, updated: 0 });
    const second = await importFile("admin_a", await buildFile([{ department: "Khoa A (test)", title: "Đề xuất chuỗi", device: "Máy chuỗi", date: "05/09/2026" }]));
    expect(second.body.data).toMatchObject({ created: 0, updated: 1 });
    expect(await Document.countDocuments({ title: "Đề xuất chuỗi" })).toBe(1);
  });

  it("L3-03 + L3-04: giấy lập trên web giữa ngày (13:45 giờ VN) vẫn được dòng Excel cùng ngày cập nhật; bản cũ vào lịch sử phiên bản", async () => {
    const web = await request(app)
      .post("/api/documents/proposal")
      .set(as("admin_a"))
      .send({
        category: DocumentCategory.PROPOSAL,
        subType: "PROPOSE_INK",
        title: "Đề xuất lập trên web",
        department: (await Document.db.collection("departments").findOne({ code: "KHOA-A" }))!._id.toString(),
        meta: { items: [{ deviceName: "Máy web", quantity: 9, unitPrice: 1, totalPrice: 9 }], totalAmount: 9 },
      });
    expect(web.status).toBe(201);
    // 13:45 giờ VN ngày 05/09/2026 = 06:45Z
    await Document.collection.updateOne({ _id: new Types.ObjectId(web.body.data._id) }, { $set: { createdAt: new Date("2026-09-05T06:45:00.000Z") } }); // createdAt là immutable với Mongoose → ghi thẳng collection

    const res = await importFile("admin_a", await buildFile([{ department: "Khoa A (test)", title: "Đề xuất lập trên web", device: "Máy web", date: "05/09/2026" }]));
    expect(res.body.data).toMatchObject({ created: 0, updated: 1, errors: [] });
    expect(await Document.countDocuments({ title: "Đề xuất lập trên web" })).toBe(1);

    const doc = await Document.findById(web.body.data._id).lean();
    expect((doc!.meta as any).items[0]).toMatchObject({ deviceName: "Máy web", quantity: 1, unitPrice: 100, totalPrice: 100 });
    const versions = await DocumentVersion.find({ document: web.body.data._id }).lean();
    expect(versions).toHaveLength(1);
    expect((versions[0].meta as any).items[0]).toMatchObject({ quantity: 9, totalPrice: 9 }); // bản cũ trước khi nhập đè
    expect(String(doc!.updatedBy)).toBe(String((await Document.db.collection("users").findOne({ username: "admin_a" }))!._id));
  });

  it("L3-04: IT (không phải ADMIN) nhập được cho khoa của mình, nhưng dòng của khoa khác bị báo lỗi và không ghi", async () => {
    const res = await importFile(
      "it_a",
      await buildFile([
        { department: "Khoa A (test)", title: "Đề xuất IT khoa A", device: "Máy IT A", date: "05/09/2026" },
        { department: "Khoa B (test)", title: "Đề xuất IT khoa B", device: "Máy IT B", date: "05/09/2026" },
      ]),
    );
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ created: 1, updated: 0 });
    expect(res.body.data.errors).toHaveLength(1);
    expect(res.body.data.errors[0]).toMatchObject({ row: 3 });
    expect(res.body.data.errors[0].message).toMatch(/không có quyền nhập giấy cho khoa/);
    expect(await Document.countDocuments({ title: "Đề xuất IT khoa A" })).toBe(1);
    expect(await Document.countDocuments({ title: "Đề xuất IT khoa B" })).toBe(0);
  });

  it("L3-04: ADMIN nhập được cho mọi khoa", async () => {
    const res = await importFile("admin_a", await buildFile([{ department: "Khoa B (test)", title: "Đề xuất admin khoa B", device: "Máy B", date: "05/09/2026" }]));
    expect(res.body.data).toMatchObject({ created: 1, errors: [] });
  });
});

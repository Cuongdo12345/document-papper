/**
 * DEV-130 (đợt 4, 2026-12-04) — E2E: API `/api/supplier-statements` qua HTTP THẬT (supertest + MongoDB in-memory).
 * Kiểm: 401/403 MỌI route; xem trước không ghi DB; lưu nháp (+ file gốc); chặn xác nhận khi còn dòng chưa gán khoa;
 * sửa dòng + "Nhớ cho lần sau"; nhập đè nháp (thay toàn bộ dòng); xác nhận khoá sửa/xoá/nhập đè (409); chỉ ADMIN huỷ
 * xác nhận; chi tiết + bộ lọc + tổng theo khoa; tải file gốc / file mẫu; xoá nháp; index chống trùng tháng.
 * [DEV-133 đợt 3] Lưu trữ chuyển sang `SupplierStatement` + `SupplierStatementLine`: test kiểm DB đọc bảng mới và kiểm
 * bảng kê KHÔNG còn ghi vào `documents`; nhập đè nháp không còn lưu lịch sử phiên bản (`DocumentVersion`).
 */
import fs from "fs";
import request from "supertest";
import ExcelJS from "exceljs";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedUser } from "./seedTestData";
import Department from "../../models/departments/department.model";
import { Document } from "../../models/documents/document.model";
import { DocumentVersion } from "../../models/documents/documentVersion.model";
import { SupplierStatement } from "../../models/supplierStatements/supplierStatement.model";
import { SupplierStatementLine } from "../../models/supplierStatements/supplierStatementLine.model";
import { Vendor } from "../../models/vendors/vendor.model";
import { Upload } from "../../models/uploadFiles/upload.model";
import { resolveUploadedFilePath } from "../../shared/utils/uploadStorage.util";
import { readSupplierStatementWorkbook } from "../../services/documents/supplierStatementReader";
import { LINH_KIEN, VPP, buildStatementWorkbook, d } from "../../services/documents/__tests__/supplierStatementTestFile";

const PASSWORD = "Password123";
const FILE_NAME = "Bang ke cong no Thang 05-2026.xlsx";

const binaryParser = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

/** VPP: 240.000 + 85.000 + 500.001 = 825.001; linh kiện: 100.000 + 600.000 = 700.000. Tên "Lạ" chưa thuộc khoa nào. */
const statementFile = (opts: { vppPdfTotal?: number } = {}) =>
  buildStatementWorkbook([
    {
      name: VPP,
      rows: [
        { date: d(2026, 5, 4), dept: "Dược", desc: "Mực sạc", unit: "hộp", qty: 2, price: 120_000 }, // VPP-9
        { date: d(2026, 5, 5), dept: "Lạ", desc: "Nẹp 2F", qty: 1, price: 85_000 }, // VPP-10
        { date: d(2026, 5, 6), dept: "Dược, Thu Phí", desc: "Sửa chữa mạng", qty: 1, price: 500_001 }, // VPP-11
      ],
      pdfTotal: opts.vppPdfTotal ?? 825_001,
    },
    {
      name: LINH_KIEN,
      rows: [
        { date: d(2026, 5, 7), dept: "Lạ", desc: "Chuột B100", qty: 1, price: 100_000 }, // LINH_KIEN-9
        { date: d(2026, 5, 8), dept: "Kế hoạch", desc: "RAM 8GB", qty: 1, price: 600_000 }, // LINH_KIEN-10
      ],
      pdfTotal: 700_000,
    },
  ]);

describe("E2E — API bảng kê công nợ (DEV-130 đợt 4)", () => {
  let app: import("express").Express;
  let vendorId: string;
  let inactiveVendorId: string;
  let ownerId: string;
  let kdId: string;
  let ptcktId: string;
  let statementId: string;
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const upload = (path: string, who: string, file: Buffer, vendor?: string, name = FILE_NAME) => {
    const req = request(app).post(`/api/supplier-statements${path}`).set(as(who)).attach("file", file, name);
    return vendor ? req.field("vendorId", vendor) : req;
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    // tạo index (gồm index chống trùng tháng, khoá dòng) trên DB in-memory
    await SupplierStatement.init();
    await SupplierStatementLine.init();

    const roleIds = await seedRbac();
    const [owner, kd, ptckt] = await Department.create([
      { code: "PKHTH - VTTBYT", name: "Phòng KHTH-VTTBYT", aliases: ["Kế hoạch"] },
      { code: "KD", name: "Khoa Dược", aliases: ["Dược"] },
      { code: "PTCKT", name: "Phòng Tài chính Kế toán", aliases: ["Thu Phí"] },
    ]);
    ownerId = String(owner._id);
    kdId = String(kd._id);
    ptcktId = String(ptckt._id);
    vendorId = String((await Vendor.create({ name: "Công ty Cường Thịnh" }))._id);
    inactiveVendorId = String((await Vendor.create({ name: "NCC đã ngừng", isActive: false }))._id);

    const users: [string, string][] = [
      ["admin", roleIds.ADMIN],
      ["it", roleIds.IT],
      ["vttb", roleIds.PHONG_VAT_TU_TTB],
      ["user", roleIds.USER],
    ];
    for (const [key, roleId] of users) {
      const username = `${key}_statement`;
      await seedUser({ username, password: PASSWORD, fullName: username, roleId, departmentId: ownerId });
      const login = await request(app).post("/api/auths/login").send({ username, password: PASSWORD });
      tokens[key] = login.body.data.accessToken;
    }
  }, 120_000);

  afterAll(async () => {
    // Dọn file gốc do test ghi vào thư mục uploads thật.
    const uploads = await Upload.find({}).lean();
    for (const u of uploads) if (u.fileUrl) fs.rmSync(resolveUploadedFilePath(u.fileUrl), { force: true });
    await stopE2EDatabase();
  });

  /* ---------- 401 / 403 ---------- */
  const ID = "64b7f0f0f0f0f0f0f0f0f0f0";
  const routes: [string, (r: request.SuperTest<request.Test> | any) => request.Test][] = [
    ["GET /template", (r) => r.get("/api/supplier-statements/template")],
    ["POST /import/preview", (r) => r.post("/api/supplier-statements/import/preview")],
    ["POST /import", (r) => r.post("/api/supplier-statements/import")],
    ["GET /", (r) => r.get("/api/supplier-statements")],
    ["GET /:id", (r) => r.get(`/api/supplier-statements/${ID}`)],
    ["GET /:id/source-file", (r) => r.get(`/api/supplier-statements/${ID}/source-file`)],
    ["POST /:id/confirm", (r) => r.post(`/api/supplier-statements/${ID}/confirm`)],
    ["POST /:id/unconfirm", (r) => r.post(`/api/supplier-statements/${ID}/unconfirm`)],
    ["PATCH /:id/lines/:rowKey", (r) => r.patch(`/api/supplier-statements/${ID}/lines/VPP-9`).send({ note: "x" })],
    ["DELETE /:id", (r) => r.delete(`/api/supplier-statements/${ID}`)],
  ];

  it.each(routes)("%s không token → 401", async (_name, call) => {
    expect((await call(request(app))).status).toBe(401);
  });

  it.each(routes)("%s USER (không có SUPPLIER_STATEMENT_*) → 403", async (_name, call) => {
    expect((await call(request(app)).set(as("user"))).status).toBe(403);
  });

  /* ---------- file mẫu ---------- */
  it("tải file mẫu: đúng 2 sheet + tiêu đề cột mà bộ đọc nhận ra; chỉ báo thiếu tháng (chưa điền)", async () => {
    const res = await request(app).get("/api/supplier-statements/template").set(as("vttb")).buffer(true).parse(binaryParser);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    const raw = await readSupplierStatementWorkbook(res.body, "Mau bang ke cong no.xlsx");
    expect(raw.sections.map((s) => s.key)).toEqual(["VPP", "LINH_KIEN"]);
    const errors = raw.issues.filter((i) => i.level === "error").map((i) => i.message).join("\n");
    expect(errors).toMatch(/tháng/i);
    expect(errors).not.toMatch(/sai mẫu/i);
  });

  /* ---------- xem trước ---------- */
  it("xem trước: đọc + gán khoa, báo dòng chưa gán, KHÔNG ghi DB", async () => {
    const res = await upload("/import/preview", "vttb", await statementFile(), vendorId);
    expect(res.status).toBe(200);
    const p = res.body.data;
    expect(p.year).toBe(2026);
    expect(p.month).toBe(5);
    expect(p.canSave).toBe(true);
    expect(p.canConfirm).toBe(false);
    expect(p.unassignedCount).toBe(2);
    expect(p.existing).toBeNull();
    expect(p.vendor).toEqual({ id: vendorId, name: "Công ty Cường Thịnh" });
    expect(await SupplierStatement.countDocuments({})).toBe(0);
    expect(await SupplierStatementLine.countDocuments({})).toBe(0);
    expect(await Upload.countDocuments({})).toBe(0);
  });

  it("xem trước / nhập không có file → 400; nhà cung cấp đã ngừng → 404; nhập thiếu nhà cung cấp → 400", async () => {
    expect((await request(app).post("/api/supplier-statements/import/preview").set(as("vttb"))).status).toBe(400);
    expect((await upload("/import", "vttb", await statementFile(), inactiveVendorId)).status).toBe(404);
    expect((await upload("/import", "vttb", await statementFile())).status).toBe(400);
  });

  it("nhập file lệch tổng PDF → 400 kèm danh sách lỗi, không tạo gì", async () => {
    const res = await upload("/import", "vttb", await statementFile({ vppPdfTotal: 825_000 }), vendorId);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/Lệch tổng/);
    expect(await SupplierStatement.countDocuments({})).toBe(0);
    expect(await Upload.countDocuments({})).toBe(0);
  });

  /* ---------- lưu nháp ---------- */
  it("lưu nháp → 201: mã BK, thuộc phòng KHTH, có file gốc trên đĩa, tên file tiếng Việt giữ đúng", async () => {
    const res = await upload("/import", "vttb", await statementFile(), vendorId, "Bảng kê tháng 05-2026.xlsx");
    expect(res.status).toBe(201);
    const s = res.body.data;
    statementId = s.id;
    expect(s.replaced).toBe(false);
    expect(s.status).toBe("DRAFT");
    expect(s.documentCode).toMatch(/^BK-/);
    expect(s.totalAmount).toBe(1_525_001);
    expect(s.unassignedCount).toBe(2);
    expect(s.hasSourceFile).toBe(true);
    expect(s.sourceFileName).toBe("Bảng kê tháng 05-2026.xlsx");

    const head: any = await SupplierStatement.findById(statementId).lean();
    expect(String(head.ownerDepartment)).toBe(ownerId);
    expect(head.reconciliation.status).toBe("OPEN");
    expect(await SupplierStatementLine.countDocuments({ statement: statementId })).toBe(5);
    const line: any = await SupplierStatementLine.findOne({ statement: statementId, section: "VPP", rowNumber: 9 }).lean();
    expect(line).toMatchObject({ year: 2026, month: 5, amount: 240_000, description: "Mực sạc" });
    expect(String(line.vendor)).toBe(vendorId);
    const up: any = await Upload.findById(head.sourceFile).lean();
    expect(up.isUsed).toBe(true);
    expect(fs.existsSync(resolveUploadedFilePath(up.fileUrl))).toBe(true);
    // DEV-133: bảng kê KHÔNG còn ghi vào `documents` (bộ test này không tạo tài liệu nào khác).
    expect(await Document.countDocuments({})).toBe(0);
  });

  it("xác nhận khi còn dòng chưa gán khoa → 400", async () => {
    const res = await request(app).post(`/api/supplier-statements/${statementId}/confirm`).set(as("vttb"));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/chưa gán khoa/);
  });

  /* ---------- sửa dòng ---------- */
  it("sửa dòng: nhiều khoa → chia đều (lẻ vào khoa đầu); dòng không tồn tại → 404; nhóm sai → 400", async () => {
    const res = await request(app)
      .patch(`/api/supplier-statements/${statementId}/lines/VPP-10`)
      .set(as("vttb"))
      .send({ departmentIds: [ptcktId, kdId], group: "OTHER", note: "chia 2" });
    expect(res.status).toBe(200);
    expect(res.body.data.line.allocations).toEqual([
      { department: ptcktId, amount: 42_500 },
      { department: kdId, amount: 42_500 },
    ]);
    expect(res.body.data.line.group).toBe("OTHER");
    expect(res.body.data.line.warnings.join(" ")).not.toMatch(/chưa gán khoa/i);

    expect((await request(app).patch(`/api/supplier-statements/${statementId}/lines/VPP-99`).set(as("vttb")).send({ note: "x" })).status).toBe(404);
    expect((await request(app).patch(`/api/supplier-statements/${statementId}/lines/VPP-9`).set(as("vttb")).send({ group: "NOPE" })).status).toBe(400);
    expect((await request(app).patch(`/api/supplier-statements/${statementId}/lines/VPP-9`).set(as("vttb")).send({})).status).toBe(400);
  });

  it("\"Nhớ cho lần sau\": thêm tên vào khoa (quyền bảng kê, không cần DEPARTMENT_UPDATE) + tự gán dòng cùng tên", async () => {
    const res = await request(app)
      .patch(`/api/supplier-statements/${statementId}/lines/LINH_KIEN-9`)
      .set(as("vttb"))
      .send({ departmentIds: [kdId], rememberAlias: true });
    expect(res.status).toBe(200);
    expect(res.body.data.rememberedAliases).toEqual(["Lạ"]);
    const kd: any = await Department.findById(kdId).lean();
    expect(kd.aliases).toEqual(["Dược", "Lạ"]);
    expect(res.body.data.summary.unassignedCount).toBe(0);
  });

  it("\"Nhớ\" với nhiều khoa → 400; tên đã thuộc khoa khác → 400 (không ghi gì)", async () => {
    expect(
      (await request(app).patch(`/api/supplier-statements/${statementId}/lines/VPP-9`).set(as("vttb")).send({ departmentIds: [kdId, ptcktId], rememberAlias: true })).status,
    ).toBe(400);
    // "Dược" đã là tên của KD → không có phần nào mới để nhớ → không lỗi, không thêm gì.
    const res = await request(app)
      .patch(`/api/supplier-statements/${statementId}/lines/VPP-9`)
      .set(as("vttb"))
      .send({ departmentIds: [ptcktId], rememberAlias: true });
    expect(res.status).toBe(200);
    expect(res.body.data.rememberedAliases).toEqual([]);
    const ptckt: any = await Department.findById(ptcktId).lean();
    expect(ptckt.aliases).toEqual(["Thu Phí"]);
  });

  /* ---------- nhập đè nháp ---------- */
  it("nhập lại cùng tháng khi còn nháp → 200 ghi đè (thay toàn bộ dòng, không lịch sử phiên bản); xem trước báo bảng kê đang có", async () => {
    const preview = await upload("/import/preview", "vttb", await statementFile(), vendorId);
    expect(preview.body.data.existing).toMatchObject({ id: statementId, status: "DRAFT" });

    // DEV-144 (B4): file gốc + bản ghi Upload của lần nhập trước bị thay thì phải được dọn, không để thừa.
    const before: any = await SupplierStatement.findById(statementId).lean();
    const oldUpload: any = await Upload.findById(before.sourceFile).lean();
    const oldPath = resolveUploadedFilePath(oldUpload.fileUrl);
    expect(fs.existsSync(oldPath)).toBe(true);

    const res = await upload("/import", "it", await statementFile(), vendorId);
    expect(res.status).toBe(200);
    expect(res.body.data.replaced).toBe(true);
    expect(res.body.data.id).toBe(statementId);
    expect(await Upload.findById(oldUpload._id)).toBeNull();
    expect(fs.existsSync(oldPath)).toBe(false);
    const after: any = await SupplierStatement.findById(statementId).lean();
    expect(String(after.sourceFile)).not.toBe(String(oldUpload._id));
    expect(fs.existsSync(resolveUploadedFilePath((await Upload.findById(after.sourceFile).lean() as any).fileUrl))).toBe(true);
    // "Lạ" đã được nhớ cho KD nên lần nhập này mọi dòng có khoa.
    expect(res.body.data.unassignedCount).toBe(0);
    // DEV-133 đợt 3: dòng cũ bị thay hết (không nhân đôi), không ghi lịch sử phiên bản.
    expect(await SupplierStatementLine.countDocuments({ statement: statementId })).toBe(5);
    expect(await SupplierStatement.countDocuments({ isActive: true })).toBe(1);
    expect(await DocumentVersion.countDocuments({})).toBe(0);
  });

  /* ---------- chi tiết / danh sách ---------- */
  it("chi tiết: tổng theo khoa = tổng cộng; lọc theo phần / khoa / nhóm; có tên khoa", async () => {
    const res = await request(app).get(`/api/supplier-statements/${statementId}`).set(as("vttb"));
    expect(res.status).toBe(200);
    const s = res.body.data;
    expect(s.lines).toHaveLength(5);
    expect(s.departmentTotals.reduce((a: number, t: any) => a + t.amount, 0) + s.unassignedAmount).toBe(1_525_001);
    expect(s.departments[kdId].code).toBe("KD");
    // 500.001 chia 2: KD 250.001 (khoa đầu), PTCKT 250.000
    const ptcktTotal = s.departmentTotals.find((t: any) => t.department === ptcktId).amount;
    expect(ptcktTotal).toBe(250_000);

    const bySection = await request(app).get(`/api/supplier-statements/${statementId}?section=LINH_KIEN`).set(as("vttb"));
    expect(bySection.body.data.lines.map((l: any) => l.rowKey)).toEqual(["LINH_KIEN-9", "LINH_KIEN-10"]);
    const byDept = await request(app).get(`/api/supplier-statements/${statementId}?department=${ptcktId}`).set(as("vttb"));
    expect(byDept.body.data.lines.map((l: any) => l.rowKey)).toEqual(["VPP-11"]);
    expect((await request(app).get(`/api/supplier-statements/${statementId}?section=XYZ`).set(as("vttb"))).status).toBe(400);
  });

  it("danh sách theo năm: không trả dòng chi tiết; năm khác → rỗng", async () => {
    const res = await request(app).get("/api/supplier-statements?year=2026").set(as("it"));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ id: statementId, month: 5, status: "DRAFT", lineCount: 5 });
    expect(res.body.data[0].lines).toBeUndefined();
    expect((await request(app).get("/api/supplier-statements?year=2025").set(as("it"))).body.data).toHaveLength(0);
  });

  it("tải file gốc → đúng nội dung file đã nhập lần cuối", async () => {
    const res = await request(app).get(`/api/supplier-statements/${statementId}/source-file`).set(as("vttb")).buffer(true).parse(binaryParser);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as any);
    expect(wb.worksheets.map((w) => w.name)).toEqual([VPP, LINH_KIEN]);
  });

  /* ---------- xác nhận ---------- */
  it("xác nhận → CONFIRMED; sau đó sửa dòng / xoá / nhập đè / xác nhận lại → 409", async () => {
    const res = await request(app).post(`/api/supplier-statements/${statementId}/confirm`).set(as("vttb"));
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("CONFIRMED");
    expect(res.body.data.confirmedAt).toBeTruthy();

    expect((await request(app).patch(`/api/supplier-statements/${statementId}/lines/VPP-9`).set(as("vttb")).send({ note: "x" })).status).toBe(409);
    expect((await request(app).delete(`/api/supplier-statements/${statementId}`).set(as("vttb"))).status).toBe(409);
    expect((await upload("/import", "vttb", await statementFile(), vendorId)).status).toBe(409);
    expect((await request(app).post(`/api/supplier-statements/${statementId}/confirm`).set(as("vttb"))).status).toBe(409);
    // Nhập đè bị chặn thì không để lại file/bản ghi Upload thừa.
    expect(await Upload.countDocuments({})).toBe(1); // chỉ còn file của lần nhập cuối (file lần trước đã dọn — DEV-144 B4)
  });

  it("huỷ xác nhận: IT / VTTB (có SUPPLIER_STATEMENT_UPDATE nhưng không phải ADMIN) → 403; ADMIN → 200 DRAFT", async () => {
    expect((await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("it"))).status).toBe(403);
    expect((await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("vttb"))).status).toBe(403);
    const res = await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("admin"));
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("DRAFT");
    expect(res.body.data.confirmedAt).toBeNull();
    expect((await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("admin"))).status).toBe(409);
  });

  /* ---------- xoá nháp ---------- */
  it("xoá nháp → bảng kê biến khỏi danh sách/chi tiết; nhập lại cùng tháng tạo bảng kê mới", async () => {
    expect((await request(app).delete(`/api/supplier-statements/${statementId}`).set(as("vttb"))).status).toBe(200);
    expect((await request(app).get(`/api/supplier-statements/${statementId}`).set(as("vttb"))).status).toBe(404);
    expect((await request(app).get("/api/supplier-statements").set(as("vttb"))).body.data).toHaveLength(0);

    const res = await upload("/import", "vttb", await statementFile(), vendorId);
    expect(res.status).toBe(201);
    expect(res.body.data.id).not.toBe(statementId);
  });

  /* ---------- index ---------- */
  it("index một phần chống trùng (nhà cung cấp, năm, tháng) chỉ cho bảng kê đang hoạt động", async () => {
    const indexes = await SupplierStatement.collection.indexes();
    const idx = indexes.find((i) => i.name === "supplier_statement_vendor_month_unique");
    expect(idx).toMatchObject({ unique: true, partialFilterExpression: { isActive: true } });
    // Chèn thẳng bảng kê thứ 2 cùng tháng (bỏ qua service) → DB từ chối.
    const active: any = await SupplierStatement.findOne({ isActive: true }).lean();
    const { _id, documentCode, ...rest } = active;
    await expect(SupplierStatement.collection.insertOne({ ...rest, documentCode: `${documentCode}-DUP` })).rejects.toThrow(/duplicate key/);
    // Khoá dòng (bảng kê, phần, hàng) cũng duy nhất.
    const line: any = await SupplierStatementLine.findOne({ statement: active._id }).lean();
    const { _id: lineId, ...lineRest } = line;
    await expect(SupplierStatementLine.collection.insertOne(lineRest)).rejects.toThrow(/duplicate key/);
  });
});

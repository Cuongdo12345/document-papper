/**
 * DEV-133 đợt 6 (2026-12-05) — E2E: ĐỐI CHIẾU bảng kê công nợ ↔ giấy tờ qua HTTP THẬT (supertest + MongoDB in-memory).
 * Kiểm: 401/403 MỌI route mới (kể cả role CÓ quyền xem bảng kê nhưng KHÔNG có SUPPLIER_STATEMENT_RECONCILE);
 * nháp chỉ xem, không sửa/chốt; ghép tự động theo quy tắc 4.2bis (biên bản kéo theo giấy, giấy sửa chữa giá 0,
 * nhiều khoa, giấy đã xoá bị bỏ qua); cửa sổ ngày; ghép tay (+ chặn khác khoa / dòng không có / giấy của bảng kê khác);
 * xuất Excel; chốt (lưu gợi ý AUTO, khoá sửa, chặn huỷ xác nhận bảng kê); chỉ ADMIN huỷ chốt.
 * DEV-151: chỉ giấy đã duyệt/hoàn tất được tính; nhập đè nháp bị chặn khi đã có liên kết; nhật ký thao tác (UserAudit).
 */
import request from "supertest";
import ExcelJS from "exceljs";
import fs from "fs";
import { Types } from "mongoose";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedUser } from "./seedTestData";
import Department from "../../models/departments/department.model";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { SupplierStatement } from "../../models/supplierStatements/supplierStatement.model";
import { SupplierStatementLine } from "../../models/supplierStatements/supplierStatementLine.model";
import { SupplierStatementMatch } from "../../models/supplierStatements/supplierStatementMatch.model";
import { Vendor } from "../../models/vendors/vendor.model";
import { Upload } from "../../models/uploadFiles/upload.model";
import { User } from "../../models/users/user.model";
import UserAudit from "../../models/users/userAudit.model";
import { resolveUploadedFilePath } from "../../shared/utils/uploadStorage.util";
import { LINH_KIEN, VPP, buildStatementWorkbook, d } from "../../services/documents/__tests__/supplierStatementTestFile";

const PASSWORD = "Password123";

const binaryParser = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

/**
 * Tháng 05/2026. VPP 930.000, linh kiện 600.000.
 *   VPP-9   04/05 Dược          Mực sạc 2×120.000            → KD, giấy thay mực
 *   VPP-10  04/05 Dược          Drum 35A 220.000             → KD, BB xác nhận tình trạng
 *   VPP-11  06/05 Thu Phí       Sửa kẹt giấy máy in 250.000  → PTCKT, giấy sửa chữa
 *   VPP-12  07/05 Dược, Thu Phí Nẹp 2F 2×50.000              → KD 50.000 + PTCKT 50.000, giấy dự trù
 *   VPP-13  20/05 Dược          Mực sạc 120.000              → KD, (không có giấy trong ±3 ngày)
 *   LK-9    08/05 Kế hoạch      RAM 8GB 600.000              → KHTH, BB kiểm tra hư hỏng
 */
const statementFile = () =>
  buildStatementWorkbook([
    {
      name: VPP,
      rows: [
        { date: d(2026, 5, 4), dept: "Dược", desc: "Mực sạc", unit: "hộp", qty: 2, price: 120_000 },
        { date: d(2026, 5, 4), dept: "Dược", desc: "Drum 35A", qty: 1, price: 220_000 },
        { date: d(2026, 5, 6), dept: "Thu Phí", desc: "Sửa kẹt giấy máy in", qty: 1, price: 250_000 },
        { date: d(2026, 5, 7), dept: "Dược, Thu Phí", desc: "Nẹp 2F", qty: 2, price: 50_000 },
        { date: d(2026, 5, 20), dept: "Dược", desc: "Mực sạc", unit: "hộp", qty: 1, price: 120_000 },
      ],
      pdfTotal: 930_000,
    },
    {
      name: LINH_KIEN,
      rows: [{ date: d(2026, 5, 8), dept: "Kế hoạch", desc: "RAM 8GB", qty: 1, price: 600_000 }],
      pdfTotal: 600_000,
    },
  ]);

describe("E2E — Đối chiếu bảng kê ↔ giấy tờ (DEV-133 đợt 6)", () => {
  let app: import("express").Express;
  let vendorId: string;
  let ownerId: string;
  let kdId: string;
  let ptcktId: string;
  let statementId: string;
  const docs: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const base = () => `/api/supplier-statements/${statementId}/reconciliation`;

  let codeSeq = 0;
  const makeDoc = async (key: string, over: { subType: DocumentSubType; department: string; day: number; amount: number; items: any[]; referenceTo?: string[]; isActive?: boolean }) => {
    const isReport = over.subType === DocumentSubType.CHECK_DAMAGE || over.subType === DocumentSubType.CONFIRM_STATUS;
    const created = await Document.create({
      documentCode: `TEST-${++codeSeq}`,
      category: isReport ? DocumentCategory.REPORT : DocumentCategory.PROPOSAL,
      subType: over.subType,
      title: `Giấy ${key}`,
      department: over.department,
      createdAt: d(2026, 5, over.day),
      workflowStatus: "completed",
      referenceTo: over.referenceTo ?? [],
      isActive: over.isActive ?? true,
      meta: { items: over.items, totalAmount: over.amount },
    });
    docs[key] = String(created._id);
  };

  const getView = async (query = "") => {
    const res = await request(app).get(`${base()}${query}`).set(as("vttb"));
    expect(res.status).toBe(200);
    return res.body.data;
  };
  const groupOf = (view: any, rowKey: string, dept: string) =>
    view.groups.find((g: any) => g.parts.some((p: any) => p.rowKey === rowKey && p.department === dept));

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    await SupplierStatement.init();
    await SupplierStatementLine.init();
    await SupplierStatementMatch.init();

    const roleIds = await seedRbac();
    // Role chỉ có quyền XEM bảng kê (không có RECONCILE) — kiểm "có quyền xem ≠ có quyền đối chiếu".
    const viewPerm = await Permission.findOne({ name: "SUPPLIER_STATEMENT_VIEW" }).lean();
    const viewOnlyRole = await Role.create({ name: "STATEMENT_VIEW_ONLY_TEST", permissions: [viewPerm!._id] });

    const [owner, kd, ptckt] = await Department.create([
      { code: "PKHTH - VTTBYT", name: "Phòng KHTH-VTTBYT", aliases: ["Kế hoạch"] },
      { code: "KD", name: "Khoa Dược", aliases: ["Dược"] },
      { code: "PTCKT", name: "Phòng Tài chính Kế toán", aliases: ["Thu Phí"] },
    ]);
    ownerId = String(owner._id);
    kdId = String(kd._id);
    ptcktId = String(ptckt._id);
    vendorId = String((await Vendor.create({ name: "Công ty Cường Thịnh" }))._id);

    const users: [string, string][] = [
      ["admin", roleIds.ADMIN],
      ["it", roleIds.IT],
      ["vttb", roleIds.PHONG_VAT_TU_TTB],
      ["user", roleIds.USER],
      ["viewer", String(viewOnlyRole._id)],
    ];
    for (const [key, roleId] of users) {
      const username = `${key}_reconcile`;
      await seedUser({ username, password: PASSWORD, fullName: username, roleId, departmentId: ownerId });
      const login = await request(app).post("/api/auths/login").send({ username, password: PASSWORD });
      tokens[key] = login.body.data.accessToken;
    }

    const imported = await request(app)
      .post("/api/supplier-statements/import")
      .set(as("vttb"))
      .attach("file", await statementFile(), "Bang ke cong no Thang 05-2026.xlsx")
      .field("vendorId", vendorId);
    expect(imported.status).toBe(201);
    statementId = imported.body.data.id;
    expect(imported.body.data.unassignedCount).toBe(0);

    await makeDoc("P1", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 4, amount: 240_000, items: [{ deviceName: "Máy in", quantity: 2, unitPrice: 120_000, totalPrice: 240_000, note: "Sạc mực" }] });
    await makeDoc("R1", { subType: DocumentSubType.CONFIRM_STATUS, department: kdId, day: 4, amount: 220_000, items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220_000, totalPrice: 220_000 }], referenceTo: [docs.P1] });
    await makeDoc("P2", { subType: DocumentSubType.PROPOSE_REPAIR, department: ptcktId, day: 5, amount: 0, items: [{ deviceName: "Máy in", quantity: 1, note: "Kẹt giấy" }] });
    await makeDoc("P3", { subType: DocumentSubType.PROPOSE_PROCUREMENT, department: kdId, day: 7, amount: 50_000, items: [{ deviceName: "Nẹp 2F", quantity: 1, totalPrice: 50_000 }] });
    await makeDoc("P4", { subType: DocumentSubType.PROPOSE_PROCUREMENT, department: ptcktId, day: 8, amount: 60_000, items: [{ deviceName: "Nẹp 2F", quantity: 1, totalPrice: 60_000 }] });
    await makeDoc("R2", { subType: DocumentSubType.CHECK_DAMAGE, department: ownerId, day: 8, amount: 600_000, items: [{ description: "RAM 8GB", quantity: 1, totalPrice: 600_000 }] });
    await makeDoc("P5", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 25, amount: 99_000, items: [{ deviceName: "Máy in", quantity: 1, totalPrice: 99_000 }] });
    await makeDoc("DELETED", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 4, amount: 240_000, items: [{ deviceName: "Máy in", quantity: 2 }], isActive: false });
    await makeDoc("JUNE", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 40, amount: 10_000, items: [{ deviceName: "Máy in" }] }); // 09/06
  }, 120_000);

  afterAll(async () => {
    const uploads = await Upload.find({}).lean();
    for (const u of uploads) if (u.fileUrl) fs.rmSync(resolveUploadedFilePath(u.fileUrl), { force: true });
    await stopE2EDatabase();
  });

  /* ---------- 401 / 403 ---------- */
  const ID = "64b7f0f0f0f0f0f0f0f0f0f0";
  const routes: [string, (r: any) => request.Test][] = [
    ["GET /:id/reconciliation", (r) => r.get(`/api/supplier-statements/${ID}/reconciliation`)],
    ["GET /:id/reconciliation/export", (r) => r.get(`/api/supplier-statements/${ID}/reconciliation/export`)],
    ["PUT /:id/reconciliation/matches", (r) => r.put(`/api/supplier-statements/${ID}/reconciliation/matches`).send({ matches: [] })],
    ["POST /:id/reconciliation/lock", (r) => r.post(`/api/supplier-statements/${ID}/reconciliation/lock`)],
    ["POST /:id/reconciliation/unlock", (r) => r.post(`/api/supplier-statements/${ID}/reconciliation/unlock`)],
  ];

  it.each(routes)("%s không token → 401", async (_name, call) => {
    expect((await call(request(app))).status).toBe(401);
  });

  it.each(routes)("%s USER (không có quyền bảng kê) → 403", async (_name, call) => {
    expect((await call(request(app)).set(as("user"))).status).toBe(403);
  });

  it.each(routes)("%s role chỉ có SUPPLIER_STATEMENT_VIEW (thiếu RECONCILE) → 403", async (_name, call) => {
    expect((await call(request(app)).set(as("viewer"))).status).toBe(403);
  });

  it("role chỉ có VIEW vẫn xem được chi tiết bảng kê (route cũ không đổi)", async () => {
    expect((await request(app).get(`/api/supplier-statements/${statementId}`).set(as("viewer"))).status).toBe(200);
  });

  /* ---------- bản nháp ---------- */
  it("bảng kê còn nháp: xem được (canEdit false), sửa cặp / chốt → 409", async () => {
    const view = await getView();
    expect(view.reconciliation).toMatchObject({ status: "OPEN", canEdit: false });
    const put = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-13", department: kdId, documents: [] }] });
    expect(put.status).toBe(409);
    expect((await request(app).post(`${base()}/lock`).set(as("vttb"))).status).toBe(409);

    const confirm = await request(app).post(`/api/supplier-statements/${statementId}/confirm`).set(as("vttb"));
    expect(confirm.status).toBe(200);
  });

  /* ---------- ghép tự động ---------- */
  it("ghép tự động (±3 ngày): đúng nhóm, đúng trạng thái, tổng theo khoa", async () => {
    const view = await getView();
    expect(view.reconciliation).toMatchObject({ status: "OPEN", canEdit: true });
    expect(view.windowDays).toBe(3);

    // Sạc mực + drum cùng khoa cùng ngày: drum → biên bản R1 kéo theo giấy P1 → 1 nhóm 460.000 = 460.000.
    const ink = groupOf(view, "VPP-9", kdId);
    expect(ink.status).toBe("MATCHED");
    expect(ink.documents.sort()).toEqual([docs.P1, docs.R1].sort());
    expect(ink.parts.map((p: any) => p.rowKey).sort()).toEqual(["VPP-10", "VPP-9"]);
    expect(ink.parts.find((p: any) => p.rowKey === "VPP-10")).toMatchObject({ kind: "INK_PART", expectedSubType: "CONFIRM_STATUS", origin: "SUGGESTED" });
    expect(ink).toMatchObject({ statementAmount: 460_000, documentAmount: 460_000, difference: 0 });

    // Giấy sửa chữa giá 0: Khớp, không báo lệch.
    expect(groupOf(view, "VPP-11", ptcktId)).toMatchObject({ status: "MATCHED", documents: [docs.P2], difference: 250_000 });
    // Dòng chia 2 khoa: mỗi khoa ghép giấy của khoa đó.
    expect(groupOf(view, "VPP-12", kdId)).toMatchObject({ status: "MATCHED", documents: [docs.P3] });
    expect(groupOf(view, "VPP-12", ptcktId)).toMatchObject({ status: "AMOUNT_MISMATCH", documents: [docs.P4], difference: -10_000 });
    // Linh kiện máy tính → BB kiểm tra hư hỏng.
    expect(groupOf(view, "LINH_KIEN-9", ownerId)).toMatchObject({ status: "MATCHED", documents: [docs.R2] });
    // Dòng 20/05 không có giấy trong ±3 ngày; giấy 25/05 không có dòng.
    expect(groupOf(view, "VPP-13", kdId)).toMatchObject({ status: "LINE_ONLY", documents: [] });
    const docOnly = view.groups.filter((g: any) => g.status === "DOCUMENT_ONLY");
    expect(docOnly.map((g: any) => g.documents)).toEqual([[docs.P5]]);

    // Giấy đã xoá mềm / ngoài tháng không xuất hiện.
    expect(view.documents[docs.DELETED]).toBeUndefined();
    expect(view.groups.some((g: any) => g.documents.includes(docs.JUNE))).toBe(false);
    // Tóm tắt giấy để hiện trong trang (không cần quyền module Tài liệu).
    expect(view.documents[docs.P1]).toMatchObject({ documentCode: "TEST-1", subType: "PROPOSE_INK", department: kdId, amount: 240_000, content: "Máy in" });

    expect(view.summary).toMatchObject({
      statementAmount: 1_530_000,
      documentAmount: 1_269_000,
      difference: 261_000,
      partCount: 7,
      matchedPartCount: 5,
      mismatchedPartCount: 1,
      unmatchedPartCount: 1,
      unmatchedDocumentCount: 1,
      suggestedPartCount: 6,
    });
    const byDept = Object.fromEntries(view.departments.map((r: any) => [r.department, r]));
    expect(byDept[ptcktId]).toMatchObject({ statementAmount: 300_000, documentAmount: 60_000, difference: 240_000 });
    expect(byDept[kdId]).toMatchObject({ statementAmount: 630_000, documentAmount: 609_000, difference: 21_000, unmatchedPartCount: 1, unmatchedDocumentCount: 1 });
    expect(byDept[ownerId]).toMatchObject({ difference: 0 });
    expect(view.departmentsInfo[kdId].code).toBe("KD");

    // Chỉ xem: không ghi gì.
    expect(await SupplierStatementMatch.countDocuments({})).toBe(0);
  });

  it("cửa sổ ngày: windowDays=5 thì dòng 20/05 ghép giấy 25/05 (lệch tiền); windowDays=16 → 400", async () => {
    const view = await getView("?windowDays=5");
    expect(groupOf(view, "VPP-13", kdId)).toMatchObject({ status: "AMOUNT_MISMATCH", documents: [docs.P5], difference: 21_000 });
    expect((await request(app).get(`${base()}?windowDays=16`).set(as("vttb"))).status).toBe(400);
  });

  /* ---------- ghép tay ---------- */
  it("ghép tay: lỗi khác khoa → 400; dòng không có → 404; khoa không có phần chia → 400; body rỗng → 400", async () => {
    const put = (matches: any[]) => request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches });
    expect((await put([{ rowKey: "VPP-13", department: kdId, documents: [docs.P4] }])).status).toBe(400); // P4 thuộc PTCKT
    expect((await put([{ rowKey: "VPP-99", department: kdId, documents: [] }])).status).toBe(404);
    expect((await put([{ rowKey: "VPP-13", department: ptcktId, documents: [] }])).status).toBe(400);
    expect((await put([{ rowKey: "VPP-13", department: kdId, documents: [docs.DELETED] }])).status).toBe(400); // giấy đã xoá
    expect((await put([])).status).toBe(400);
    expect(await SupplierStatementMatch.countDocuments({})).toBe(0);
  });

  it("ghép tay: [id] = MANUAL; [] = xác nhận không có giấy; null = trả về cho máy gợi ý", async () => {
    let res = await request(app)
      .put(`${base()}/matches`)
      .set(as("it"))
      .send({
        matches: [
          { rowKey: "VPP-13", department: kdId, documents: [docs.P5] },
          { rowKey: "VPP-12", department: ptcktId, documents: [] },
        ],
      });
    expect(res.status).toBe(200);
    let view = res.body.data;
    expect(groupOf(view, "VPP-13", kdId)).toMatchObject({ status: "AMOUNT_MISMATCH", documents: [docs.P5] });
    expect(groupOf(view, "VPP-13", kdId).parts[0].origin).toBe("MANUAL");
    // VPP-12/PTCKT: xác nhận không có giấy → P4 thành "Giấy không có dòng".
    expect(groupOf(view, "VPP-12", ptcktId)).toMatchObject({ status: "LINE_ONLY" });
    expect(view.groups.find((g: any) => g.documents.includes(docs.P4)).status).toBe("DOCUMENT_ONLY");
    expect(await SupplierStatementMatch.countDocuments({ origin: "MANUAL" })).toBe(2);

    res = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-12", department: ptcktId, documents: null }] });
    expect(res.status).toBe(200);
    view = res.body.data;
    expect(groupOf(view, "VPP-12", ptcktId)).toMatchObject({ status: "AMOUNT_MISMATCH", documents: [docs.P4] });
    expect(await SupplierStatementMatch.countDocuments({})).toBe(1);
  });

  /* ---------- xuất Excel ---------- */
  it("xuất Excel: 3 sheet (tổng theo khoa, chi tiết, ghi chú), dòng tổng = tổng bảng kê / giấy", async () => {
    const res = await request(app).get(`${base()}/export`).set(as("vttb")).buffer(true).parse(binaryParser);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    expect(res.headers["content-disposition"]).toContain("Doi chieu bang ke 05-2026.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as any);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Tổng theo khoa", "Chi tiết", "Ghi chú"]);
    const sum = wb.getWorksheet("Tổng theo khoa")!;
    const last = sum.getRow(sum.rowCount);
    expect(last.getCell(1).value).toBe("Tổng cộng");
    // Dòng tổng là công thức SUM kèm giá trị tính sẵn (DEV-138).
    expect((last.getCell(2).value as any).result).toBe(1_530_000);
    const detail = wb.getWorksheet("Chi tiết")!;
    const statuses = new Set<string>();
    detail.eachRow((row, i) => i > 1 && statuses.add(String(row.getCell(2).value)));
    // Lúc này VPP-13 đã ghép tay với P5 (ca trước) → không còn "Giấy không có dòng".
    expect([...statuses].sort()).toEqual(["Khớp", "Khớp lệch tiền"].sort());
    const p5Row = detail.getRows(2, detail.rowCount - 1)!.find((r) => r.getCell(5).value === "VPP-13")!;
    expect(p5Row.getCell(11).value).toBe("TEST-7");
    expect(p5Row.getCell(15).value).toBe("Ghép tay");
  });

  /* ---------- chốt / huỷ chốt ---------- */
  it("chốt: lưu gợi ý thành AUTO, khoá sửa; chốt lại / sửa / huỷ xác nhận bảng kê → 409", async () => {
    const res = await request(app).post(`${base()}/lock`).set(as("vttb")).send({});
    expect(res.status).toBe(200);
    const view = res.body.data;
    expect(view.reconciliation).toMatchObject({ status: "LOCKED", canEdit: false });
    expect(view.reconciliation.lockedAt).toBeTruthy();
    expect(view.summary.suggestedPartCount).toBe(0);
    // 1 MANUAL (VPP-13) + 6 gợi ý được lưu (mọi phần còn lại đều có giấy).
    expect(await SupplierStatementMatch.countDocuments({ origin: "MANUAL" })).toBe(1);
    expect(await SupplierStatementMatch.countDocuments({ origin: "AUTO" })).toBe(6);
    // Sau khi chốt, kết quả giữ nguyên như lúc chốt.
    expect(groupOf(view, "VPP-9", kdId).status).toBe("MATCHED");
    expect(groupOf(view, "VPP-9", kdId).parts[0].origin).toBe("AUTO");

    expect((await request(app).post(`${base()}/lock`).set(as("vttb"))).status).toBe(409);
    const put = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-13", department: kdId, documents: [] }] });
    expect(put.status).toBe(409);
    const unconfirm = await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("admin"));
    expect(unconfirm.status).toBe(409);
    expect(unconfirm.body.message).toMatch(/huỷ chốt/);

    const list = await request(app).get("/api/supplier-statements").set(as("vttb"));
    expect(list.body.data[0].reconciliationStatus).toBe("LOCKED");
  });

  it("huỷ chốt: IT / Vật tư-TTB → 403; ADMIN → 200 OPEN, liên kết đã lưu giữ nguyên; chưa chốt → 409", async () => {
    expect((await request(app).post(`${base()}/unlock`).set(as("it"))).status).toBe(403);
    expect((await request(app).post(`${base()}/unlock`).set(as("vttb"))).status).toBe(403);
    const res = await request(app).post(`${base()}/unlock`).set(as("admin"));
    expect(res.status).toBe(200);
    expect(res.body.data.reconciliation).toMatchObject({ status: "OPEN", lockedAt: null, canEdit: true });
    expect(await SupplierStatementMatch.countDocuments({})).toBe(7);
    expect((await request(app).post(`${base()}/unlock`).set(as("admin"))).status).toBe(409);
  });

  /* ---------- giấy thuộc bảng kê khác ---------- */
  it("giấy đã ghép ở bảng kê khác: không được gợi ý, ghép tay → 409", async () => {
    // Giấy mới 21/05 đúng tiền, nhưng đã được ghép ở 1 bảng kê khác (tháng 04, chèn thẳng vào DB).
    await makeDoc("OTHER", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 21, amount: 120_000, items: [{ deviceName: "Máy in", quantity: 1, note: "Sạc mực" }] });
    const head: any = await SupplierStatement.findById(statementId).lean();
    const { _id, ...rest } = head;
    const other = await SupplierStatement.collection.insertOne({ ...rest, documentCode: `${head.documentCode}-T04`, month: 4 });
    await SupplierStatementMatch.collection.insertOne({
      statement: other.insertedId,
      line: new Types.ObjectId(),
      department: new Types.ObjectId(kdId),
      documents: [new Types.ObjectId(docs.OTHER)],
      origin: "MANUAL",
    });

    // Bỏ liên kết tay của VPP-13 để máy gợi ý lại: giấy OTHER (21/05, đúng tiền) KHÔNG được đề xuất.
    const res = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-13", department: kdId, documents: null }] });
    expect(res.status).toBe(200);
    expect(groupOf(res.body.data, "VPP-13", kdId).documents).not.toContain(docs.OTHER);
    expect(res.body.data.documents[docs.OTHER]).toBeUndefined();

    const put = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-13", department: kdId, documents: [docs.OTHER] }] });
    expect(put.status).toBe(409);
    expect(put.body.message).toMatch(/bảng kê khác/);

    // Bảng kê kia bị xoá mềm → giấy được dùng lại.
    await SupplierStatement.collection.updateOne({ _id: other.insertedId }, { $set: { isActive: false } });
    const ok = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-13", department: kdId, documents: [docs.OTHER] }] });
    expect(ok.status).toBe(200);
    expect(groupOf(ok.body.data, "VPP-13", kdId)).toMatchObject({ status: "MATCHED", documents: [docs.OTHER] });
  });

  /* ---------- liên kết khi dòng đổi (bảng kê về nháp) ---------- */
  it("về nháp: sửa khoa của dòng bỏ liên kết của khoa bị gỡ; nhập đè nháp xoá hết liên kết", async () => {
    expect((await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("admin"))).status).toBe(200);
    const line: any = await SupplierStatementLine.findOne({ statement: statementId, section: "VPP", rowNumber: 12 }).lean();
    expect(await SupplierStatementMatch.countDocuments({ statement: statementId, line: line._id })).toBe(2); // KD + PTCKT (AUTO lúc chốt)

    const patch = await request(app).patch(`/api/supplier-statements/${statementId}/lines/VPP-12`).set(as("vttb")).send({ departmentIds: [kdId] });
    expect(patch.status).toBe(200);
    const left = await SupplierStatementMatch.find({ statement: statementId, line: line._id }).lean();
    expect(left.map((m) => String(m.department))).toEqual([kdId]);

    // DEV-151 (L4-04): đang có liên kết đối chiếu → nhập đè bị CHẶN (409), liên kết + chỉnh sửa tay còn nguyên; xem trước báo số liên kết.
    const linksBefore = await SupplierStatementMatch.countDocuments({ statement: statementId });
    expect(linksBefore).toBeGreaterThan(0);
    const importAgain = async () =>
      request(app)
        .post("/api/supplier-statements/import")
        .set(as("vttb"))
        .attach("file", await statementFile(), "Bang ke cong no Thang 05-2026.xlsx")
        .field("vendorId", vendorId);
    const blocked = await importAgain();
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/liên kết đối chiếu/);
    expect(blocked.body.message).toMatch(/xoá bản nháp/);
    expect(await SupplierStatementMatch.countDocuments({ statement: statementId })).toBe(linksBefore);
    expect(await SupplierStatementLine.findOne({ statement: statementId, section: "VPP", rowNumber: 12 }).lean()).toBeTruthy();

    const preview = await request(app)
      .post("/api/supplier-statements/import/preview")
      .set(as("vttb"))
      .attach("file", await statementFile(), "Bang ke cong no Thang 05-2026.xlsx")
      .field("vendorId", vendorId);
    expect(preview.status).toBe(200);
    expect(preview.body.data.existing).toMatchObject({ id: statementId, status: "DRAFT", linkCount: linksBefore });

    // Hết liên kết (ở đây xoá thẳng DB để mô phỏng) → nhập đè được như cũ.
    await SupplierStatementMatch.deleteMany({ statement: statementId });
    const reimport = await importAgain();
    expect(reimport.status).toBe(200);
    expect(reimport.body.data.replaced).toBe(true);
    expect(await SupplierStatementMatch.countDocuments({ statement: statementId })).toBe(0);
  });

  /* ---------- chỉ giấy đã duyệt / hoàn tất được tính (DEV-151, L4-01) ---------- */
  it("giấy chờ duyệt / bị từ chối / đã huỷ không được tính; ghép tay các giấy đó → 400; duyệt xong thì được tính", async () => {
    expect((await request(app).post(`/api/supplier-statements/${statementId}/confirm`).set(as("vttb"))).status).toBe(200);
    const before = await getView();

    await makeDoc("PENDING", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 10, amount: 777_000, items: [{ deviceName: "Máy in", quantity: 1, totalPrice: 777_000 }] });
    await makeDoc("REJECTED", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 11, amount: 888_000, items: [{ deviceName: "Máy in", quantity: 1, totalPrice: 888_000 }] });
    await makeDoc("CANCELLED", { subType: DocumentSubType.PROPOSE_INK, department: kdId, day: 12, amount: 999_000, items: [{ deviceName: "Máy in", quantity: 1, totalPrice: 999_000 }] });
    const setStatus = (key: string, workflowStatus: string) => Document.updateOne({ _id: docs[key] }, { $set: { workflowStatus } });
    await setStatus("PENDING", "pending");
    await setStatus("REJECTED", "rejected");
    await setStatus("CANCELLED", "cancelled");

    const after = await getView();
    expect(after.summary.documentAmount).toBe(before.summary.documentAmount);
    expect(after.summary.unmatchedDocumentCount).toBe(before.summary.unmatchedDocumentCount);
    for (const key of ["PENDING", "REJECTED", "CANCELLED"]) expect(after.documents[docs[key]]).toBeUndefined();

    const put = await request(app).put(`${base()}/matches`).set(as("vttb")).send({ matches: [{ rowKey: "VPP-13", department: kdId, documents: [docs.PENDING] }] });
    expect(put.status).toBe(400);
    expect(put.body.message).toMatch(/chưa được duyệt/);

    // Được duyệt → xuất hiện (giấy không có dòng nào ứng với → nhóm "Giấy không có dòng").
    await setStatus("PENDING", "approved");
    const approved = await getView();
    expect(approved.documents[docs.PENDING]).toMatchObject({ amount: 777_000 });
    expect(approved.summary.documentAmount).toBe(before.summary.documentAmount + 777_000);
  });

  /* ---------- nhật ký thao tác (DEV-151, L4-03) ---------- */
  it("ghi nhật ký nhập / xác nhận / huỷ xác nhận / sửa dòng / ghép tay / chốt / huỷ chốt / xoá nháp (kèm người làm cũ)", async () => {
    const acts = async (action: `STATEMENT_${string}`) => UserAudit.find({ action: action as any }).lean();
    // Các ca trước đã làm: nhập (lần đầu + nhập đè), xác nhận, huỷ xác nhận, sửa dòng, ghép tay, chốt, huỷ chốt.
    expect((await acts("STATEMENT_IMPORT")).length).toBe(2);
    expect((await acts("STATEMENT_CONFIRM")).length).toBeGreaterThanOrEqual(2);
    expect((await acts("STATEMENT_LINE_UPDATE")).length).toBe(1);
    expect((await acts("STATEMENT_RECONCILE_UPDATE")).length).toBeGreaterThanOrEqual(3);
    expect((await acts("STATEMENT_RECONCILE_LOCK")).length).toBe(1);

    const unlock = await acts("STATEMENT_RECONCILE_UNLOCK");
    expect(unlock).toHaveLength(1);
    expect(unlock[0].note).toMatch(/đã chốt bởi vttb_reconcile \(lúc \d{2}:\d{2} \d{2}\/\d{2}\/\d{4}\)/);
    expect(String(unlock[0].performedBy)).toBe(String((await User.findOne({ username: "admin_reconcile" }).lean())!._id));

    const unconfirm = await acts("STATEMENT_UNCONFIRM");
    expect(unconfirm).toHaveLength(1);
    expect(unconfirm[0].note).toMatch(/đã xác nhận bởi vttb_reconcile/);

    // Bản bị chặn (409) không để lại nhật ký: 2 lần nhập = lần đầu + lần nhập đè thành công.
    // Xoá nháp: statement đang CONFIRMED (ca trước) → huỷ xác nhận rồi xoá.
    expect((await request(app).post(`/api/supplier-statements/${statementId}/unconfirm`).set(as("admin"))).status).toBe(200);
    expect((await request(app).delete(`/api/supplier-statements/${statementId}`).set(as("vttb"))).status).toBe(200);
    const del = await acts("STATEMENT_DELETE");
    expect(del).toHaveLength(1);
    expect(del[0].note).toMatch(/Xoá bản nháp bảng kê BK-/);
  });
});

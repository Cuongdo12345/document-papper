/**
 * DEV-130 (đợt 1, 2026-12-04) — E2E: chuẩn hoá module Tài liệu trước khi thêm bảng kê công nợ.
 * Bảng kê (`category: STATEMENT`) KHÔNG được xuất hiện ở danh sách / dashboard / xuất Excel tài liệu,
 * KHÔNG bị "xoá theo tháng" xoá nhầm, và KHÔNG đi qua route tài liệu chung (xem, sửa, xoá, khôi phục,
 * gửi duyệt, bản giấy, PDF, lịch sử bản). Hành vi của giấy tờ nghiệp vụ không đổi.
 * Qua HTTP THẬT (supertest + MongoDB in-memory). Chưa có route/quyền mới nên 401/403 chỉ kiểm lại
 * rằng người thiếu quyền vẫn bị chặn đúng ở các route tài liệu chung đụng vào bảng kê.
 */
import request from "supertest";
import ExcelJS from "exceljs";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import WorkflowTemplate from "../../models/documents/workflowTemplate.model";

const PASSWORD = "Password123";
const YEAR = 2026;
const MONTH = 3; // tháng của cả bảng kê lẫn giấy tờ mẫu → "xoá theo tháng" sẽ quét cả hai

const OPERATIONAL = [DocumentCategory.PROPOSAL, DocumentCategory.REPORT, DocumentCategory.REFERENCE];

const binaryParser = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

describe("E2E — Bảng kê công nợ (STATEMENT) không lọt vào route tài liệu chung (DEV-130 đợt 1)", () => {
  let app: import("express").Express;
  let deptA: string;
  let adminId: string;
  let templateId: string;
  let statementId: string;
  let proposalId: string;
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const STATEMENT_CODE = "BK-KHOA-A-2026-0001";
  const PROPOSAL_CODE = "PR-KHOA-A-2026-0001";

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;

    const roleIds = await seedRbac();
    ({ deptA } = await seedDepartments());

    adminId = (
      await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA })
    )._id.toString();
    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    for (const u of ["admin_a", "user_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }

    const createdAt = new Date(YEAR, MONTH - 1, 10, 9, 0, 0);
    const statement = await Document.create({
      category: DocumentCategory.STATEMENT,
      subType: DocumentSubType.SUPPLIER_STATEMENT,
      title: "Bảng kê công nợ Cường Thịnh – Tháng 03/2026",
      documentCode: STATEMENT_CODE,
      department: deptA,
      createdBy: adminId,
      createdAt,
      meta: { year: YEAR, month: MONTH, status: "DRAFT", lines: [{ description: "DÒNG CÔNG NỢ BÍ MẬT", amount: 1 }] },
    });
    statementId = statement._id.toString();

    const proposal = await Document.create({
      category: DocumentCategory.PROPOSAL,
      subType: DocumentSubType.PROPOSE_PROCUREMENT,
      title: "Đề xuất mua sắm mẫu",
      documentCode: PROPOSAL_CODE,
      department: deptA,
      createdBy: adminId,
      createdAt,
      meta: { items: [{ deviceName: "Máy in", quantity: 1, unitPrice: 1000, totalPrice: 1000 }], totalAmount: 1000 },
    });
    proposalId = proposal._id.toString();

    templateId = (
      await WorkflowTemplate.create({
        name: "Duyệt thử (1 bước IT)",
        steps: [{ stepOrder: 1, name: "IT duyệt", role: "IT" }],
        isActive: true,
      })
    )._id.toString();
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  /* ---------- danh sách ---------- */
  describe("GET /api/documents", () => {
    it("mặc định chỉ có giấy tờ nghiệp vụ, không có bảng kê", async () => {
      const res = await request(app).get("/api/documents?limit=100").set(as("admin_a"));
      expect(res.status).toBe(200);
      const codes = res.body.data.map((d: any) => d.documentCode);
      expect(codes).toContain(PROPOSAL_CODE);
      expect(codes).not.toContain(STATEMENT_CODE);
    });

    it("truyền rõ category=STATEMENT → 400 (quyền xem công nợ tách khỏi quyền tài liệu)", async () => {
      const res = await request(app).get("/api/documents?category=STATEMENT").set(as("admin_a"));
      expect(res.status).toBe(400);
    });

    it("không token → 401", async () => {
      const res = await request(app).get("/api/documents?category=STATEMENT");
      expect(res.status).toBe(401);
    });
  });

  /* ---------- đọc qua route chung ---------- */
  describe("đọc bảng kê qua route tài liệu chung → 400, không lộ dữ liệu", () => {
    it.each([
      ["GET /:id", (id: string) => request(app).get(`/api/documents/${id}`)],
      ["GET /:id/versions", (id: string) => request(app).get(`/api/documents/${id}/versions`)],
      ["GET /:id/paper", (id: string) => request(app).get(`/api/documents/${id}/paper`)],
      ["GET /:id/export-pdf", (id: string) => request(app).get(`/api/documents/${id}/export-pdf`)],
    ])("%s", async (_name, call) => {
      // ADMIN qua hết lớp quyền → chạm đúng chốt chặn mới của service → 400.
      const adminRes = await call(statementId).set(as("admin_a"));
      expect(adminRes.status).toBe(400);
      expect(JSON.stringify(adminRes.body)).not.toContain("DÒNG CÔNG NỢ BÍ MẬT");

      // USER cùng khoa: có thể bị lớp quyền/ABAC chặn trước (403) hoặc tới chốt chặn (400) — cả hai đều
      // không lộ dữ liệu. Không chấp nhận 200.
      const userRes = await call(statementId).set(as("user_a"));
      expect([400, 403]).toContain(userRes.status);
      expect(JSON.stringify(userRes.body)).not.toContain("DÒNG CÔNG NỢ BÍ MẬT");
    });

    it("không token → 401", async () => {
      expect((await request(app).get(`/api/documents/${statementId}`)).status).toBe(401);
    });

    it("giấy tờ nghiệp vụ cùng route vẫn đọc bình thường (200)", async () => {
      const res = await request(app).get(`/api/documents/${proposalId}`).set(as("admin_a"));
      expect(res.status).toBe(200);
      expect(res.body.data.documentCode).toBe(PROPOSAL_CODE);
    });
  });

  /* ---------- ghi qua route chung ---------- */
  describe("sửa / xoá / khôi phục / gửi duyệt / tạo bảng kê qua route chung → 400, dữ liệu không đổi", () => {
    it("PUT /:id", async () => {
      const res = await request(app).put(`/api/documents/${statementId}`).set(as("admin_a")).send({ title: "Bị sửa" });
      expect(res.status).toBe(400);
      expect((await Document.findById(statementId).lean())?.title).toBe("Bảng kê công nợ Cường Thịnh – Tháng 03/2026");
    });

    it("DELETE /:id", async () => {
      const res = await request(app).delete(`/api/documents/${statementId}`).set(as("admin_a"));
      expect(res.status).toBe(400);
      expect((await Document.findById(statementId).lean())?.isActive).toBe(true);
    });

    it("POST /bulk-delete: bảng kê nằm trong failed, không bị xoá", async () => {
      const res = await request(app).post("/api/documents/bulk-delete").set(as("admin_a")).send({ ids: [statementId] });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body.data)).not.toContain('"deleted":["' + statementId);
      expect((await Document.findById(statementId).lean())?.isActive).toBe(true);
    });

    it("PATCH /restore/:id (bảng kê đã bị ẩn)", async () => {
      await Document.updateOne({ _id: statementId }, { isActive: false, deletedAt: new Date() });
      const res = await request(app).patch(`/api/documents/restore/${statementId}`).set(as("admin_a"));
      expect(res.status).toBe(400);
      expect((await Document.findById(statementId).setOptions({ includeDeleted: true }).lean())?.isActive).toBe(false);
      await Document.updateOne({ _id: statementId }, { isActive: true, deletedAt: null }); // trả lại cho các test sau
    });

    it("POST /api/workflows/submit: không tạo WorkflowInstance", async () => {
      const res = await request(app)
        .post("/api/workflows/submit")
        .set(as("admin_a"))
        .send({ documentId: statementId, templateId });
      expect(res.status).toBe(400);
      expect(await WorkflowInstance.countDocuments({ documentId: statementId })).toBe(0);
    });

    it("POST /proposal với category/subType của bảng kê → 400, không tạo tài liệu", async () => {
      const before = await Document.countDocuments({});
      const res = await request(app).post("/api/documents/proposal").set(as("admin_a")).send({
        category: "STATEMENT",
        subType: "SUPPLIER_STATEMENT",
        title: "Tạo lậu bảng kê",
        department: deptA,
        meta: { lines: [] },
      });
      expect(res.status).toBe(400);
      expect(await Document.countDocuments({})).toBe(before);
    });

    it("USER thiếu quyền xoá vẫn bị chặn như cũ (403) ở route xoá chung", async () => {
      const res = await request(app).delete(`/api/documents/${statementId}`).set(as("user_a"));
      expect([400, 403]).toContain(res.status);
      expect((await Document.findById(statementId).lean())?.isActive).toBe(true);
    });
  });

  /* ---------- xoá theo tháng ---------- */
  describe("DELETE /api/documents/delete-by-month", () => {
    it("xoá giấy tờ của tháng nhưng KHÔNG xoá bảng kê cùng tháng", async () => {
      const res = await request(app)
        .delete("/api/documents/delete-by-month")
        .set(as("admin_a"))
        .send({ month: MONTH, year: YEAR });
      expect(res.status).toBe(200);
      expect(res.body.data.deletedCount).toBeGreaterThanOrEqual(1);

      expect((await Document.findById(statementId).lean())?.isActive).toBe(true);
      const proposal = await Document.findById(proposalId).setOptions({ includeDeleted: true }).lean();
      expect(proposal?.isActive).toBe(false);

      // trả lại để các test dashboard/Excel bên dưới còn dữ liệu đối chiếu
      await Document.updateOne({ _id: proposalId }, { isActive: true, deletedAt: null });
    });
  });

  /* ---------- dashboard ---------- */
  describe("Dashboard không đếm bảng kê", () => {
    it("admin-summary: totalDocuments = số giấy tờ nghiệp vụ, 5 tài liệu mới nhất không có bảng kê", async () => {
      const expected = await Document.countDocuments({
        category: { $in: OPERATIONAL },
        isActive: true,
        deletedAt: null,
      });
      const all = await Document.countDocuments({ isActive: true, deletedAt: null });
      expect(all).toBeGreaterThan(expected); // có bảng kê trong DB

      const res = await request(app).get("/api/dashboard/admin-summary").set(as("admin_a"));
      expect(res.status).toBe(200);
      const d = res.body.data ?? res.body;
      expect(d.totalDocuments).toBe(expected);
      expect(d.recentDocuments.map((x: any) => x.documentCode)).not.toContain(STATEMENT_CODE);
      const byDept = (d.documentsByDepartment as any[]).reduce((sum, x) => sum + x.count, 0);
      expect(byDept).toBe(expected);
    });

    it("department/:id: số liệu theo khoa không đếm bảng kê", async () => {
      const expected = await Document.countDocuments({
        department: deptA,
        category: { $in: OPERATIONAL },
        isActive: true,
        deletedAt: null,
      });
      const res = await request(app).get(`/api/dashboard/department/${deptA}`).set(as("admin_a"));
      expect(res.status).toBe(200);
      const d = res.body.data ?? res.body;
      expect(d.totalDocuments).toBe(expected);
      expect(d.recentDocuments.map((x: any) => x.documentCode)).not.toContain(STATEMENT_CODE);
    });

    it("không token → 401", async () => {
      expect((await request(app).get("/api/dashboard/admin-summary")).status).toBe(401);
    });
  });

  /* ---------- xuất Excel ---------- */
  describe("GET /api/export/export-documents-excel", () => {
    it("file xuất không chứa bảng kê", async () => {
      const res = await request(app)
        .get("/api/export/export-documents-excel")
        .set(as("admin_a"))
        .buffer(true)
        .parse(binaryParser);
      expect(res.status).toBe(200);
      const body = res.body as Buffer;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer);
      const codes: unknown[] = [];
      wb.getWorksheet("Export")!.eachRow((row, n) => {
        if (n > 1) codes.push(row.getCell(1).value);
      });
      expect(codes).toContain(PROPOSAL_CODE);
      expect(codes).not.toContain(STATEMENT_CODE);
    });
  });
});

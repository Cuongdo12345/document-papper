/**
 * DEV-144 Đợt 1 — E2E qua HTTP THẬT (supertest + MongoDB in-memory):
 *  - B1: người KHÔNG thuộc khoa nào (và không phải admin) bị chặn 403 khi sửa tài liệu; admin / cùng khoa không đổi.
 *  - B2: hai người cùng role bấm Duyệt/Từ chối đồng thời → chỉ một người thành công (người kia 409/400), không xử lý 2 lần.
 *  - B3: gửi duyệt theo mẫu quy trình đã tắt → 400.
 *  - B7: nhập Excel đề xuất chỉ cập nhật bản nháp; giấy đã ẩn / đã duyệt / đang trong quy trình duyệt thì BỎ QUA
 *    (báo ở danh sách dòng lỗi), không tạo trùng, không ghi đè.
 * Không thêm route mới, không đổi quyền (CLAUDE.md §18: vẫn kiểm 401/403 ở route nhập).
 */
import request from "supertest";
import ExcelJS from "exceljs";
import { Types } from "mongoose";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document, DocumentCategory } from "../../models/documents/document.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import WorkflowTemplate from "../../models/documents/workflowTemplate.model";
import { IMPORT_COLUMNS } from "../../shared/helpers/importHeaderValidator.helper";

const PASSWORD = "Password123";
const IMPORT_URL = "/api/export/import-proposal";
const CREATED_AT = new Date("2026-12-01T00:00:00.000Z");

describe("E2E — DEV-144 Đợt 1: sửa tài liệu khi thiếu khoa (B1) + nhập Excel chỉ cập nhật bản nháp (B7)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    ({ deptA, deptB } = await seedDepartments());

    await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin A", roleId: roleIds.ADMIN, departmentId: deptA });
    await seedUser({ username: "admin_nodept", password: PASSWORD, fullName: "Admin không khoa", roleId: roleIds.ADMIN });
    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    await seedUser({ username: "user_nodept", password: PASSWORD, fullName: "User không khoa", roleId: roleIds.USER });

    await seedUser({ username: "it_1", password: PASSWORD, fullName: "IT 1", roleId: roleIds.IT, departmentId: deptA });
    await seedUser({ username: "it_2", password: PASSWORD, fullName: "IT 2", roleId: roleIds.IT, departmentId: deptA });

    for (const u of ["admin_a", "admin_nodept", "user_a", "user_nodept", "it_1", "it_2"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  /* ---------------- B1 ---------------- */
  describe("B1 — PUT /api/documents/:id khi người gọi không thuộc khoa nào", () => {
    let docId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post("/api/documents/proposal")
        .set(as("admin_a"))
        .send({
          category: DocumentCategory.PROPOSAL,
          subType: "PROPOSE_INK",
          title: "Đề xuất B1 khoa A",
          department: deptA,
          meta: { items: [{ deviceName: "Máy in B1", quantity: 1, unitPrice: 0, totalPrice: 0 }], totalAmount: 0 },
        });
      expect(res.status).toBe(201);
      docId = res.body.data._id;
    });

    const put = (who: string, title: string) => request(app).put(`/api/documents/${docId}`).set(as(who)).send({ title });

    it("không token -> 401", async () => {
      const res = await request(app).put(`/api/documents/${docId}`).send({ title: "x" });
      expect(res.status).toBe(401);
    });

    it("🔒 user KHÔNG có khoa (có quyền DOCUMENT_UPDATE) -> 403, dữ liệu không đổi", async () => {
      const res = await put("user_nodept", "Bị sửa trái phép");
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/chưa thuộc khoa/);
      expect((await Document.findById(docId).lean())?.title).toBe("Đề xuất B1 khoa A");
    });

    it("user cùng khoa vẫn sửa được (200)", async () => {
      const res = await put("user_a", "Đề xuất B1 khoa A (đã sửa)");
      expect(res.status).toBe(200);
      expect((await Document.findById(docId).lean())?.title).toBe("Đề xuất B1 khoa A (đã sửa)");
    });

    it("ADMIN không có khoa vẫn sửa được tài liệu mọi khoa (200)", async () => {
      const res = await put("admin_nodept", "Admin không khoa sửa");
      expect(res.status).toBe(200);
      expect((await Document.findById(docId).lean())?.title).toBe("Admin không khoa sửa");
    });
  });


  /* ---------------- B2 + B3 ---------------- */
  describe("B2 + B3 — quy trình duyệt", () => {
    let templateId: string;
    let seq = 0;

    const newProposal = async () => {
      seq += 1;
      const res = await request(app)
        .post("/api/documents/proposal")
        .set(as("user_a"))
        .send({
          category: "PROPOSAL",
          subType: "PROPOSE_INK",
          title: `Đề xuất quy trình DEV-144 #${seq}`,
          department: deptA,
          meta: { items: [{ deviceName: "Máy in", quantity: 1, unitPrice: 100, totalPrice: 100 }], totalAmount: 100 },
        });
      expect(res.status).toBe(201);
      return res.body.data._id as string;
    };

    const submit = (documentId: string, tpl = templateId) =>
      request(app).post("/api/workflows/submit").set(as("user_a")).send({ documentId, templateId: tpl });

    beforeAll(async () => {
      templateId = (await WorkflowTemplate.create({ name: "DEV-144 1 bước IT", steps: [{ stepOrder: 1, name: "IT duyệt", role: "IT" }], isActive: true }))._id.toString();
    });

    it("B3: mẫu quy trình đã tắt → 400, không tạo quy trình, không đổi trạng thái giấy", async () => {
      const off = await WorkflowTemplate.create({ name: "DEV-144 đã tắt", steps: [{ stepOrder: 1, name: "IT duyệt", role: "IT" }], isActive: false });
      const docId = await newProposal();
      const res = await submit(docId, off._id.toString());
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/đã bị tắt/);
      expect(await WorkflowInstance.countDocuments({ documentId: docId })).toBe(0);
    });

    it("B3: mẫu còn bật vẫn gửi duyệt được (200)", async () => {
      const docId = await newProposal();
      expect((await submit(docId)).status).toBe(200);
    });

    it("B2: hai người cùng role duyệt ĐỒNG THỜI → chỉ một người thành công, bước chỉ được xử lý một lần", async () => {
      const docId = await newProposal();
      const wf = (await submit(docId)).body.data;
      const [a, b] = await Promise.all([
        request(app).post(`/api/workflows/${wf._id}/approve`).set(as("it_1")).send({}),
        request(app).post(`/api/workflows/${wf._id}/approve`).set(as("it_2")).send({}),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, expect.any(Number)]);
      expect([409, 400]).toContain(Math.max(a.status, b.status));

      const saved = await WorkflowInstance.findById(wf._id).lean();
      expect(saved!.status).toBe("approved");
      expect(saved!.steps[0].status).toBe("approved");
      expect((await Document.findById(docId).lean())!.workflowStatus).toBe("approved");
    });

    it("B2: hai bản đọc cũ cùng ghi → bản ghi sau gặp VersionError (không ghi chồng)", async () => {
      const docId = await newProposal();
      const wf = (await submit(docId)).body.data;
      const first: any = await WorkflowInstance.findById(wf._id);
      const second: any = await WorkflowInstance.findById(wf._id);
      first.steps[0].status = "approved";
      second.steps[0].status = "rejected";
      await first.save();
      await expect(second.save()).rejects.toMatchObject({ name: "VersionError" });
      expect((await WorkflowInstance.findById(wf._id).lean())!.steps[0].status).toBe("approved");
    });
  });

  /* ---------------- B7 ---------------- */
  describe("B7 — POST /api/export/import-proposal: chỉ cập nhật bản nháp", () => {
    const buildFile = async (rows: Array<{ title: string; device: string; qty: number; price?: number; inspection?: string }>) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Sheet1");
      ws.addRow(IMPORT_COLUMNS.map((c) => c.header));
      for (const r of rows) {
        ws.addRow(["", "PROPOSE_INK", "Khoa A (test)", r.title, r.device, CREATED_AT, r.qty, r.price ?? 100, "ghi chú", r.inspection ?? ""]);
      }
      return Buffer.from(await wb.xlsx.writeBuffer());
    };

    const importFile = (who: string | null, file: Buffer, dryRun = false) => {
      const req = request(app).post(`${IMPORT_URL}${dryRun ? "?dryRun=true" : ""}`);
      return (who ? req.set(as(who)) : req).attach("file", file, {
        filename: "de-xuat.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    };

    const findByTitle = (title: string) => Document.find({ title, category: DocumentCategory.PROPOSAL }).lean();

    it("không token -> 401; USER thiếu quyền nhập Excel -> 403", async () => {
      const file = await buildFile([{ title: "Đề xuất quyền", device: "Máy A", qty: 1 }]);
      expect((await importFile(null, file)).status).toBe(401);
      const res = await importFile("user_a", file);
      expect(res.status).toBe(403);
      expect(await findByTitle("Đề xuất quyền")).toHaveLength(0);
    });

    it("nhập mới -> tạo giấy; nhập lại dòng đó khi còn là bản nháp -> cập nhật và LƯU thật vào DB", async () => {
      const title = "Đề xuất B7 bản nháp";
      const first = await importFile("admin_a", await buildFile([{ title, device: "Máy in B7", qty: 1 }]));
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({ created: 1, updated: 0 });

      const second = await importFile("admin_a", await buildFile([{ title, device: "Máy in B7", qty: 5, price: 200 }]));
      expect(second.status).toBe(200);
      expect(second.body.data).toMatchObject({ created: 0, updated: 1 });
      expect(second.body.data.errors).toEqual([]);

      const docs = await findByTitle(title);
      expect(docs).toHaveLength(1);
      const meta = docs[0].meta as any;
      expect(meta.items[0]).toMatchObject({ deviceName: "Máy in B7", quantity: 5, unitPrice: 200, totalPrice: 1000 });
      expect(meta.totalAmount).toBe(1000);
    });

    it("🔒 giấy ĐÃ DUYỆT / HOÀN TẤT -> bỏ qua, không ghi đè, không tạo trùng (cả xem trước lẫn nhập thật)", async () => {
      for (const status of ["approved", "completed"]) {
        const title = `Đề xuất B7 ${status}`;
        await importFile("admin_a", await buildFile([{ title, device: "Máy khoá", qty: 1 }]));
        await Document.updateOne({ title, category: DocumentCategory.PROPOSAL }, { workflowStatus: status });

        const file = await buildFile([{ title, device: "Máy khoá", qty: 99 }]);
        const dry = await importFile("admin_a", file, true);
        expect(dry.body.data).toMatchObject({ created: 0, updated: 0, preview: [] });
        expect(dry.body.data.errors).toHaveLength(1);
        expect(dry.body.data.errors[0]).toMatchObject({ row: 2 });
        expect(dry.body.data.errors[0].message).toMatch(/Bỏ qua/);

        const real = await importFile("admin_a", file);
        expect(real.body.data).toMatchObject({ created: 0, updated: 0 });
        expect(real.body.data.errors).toHaveLength(1);

        const docs = await findByTitle(title);
        expect(docs).toHaveLength(1);
        expect((docs[0].meta as any).items[0].quantity).toBe(1);
      }
    });

    it("🔒 giấy ĐÃ ẨN (isActive=false) -> bỏ qua, không cập nhật và KHÔNG tạo bản trùng", async () => {
      const title = "Đề xuất B7 đã ẩn";
      await importFile("admin_a", await buildFile([{ title, device: "Máy ẩn", qty: 1 }]));
      await Document.updateOne({ title, category: DocumentCategory.PROPOSAL }, { isActive: false, deletedAt: new Date() });

      const res = await importFile("admin_a", await buildFile([{ title, device: "Máy ẩn", qty: 7 }]));
      expect(res.body.data).toMatchObject({ created: 0, updated: 0 });
      expect(res.body.data.errors[0].message).toMatch(/Bỏ qua.*ẩn/);

      const docs = await findByTitle(title);
      expect(docs).toHaveLength(1);
      expect(docs[0].isActive).toBe(false);
      expect((docs[0].meta as any).items[0].quantity).toBe(1);
    });

    it("🔒 giấy đang trong quy trình duyệt (pending + có workflowInstanceId) -> bỏ qua", async () => {
      const title = "Đề xuất B7 đang duyệt";
      await importFile("admin_a", await buildFile([{ title, device: "Máy đang duyệt", qty: 1 }]));
      await Document.updateOne({ title, category: DocumentCategory.PROPOSAL }, { workflowStatus: "pending", workflowInstanceId: new Types.ObjectId() });

      const res = await importFile("admin_a", await buildFile([{ title, device: "Máy đang duyệt", qty: 3 }]));
      expect(res.body.data).toMatchObject({ created: 0, updated: 0 });
      expect(res.body.data.errors[0].message).toMatch(/Bỏ qua.*quy trình/);
      expect(((await findByTitle(title))[0].meta as any).items[0].quantity).toBe(1);
    });

    it("giấy bị từ chối (rejected) vẫn là bản chưa chốt -> cập nhật được", async () => {
      const title = "Đề xuất B7 bị từ chối";
      await importFile("admin_a", await buildFile([{ title, device: "Máy từ chối", qty: 1 }]));
      await Document.updateOne({ title, category: DocumentCategory.PROPOSAL }, { workflowStatus: "rejected", workflowInstanceId: new Types.ObjectId() });

      const res = await importFile("admin_a", await buildFile([{ title, device: "Máy từ chối", qty: 2 }]));
      expect(res.body.data).toMatchObject({ created: 0, updated: 1 });
      expect(((await findByTitle(title))[0].meta as any).items[0].quantity).toBe(2);
    });

    it("giấy nháp nhiều thiết bị: chỉ thay đúng dòng trùng tên thiết bị, giữ các thiết bị khác, tính lại tổng", async () => {
      const title = "Đề xuất B7 nhiều thiết bị";
      await importFile("admin_a", await buildFile([{ title, device: "Máy X", qty: 1, price: 100 }]));
      await Document.updateOne(
        { title, category: DocumentCategory.PROPOSAL },
        {
          meta: {
            items: [
              { deviceName: "Máy X", quantity: 1, unitPrice: 100, totalPrice: 100 },
              { deviceName: "Máy Y", quantity: 2, unitPrice: 50, totalPrice: 100 },
            ],
            totalAmount: 200,
          },
        },
      );

      const res = await importFile("admin_a", await buildFile([{ title, device: "Máy X", qty: 3, price: 100 }]));
      expect(res.body.data).toMatchObject({ created: 0, updated: 1 });
      const meta = (await findByTitle(title))[0].meta as any;
      expect(meta.items).toHaveLength(2);
      expect(meta.items[0]).toMatchObject({ deviceName: "Máy X", quantity: 3, totalPrice: 300 });
      expect(meta.items[1]).toMatchObject({ deviceName: "Máy Y", quantity: 2, totalPrice: 100 });
      expect(meta.totalAmount).toBe(400);
    });

    it("biên bản đã xoá mềm KHÔNG chặn việc tạo biên bản mới khi nhập lại", async () => {
      const title = "Đề xuất B7 biên bản";
      const first = await importFile("admin_a", await buildFile([{ title, device: "Máy BB", qty: 1, inspection: "Drum 35A | SL:1 | 220000" }]));
      expect(first.body.data).toMatchObject({ created: 1, reportsCreated: 1 });
      const proposal = (await findByTitle(title))[0];
      await Document.updateMany({ category: DocumentCategory.REPORT, referenceTo: proposal._id }, { isActive: false, deletedAt: new Date() });

      const second = await importFile("admin_a", await buildFile([{ title, device: "Máy BB", qty: 1, inspection: "Drum 35A | SL:1 | 220000" }]));
      expect(second.body.data).toMatchObject({ updated: 1, reportsCreated: 1 });
      expect(await Document.countDocuments({ category: DocumentCategory.REPORT, referenceTo: proposal._id, isActive: true })).toBe(1);
    });
  });
});

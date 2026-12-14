/**
 * DEV-149 (2026-12-13) — E2E sửa phát hiện Đợt 2 của DEV-147 (rà logic module Tài liệu + quy trình duyệt), qua HTTP THẬT
 * (supertest + MongoDB in-memory replica set):
 *   L2-01  bước "cùng khoa" (cờ `sameDepartment`): duyệt/từ chối/hộp thư chỉ cho người cùng khoa; ADMIN duyệt thay; mẫu cũ (không cờ) giữ nguyên
 *   L2-02  khoá sửa nội dung khi quy trình đang chạy (ADMIN ngoại lệ; biên bản chờ giấy đề xuất không bị khoá)
 *   L2-03  xem quy trình của giấy khoa khác -> 403 (role liên khoa, cùng khoa, ADMIN vẫn xem được)
 *   L2-04  khôi phục biên bản: chặn trùng loại / chặn khi giấy đề xuất đã xoá
 *   L2-05  giấy đã duyệt/hoàn tất không gửi duyệt lại được
 *   L2-06  `createdAt` mặc định = giờ tạo thật (không phải giờ khởi động server)
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import WorkflowTemplate from "../../models/documents/workflowTemplate.model";

const PASSWORD = "Password123";

describe("E2E — Sửa phát hiện Đợt 2 (DEV-149)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  let userAId: string;
  let tplFlagged: string; // TRUONG_KHOA (cùng khoa) -> IT
  let tplLegacy: string; // TRUONG_KHOA không cờ (mẫu cũ)
  let tplBgd: string; // BAN_GIAM_DOC (liên khoa)
  const tokens: Record<string, string> = {};

  const login = async (username: string) =>
    (await request(app).post("/api/auths/login").send({ username, password: PASSWORD })).body.data.accessToken as string;

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  let seq = 0;
  const newDoc = async (extra: Record<string, any> = {}) => {
    seq += 1;
    const doc = await Document.create({
      category: DocumentCategory.PROPOSAL,
      subType: DocumentSubType.PROPOSE_PROCUREMENT,
      title: `Đề xuất DEV-149 #${seq}`,
      documentCode: `D149-${seq}`,
      department: deptA,
      createdBy: userAId,
      meta: { note: "ban dau" },
      ...extra,
    });
    return doc._id.toString();
  };

  const submit = (who: string, documentId: string, templateId: string) =>
    request(app).post("/api/workflows/submit").set(auth(who)).send({ documentId, templateId });

  const submitOk = async (who: string, documentId: string, templateId: string) => {
    const res = await submit(who, documentId, templateId);
    expect(res.status).toBe(200);
    return res.body.data._id as string;
  };

  const pendingIds = async (who: string) => {
    const res = await request(app).get("/api/workflows/pending?limit=100").set(auth(who));
    expect(res.status).toBe(200);
    return (res.body.data as any[]).map((w) => String(w.documentId?._id ?? w.documentId));
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;

    const roleIds = await seedRbac();
    const depts = await seedDepartments();
    deptA = depts.deptA;
    deptB = depts.deptB;

    userAId = (await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA }))._id.toString();
    await seedUser({ username: "user_b", password: PASSWORD, fullName: "User khoa B", roleId: roleIds.USER, departmentId: deptB });
    await seedUser({ username: "tk_a", password: PASSWORD, fullName: "Trưởng khoa A", roleId: roleIds.TRUONG_KHOA, departmentId: deptA });
    await seedUser({ username: "tk_b", password: PASSWORD, fullName: "Trưởng khoa B", roleId: roleIds.TRUONG_KHOA, departmentId: deptB });
    await seedUser({ username: "tk_nodept", password: PASSWORD, fullName: "Trưởng khoa chưa gán khoa", roleId: roleIds.TRUONG_KHOA });
    await seedUser({ username: "it_a", password: PASSWORD, fullName: "IT khoa A", roleId: roleIds.IT, departmentId: deptA });
    await seedUser({ username: "bgd_b", password: PASSWORD, fullName: "Ban giám đốc (khoa B)", roleId: roleIds.BAN_GIAM_DOC, departmentId: deptB });
    await seedUser({ username: "admin_b", password: PASSWORD, fullName: "Admin khoa B", roleId: roleIds.ADMIN, departmentId: deptB });

    for (const u of ["user_a", "user_b", "tk_a", "tk_b", "tk_nodept", "it_a", "bgd_b", "admin_b"]) tokens[u] = await login(u);

    tplFlagged = (
      await WorkflowTemplate.create({
        name: "Trưởng khoa (cùng khoa) -> IT",
        steps: [
          { stepOrder: 0, name: "Trưởng khoa duyệt", role: "TRUONG_KHOA", sameDepartment: true },
          { stepOrder: 1, name: "IT duyệt", role: "IT" },
        ],
      })
    )._id.toString();
    tplLegacy = (
      await WorkflowTemplate.create({
        name: "Mẫu cũ (không cờ)",
        steps: [{ stepOrder: 0, name: "Trưởng khoa duyệt", role: "TRUONG_KHOA" }],
      })
    )._id.toString();
    tplBgd = (
      await WorkflowTemplate.create({
        name: "Ban giám đốc (liên khoa)",
        steps: [{ stepOrder: 0, name: "Ban giám đốc duyệt", role: "BAN_GIAM_DOC" }],
      })
    )._id.toString();
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  /* ---------------------------------------------------------------- L2-01 */
  describe("L2-01 — bước 'cùng khoa'", () => {
    it("tạo mẫu qua API lưu được cờ sameDepartment", async () => {
      const res = await request(app)
        .post("/api/workflows/templates")
        .set(auth("admin_b"))
        .send({
          name: "Mẫu tạo qua API",
          steps: [{ stepOrder: 0, name: "Trưởng khoa duyệt", role: "TRUONG_KHOA", sameDepartment: true }],
        });
      expect(res.status).toBe(201);
      expect(res.body.data.steps[0].sameDepartment).toBe(true);
    });

    it("trưởng khoa khoa KHÁC: không thấy trong hộp thư, duyệt 403, từ chối 403; trạng thái không đổi", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplFlagged);

      expect(await pendingIds("tk_b")).not.toContain(docId);
      expect(await pendingIds("tk_a")).toContain(docId);

      const approve = await request(app).post(`/api/workflows/${wfId}/approve`).set(auth("tk_b")).send({});
      expect(approve.status).toBe(403);
      const reject = await request(app).post(`/api/workflows/${wfId}/reject`).set(auth("tk_b")).send({});
      expect(reject.status).toBe(403);

      const wf = await WorkflowInstance.findById(wfId).lean();
      expect(wf!.status).toBe("pending");
      expect(wf!.currentStep).toBe(0);
      expect(wf!.steps[0].sameDepartment).toBe(true);
    });

    it("trưởng khoa chưa gán khoa: không duyệt được (fail-closed) và hộp thư không có việc 'cùng khoa'", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplFlagged);

      expect(await pendingIds("tk_nodept")).not.toContain(docId);
      const res = await request(app).post(`/api/workflows/${wfId}/approve`).set(auth("tk_nodept")).send({});
      expect(res.status).toBe(403);
    });

    it("trưởng khoa CÙNG khoa duyệt được và quy trình đi tiếp sang bước IT", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplFlagged);

      const res = await request(app).post(`/api/workflows/${wfId}/approve`).set(auth("tk_a")).send({});
      expect(res.status).toBe(200);
      expect(res.body.data.currentStep).toBe(1);
    });

    it("ADMIN khoa khác vẫn duyệt thay được (ghi chú 'ADMIN duyệt thay')", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplFlagged);

      const res = await request(app).post(`/api/workflows/${wfId}/approve`).set(auth("admin_b")).send({});
      expect(res.status).toBe(200);
      expect(res.body.data.steps[0].comment).toContain("ADMIN duyệt thay");
    });

    it("mẫu cũ KHÔNG có cờ: hành vi cũ giữ nguyên (trưởng khoa khoa khác vẫn duyệt được)", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplLegacy);

      expect(await pendingIds("tk_b")).toContain(docId);
      const res = await request(app).post(`/api/workflows/${wfId}/approve`).set(auth("tk_b")).send({});
      expect(res.status).toBe(200);
    });

    it("role liên khoa (không cờ) vẫn thấy và duyệt giấy khoa khác", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplBgd);

      expect(await pendingIds("bgd_b")).toContain(docId);
      const res = await request(app).post(`/api/workflows/${wfId}/approve`).set(auth("bgd_b")).send({});
      expect(res.status).toBe(200);
    });
  });

  /* ---------------------------------------------------------------- L2-02 */
  describe("L2-02 — khoá sửa khi quy trình đang chạy", () => {
    const edit = (who: string, id: string, title: string) =>
      request(app).put(`/api/documents/${id}`).set(auth(who)).send({ title });

    it("đang chờ duyệt: người thường sửa 400, ADMIN sửa 200", async () => {
      const id = await newDoc();
      await submitOk("user_a", id, tplBgd);

      const blocked = await edit("it_a", id, "Sửa khi đang duyệt");
      expect(blocked.status).toBe(400);
      expect(blocked.body.message).toContain("đang trong quy trình duyệt");
      expect((await Document.findById(id).lean())!.title).not.toBe("Sửa khi đang duyệt");

      const byAdmin = await edit("admin_b", id, "Admin sửa");
      expect(byAdmin.status).toBe(200);
      expect((await Document.findById(id).lean())!.title).toBe("Admin sửa");
    });

    it("chưa gửi duyệt: sửa được (workflowStatus mặc định 'pending' KHÔNG bị coi là đang duyệt)", async () => {
      const id = await newDoc();
      expect((await edit("it_a", id, "Chưa gửi duyệt")).status).toBe(200);
    });

    it("huỷ quy trình (người tạo, chưa ai duyệt) -> sửa lại được; bị từ chối -> sửa được", async () => {
      const id = await newDoc();
      const wfId = await submitOk("user_a", id, tplBgd);
      expect((await edit("it_a", id, "Khi đang duyệt")).status).toBe(400);

      const cancel = await request(app).post(`/api/workflows/${wfId}/cancel`).set(auth("user_a")).send({});
      expect(cancel.status).toBe(200);
      expect((await edit("it_a", id, "Sau khi huỷ")).status).toBe(200);

      const id2 = await newDoc();
      const wf2 = await submitOk("user_a", id2, tplBgd);
      expect((await request(app).post(`/api/workflows/${wf2}/reject`).set(auth("bgd_b")).send({})).status).toBe(200);
      expect((await edit("it_a", id2, "Sau khi bị từ chối")).status).toBe(200);
    });

    it("biên bản đã tự gửi duyệt nhưng giấy đề xuất còn chờ (chưa ai duyệt được): vẫn sửa được", async () => {
      const proposalId = await newDoc({ subType: DocumentSubType.PROPOSE_REPAIR });
      await submitOk("user_a", proposalId, tplBgd);
      const reportId = await newDoc({
        category: DocumentCategory.REPORT,
        subType: DocumentSubType.CHECK_DAMAGE,
        referenceTo: [proposalId],
      });
      await submitOk("user_a", reportId, tplBgd);

      const res = await request(app)
        .put(`/api/documents/${reportId}`)
        .set(auth("it_a"))
        .send({ meta: { note: "điền tiếp biên bản" } });
      expect(res.status).toBe(200);
    });
  });

  /* ---------------------------------------------------------------- L2-03 */
  describe("L2-03 — xem quy trình của giấy khoa khác", () => {
    it("user khoa khác: 403 ở cả 2 route; cùng khoa, ADMIN, role liên khoa tham gia: 200", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplBgd);

      for (const path of [`/api/workflows/document/${docId}`, `/api/workflows/${wfId}`]) {
        expect((await request(app).get(path).set(auth("user_b"))).status).toBe(403);
        expect((await request(app).get(path).set(auth("user_a"))).status).toBe(200);
        expect((await request(app).get(path).set(auth("admin_b"))).status).toBe(200);
        expect((await request(app).get(path).set(auth("bgd_b"))).status).toBe(200);
      }
    });

    it("trưởng khoa khoa khác với bước 'cùng khoa': 403 (không dùng tư cách role tham gia để xem)", async () => {
      const docId = await newDoc();
      const wfId = await submitOk("user_a", docId, tplFlagged);

      expect((await request(app).get(`/api/workflows/document/${docId}`).set(auth("tk_b"))).status).toBe(403);
      expect((await request(app).get(`/api/workflows/${wfId}`).set(auth("tk_b"))).status).toBe(403);
      expect((await request(app).get(`/api/workflows/${wfId}`).set(auth("tk_a"))).status).toBe(200);
    });

    it("giấy chưa có quy trình: 200 với data null (DEV-154 L7-06, trước đây 404)", async () => {
      const docId = await newDoc();
      const res = await request(app).get(`/api/workflows/document/${docId}`).set(auth("user_a"));
      expect(res.status).toBe(200);
      expect(res.body.data).toBeNull();
    });

    it("không đăng nhập: 401", async () => {
      const docId = await newDoc();
      expect((await request(app).get(`/api/workflows/document/${docId}`)).status).toBe(401);
    });
  });

  /* ---------------------------------------------------------------- L2-04 */
  describe("L2-04 — khôi phục biên bản", () => {
    const hidden = { isActive: false, deletedAt: new Date() };
    const restore = (who: string, id: string) => request(app).patch(`/api/documents/restore/${id}`).set(auth(who));

    it("giấy đề xuất đã có biên bản cùng loại đang hoạt động -> khôi phục biên bản cũ bị 409", async () => {
      const proposalId = await newDoc({ subType: DocumentSubType.PROPOSE_REPAIR });
      const old = await newDoc({ category: DocumentCategory.REPORT, subType: DocumentSubType.CHECK_DAMAGE, referenceTo: [proposalId], ...hidden });
      await newDoc({ category: DocumentCategory.REPORT, subType: DocumentSubType.CHECK_DAMAGE, referenceTo: [proposalId] });

      const res = await restore("admin_b", old);
      expect(res.status).toBe(409);
      expect((await Document.findById(old).lean())!.isActive).toBe(false);
    });

    it("giấy đề xuất đã bị xoá -> khôi phục biên bản bị 400 (không tạo biên bản mồ côi)", async () => {
      const proposalId = await newDoc({ subType: DocumentSubType.PROPOSE_REPAIR, ...hidden });
      const report = await newDoc({ category: DocumentCategory.REPORT, subType: DocumentSubType.CHECK_DAMAGE, referenceTo: [proposalId], ...hidden });

      const res = await restore("admin_b", report);
      expect(res.status).toBe(400);
      expect((await Document.findById(report).lean())!.isActive).toBe(false);
    });

    it("khôi phục hợp lệ vẫn chạy: biên bản duy nhất của giấy đề xuất còn hoạt động; giấy đề xuất đã xoá khôi phục được", async () => {
      const proposalId = await newDoc({ subType: DocumentSubType.PROPOSE_REPAIR });
      const report = await newDoc({ category: DocumentCategory.REPORT, subType: DocumentSubType.CHECK_DAMAGE, referenceTo: [proposalId], ...hidden });
      expect((await restore("admin_b", report)).status).toBe(200);
      expect((await Document.findById(report).lean())!.isActive).toBe(true);

      const deletedProposal = await newDoc({ ...hidden });
      expect((await restore("admin_b", deletedProposal)).status).toBe(200);
    });

    it("biên bản KHÁC loại cùng giấy đề xuất không bị coi là trùng", async () => {
      const proposalId = await newDoc({ subType: DocumentSubType.PROPOSE_INK });
      const old = await newDoc({ category: DocumentCategory.REPORT, subType: DocumentSubType.CONFIRM_STATUS, referenceTo: [proposalId], ...hidden });
      await newDoc({ category: DocumentCategory.REPORT, subType: DocumentSubType.CHECK_DAMAGE, referenceTo: [proposalId] });
      expect((await restore("admin_b", old)).status).toBe(200);
    });
  });

  /* ---------------------------------------------------------------- L2-05 */
  describe("L2-05 — giấy đã duyệt/hoàn tất không gửi duyệt lại", () => {
    it("giấy 'completed' không có quy trình (giấy sinh từ bảng kê / nhập bù đã ký) -> 400, trạng thái giữ nguyên", async () => {
      const id = await newDoc({ workflowStatus: "completed" });
      const res = await submit("user_a", id, tplBgd);
      expect(res.status).toBe(400);
      expect(await WorkflowInstance.countDocuments({ documentId: id })).toBe(0);
      expect((await Document.findById(id).lean())!.workflowStatus).toBe("completed");
      // và vẫn khoá sửa
      expect((await request(app).put(`/api/documents/${id}`).set(auth("it_a")).send({ title: "x" })).status).toBe(400);
    });

    it("giấy 'approved' không có quy trình -> 400", async () => {
      const id = await newDoc({ workflowStatus: "approved" });
      expect((await submit("user_a", id, tplBgd)).status).toBe(400);
    });

    it("giấy bị từ chối vẫn gửi lại được (không bị chặn nhầm)", async () => {
      const id = await newDoc();
      const wfId = await submitOk("user_a", id, tplBgd);
      expect((await request(app).post(`/api/workflows/${wfId}/reject`).set(auth("bgd_b")).send({})).status).toBe(200);
      expect((await submit("user_a", id, tplBgd)).status).toBe(200);
    });
  });

  /* ---------------------------------------------------------------- L2-06 */
  describe("L2-06 — createdAt mặc định", () => {
    it("2 giấy tạo cách nhau 1,2 s (không truyền createdAt) có createdAt khác nhau và sát giờ tạo thật", async () => {
      const t0 = Date.now();
      const a = await Document.create({
        category: DocumentCategory.PROPOSAL,
        subType: DocumentSubType.PROPOSE_PROCUREMENT,
        title: "createdAt A",
        documentCode: "D149-CA",
        department: deptA,
        meta: { note: "x" },
      });
      await new Promise((r) => setTimeout(r, 1200));
      const b = await Document.create({
        category: DocumentCategory.PROPOSAL,
        subType: DocumentSubType.PROPOSE_PROCUREMENT,
        title: "createdAt B",
        documentCode: "D149-CB",
        department: deptA,
        meta: { note: "x" },
      });
      expect(b.createdAt!.getTime()).toBeGreaterThan(a.createdAt!.getTime());
      expect(Math.abs(a.createdAt!.getTime() - t0)).toBeLessThan(1000);
      expect(Math.abs(b.createdAt!.getTime() - Date.now())).toBeLessThan(1000);
    });

    it("createdAt truyền tay (đường 'bản giấy') vẫn được giữ", async () => {
      const paperDate = new Date(2026, 8, 5, 8, 30);
      const d = await Document.create({
        category: DocumentCategory.PROPOSAL,
        subType: DocumentSubType.PROPOSE_PROCUREMENT,
        title: "createdAt giấy",
        documentCode: "D149-CP",
        department: deptA,
        meta: { note: "x" },
        createdAt: paperDate,
      });
      expect(d.createdAt!.getTime()).toBe(paperDate.getTime());
    });
  });
});

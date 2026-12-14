/**
 * DEV-142 — E2E: biên bản TỰ ĐỘNG gửi duyệt theo giấy đề xuất (qua HTTP thật + MongoDB in-memory replica set).
 *
 * Quy tắc user chốt (2026-12-10):
 *   1. Biên bản tự gửi duyệt, đi theo quy trình của giấy đề xuất: lưu biên bản khi giấy đề xuất đã/đang có quy trình → gửi
 *      ngay; giấy đề xuất được gửi duyệt → các biên bản của nó gửi theo.
 *   2. Biên bản chỉ được DUYỆT sau khi giấy đề xuất duyệt xong (400 nếu duyệt sớm; từ chối thì vẫn được).
 *   3. Giấy đề xuất bị từ chối/huỷ → quy trình của biên bản tự huỷ; giấy đề xuất gửi lại → biên bản tự gửi lại.
 * Bảo mật: tự gửi chỉ khi người tạo biên bản có WORKFLOW_SUBMIT (không phải đường vòng quyền); không thêm route mới.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document } from "../../models/documents/document.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import WorkflowTemplate from "../../models/documents/workflowTemplate.model";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";

const PASSWORD = "Password123";

describe("E2E — Biên bản tự động gửi duyệt theo giấy đề xuất (DEV-142)", () => {
  let app: import("express").Express;
  let deptA: string;
  let templateId: string;
  const tokens: Record<string, string> = {};

  const login = async (username: string) =>
    (await request(app).post("/api/auths/login").send({ username, password: PASSWORD })).body.data.accessToken as string;

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  let seq = 0;
  const createProposal = async (who = "creator") => {
    seq += 1;
    const res = await request(app)
      .post("/api/documents/proposal")
      .set(auth(who))
      .send({
        category: "PROPOSAL",
        subType: "PROPOSE_INK",
        title: `Đề xuất thay mực DEV-142 #${seq}`,
        department: deptA,
        meta: { items: [{ deviceName: "Máy in", quantity: 1, unitPrice: 100000, totalPrice: 100000 }], totalAmount: 100000 },
      });
    expect(res.status).toBe(201);
    return res.body.data._id as string;
  };

  const createReport = async (proposalId: string, who = "creator") =>
    request(app)
      .post("/api/documents/proposal")
      .set(auth(who))
      .send({ category: "REPORT", subType: "CONFIRM_STATUS", title: `Biên bản DEV-142 #${seq}`, department: deptA, referenceTo: proposalId, meta: {} });

  const submit = async (documentId: string, who = "creator") =>
    request(app).post("/api/workflows/submit").set(auth(who)).send({ documentId, templateId });

  const workflowsOf = (documentId: string) => WorkflowInstance.find({ documentId }).sort({ createdAt: 1 });

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;

    const roleIds = await seedRbac();
    deptA = (await seedDepartments()).deptA;

    await seedUser({ username: "creator", password: PASSWORD, fullName: "Người tạo", roleId: roleIds["USER"], departmentId: deptA });
    await seedUser({ username: "approver", password: PASSWORD, fullName: "Người duyệt IT", roleId: roleIds["IT"], departmentId: deptA });

    // Role có DOCUMENT_CREATE nhưng KHÔNG có WORKFLOW_SUBMIT — để kiểm tra tự gửi không phải đường vòng quyền.
    const perms = await Permission.find({ name: { $in: ["DOCUMENT_CREATE", "DOCUMENT_VIEW"] } });
    const noSubmitRole = await Role.create({ name: "CHI_TAO_GIAY", permissions: perms.map((p) => p._id), isSystemRole: false });
    await seedUser({ username: "nosubmit", password: PASSWORD, fullName: "Chỉ tạo giấy", roleId: noSubmitRole._id.toString(), departmentId: deptA });

    const template = await WorkflowTemplate.create({
      name: "Duyệt đề xuất DEV-142 (1 bước, IT)",
      steps: [{ stepOrder: 1, name: "IT duyệt", role: "IT" }],
      isActive: true,
    });
    templateId = template._id.toString();

    for (const u of ["creator", "approver", "nosubmit"]) tokens[u] = await login(u);
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("biên bản lưu TRƯỚC khi giấy đề xuất gửi duyệt: chưa có quy trình; giấy đề xuất gửi duyệt → biên bản tự gửi theo cùng quy trình", async () => {
    const proposalId = await createProposal();
    const reportRes = await createReport(proposalId);
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body.data._id as string;
    expect(await workflowsOf(reportId)).toHaveLength(0);

    expect((await submit(proposalId)).status).toBe(200);

    const reportWfs = await workflowsOf(reportId);
    expect(reportWfs).toHaveLength(1);
    expect(reportWfs[0].status).toBe("pending");
    expect(String(reportWfs[0].templateId)).toBe(templateId);
    const report = await Document.findById(reportId);
    expect(report!.workflowStatus).toBe("pending");
    expect(String(report!.workflowInstanceId)).toBe(String(reportWfs[0]._id));
  });

  it("biên bản duyệt SỚM (giấy đề xuất còn chờ) → 400, quy trình biên bản không đổi; duyệt giấy đề xuất xong thì biên bản duyệt được", async () => {
    const proposalId = await createProposal();
    const reportId = (await createReport(proposalId)).body.data._id as string;
    const proposalWf = (await submit(proposalId)).body.data;
    const [reportWf] = await workflowsOf(reportId);

    const early = await request(app).post(`/api/workflows/${reportWf._id}/approve`).set(auth("approver")).send({});
    expect(early.status).toBe(400);
    expect(early.body.message).toMatch(/giấy đề xuất/i);
    const stillPending = await WorkflowInstance.findById(reportWf._id);
    expect(stillPending!.status).toBe("pending");
    expect(stillPending!.steps[0].status).toBe("pending");

    expect((await request(app).post(`/api/workflows/${proposalWf._id}/approve`).set(auth("approver")).send({})).status).toBe(200);

    const late = await request(app).post(`/api/workflows/${reportWf._id}/approve`).set(auth("approver")).send({});
    expect(late.status).toBe(200);
    expect((await Document.findById(reportId))!.workflowStatus).toBe("approved");
  });

  it("hộp thư chờ duyệt: biên bản chưa duyệt được KHÔNG hiện; hiện ngay khi giấy đề xuất duyệt xong", async () => {
    const proposalId = await createProposal();
    const reportId = (await createReport(proposalId)).body.data._id as string;
    const proposalWf = (await submit(proposalId)).body.data;

    const idsOf = async () => {
      const res = await request(app).get("/api/workflows/pending?limit=100").set(auth("approver"));
      expect(res.status).toBe(200);
      return (res.body.data as any[]).map((w) => String(w.documentId?._id ?? w.documentId));
    };

    const before = await idsOf();
    expect(before).toContain(proposalId);
    expect(before).not.toContain(reportId);

    await request(app).post(`/api/workflows/${proposalWf._id}/approve`).set(auth("approver")).send({});
    expect(await idsOf()).toContain(reportId);
  });

  it("từ chối biên bản khi giấy đề xuất còn chờ vẫn được (chỉ DUYỆT mới bị chặn)", async () => {
    const proposalId = await createProposal();
    const reportId = (await createReport(proposalId)).body.data._id as string;
    await submit(proposalId);
    const [reportWf] = await workflowsOf(reportId);

    const res = await request(app).post(`/api/workflows/${reportWf._id}/reject`).set(auth("approver")).send({ comment: "Sai thông tin" });
    expect(res.status).toBe(200);
    expect((await Document.findById(reportId))!.workflowStatus).toBe("rejected");
  });

  it("biên bản lưu SAU khi giấy đề xuất đã duyệt xong → tự gửi ngay và duyệt được ngay", async () => {
    const proposalId = await createProposal();
    const proposalWf = (await submit(proposalId)).body.data;
    await request(app).post(`/api/workflows/${proposalWf._id}/approve`).set(auth("approver")).send({});

    const reportId = (await createReport(proposalId)).body.data._id as string;
    const [reportWf] = await workflowsOf(reportId);
    expect(reportWf.status).toBe("pending");
    expect(String(reportWf.templateId)).toBe(templateId);

    expect((await request(app).post(`/api/workflows/${reportWf._id}/approve`).set(auth("approver")).send({})).status).toBe(200);
  });

  it("biên bản lưu khi giấy đề xuất ĐANG chờ duyệt → tự gửi nhưng chưa duyệt được (400)", async () => {
    const proposalId = await createProposal();
    await submit(proposalId);

    const reportId = (await createReport(proposalId)).body.data._id as string;
    const [reportWf] = await workflowsOf(reportId);
    expect(reportWf.status).toBe("pending");
    expect((await request(app).post(`/api/workflows/${reportWf._id}/approve`).set(auth("approver")).send({})).status).toBe(400);
  });

  it("giấy đề xuất bị TỪ CHỐI → quy trình biên bản tự huỷ; giấy đề xuất gửi lại → biên bản tự gửi lại", async () => {
    const proposalId = await createProposal();
    const reportId = (await createReport(proposalId)).body.data._id as string;
    const proposalWf = (await submit(proposalId)).body.data;

    expect((await request(app).post(`/api/workflows/${proposalWf._id}/reject`).set(auth("approver")).send({ comment: "Thiếu số liệu" })).status).toBe(200);

    const afterReject = await workflowsOf(reportId);
    expect(afterReject).toHaveLength(1);
    expect(afterReject[0].status).toBe("cancelled");
    expect((await Document.findById(reportId))!.workflowStatus).toBe("cancelled");
    expect(afterReject[0].steps[0].comment).toMatch(/từ chối/);

    expect((await submit(proposalId)).status).toBe(200);
    const afterResubmit = await workflowsOf(reportId);
    expect(afterResubmit).toHaveLength(2);
    expect(afterResubmit[1].status).toBe("pending");
    expect((await Document.findById(reportId))!.workflowStatus).toBe("pending");
  });

  it("giấy đề xuất bị HUỶ bởi người tạo → quy trình biên bản tự huỷ", async () => {
    const proposalId = await createProposal();
    const reportId = (await createReport(proposalId)).body.data._id as string;
    const proposalWf = (await submit(proposalId)).body.data;

    expect((await request(app).post(`/api/workflows/${proposalWf._id}/cancel`).set(auth("creator")).send({})).status).toBe(200);

    const [reportWf] = await workflowsOf(reportId);
    expect(reportWf.status).toBe("cancelled");
    expect((await Document.findById(reportId))!.workflowStatus).toBe("cancelled");
  });

  it("giấy đề xuất đã bị từ chối → biên bản lưu mới KHÔNG tự gửi", async () => {
    const proposalId = await createProposal();
    const proposalWf = (await submit(proposalId)).body.data;
    await request(app).post(`/api/workflows/${proposalWf._id}/reject`).set(auth("approver")).send({});

    const reportId = (await createReport(proposalId)).body.data._id as string;
    expect(await workflowsOf(reportId)).toHaveLength(0);
  });

  it("🔒 người tạo biên bản KHÔNG có WORKFLOW_SUBMIT → biên bản lưu được nhưng KHÔNG tự gửi duyệt (và gửi tay bị 403, không token 401)", async () => {
    const proposalId = await createProposal();
    await submit(proposalId);

    const reportRes = await createReport(proposalId, "nosubmit");
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body.data._id as string;
    expect(await workflowsOf(reportId)).toHaveLength(0);

    expect((await submit(reportId, "nosubmit")).status).toBe(403);
    expect((await request(app).post("/api/workflows/submit").send({ documentId: reportId, templateId })).status).toBe(401);
  });

  it("giấy đề xuất không có biên bản vẫn duyệt như cũ (không bị quy tắc biên bản chặn nhầm)", async () => {
    const proposalId = await createProposal();
    const proposalWf = (await submit(proposalId)).body.data;
    expect((await request(app).post(`/api/workflows/${proposalWf._id}/approve`).set(auth("approver")).send({})).status).toBe(200);
    expect((await Document.findById(proposalId))!.workflowStatus).toBe("approved");
  });
});

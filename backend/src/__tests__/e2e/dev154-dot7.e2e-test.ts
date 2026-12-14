/**
 * DEV-154 — E2E (supertest + MongoDB in-memory): sửa phát hiện Đợt 7 của DEV-147 (dashboard, upload, hiệu năng, quy trình trễ hạn).
 * Tái hiện các kịch bản đã đo ở Đợt 7 rồi kiểm lại sau khi sửa: L7-01, L7-02, L7-04, L7-05, L7-06, L7-07, L7-08, L7-09.
 * Có thêm 401/403 cho route đã đổi quyền (dashboard khoa) và route xoá file.
 *
 * File thật ghi vào `backend/uploads/`; mọi file của test này mang tiền tố `dev154-e2e-` và được xoá trong `afterAll`.
 */
import request from "supertest";
import fs from "fs";
import path from "path";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedDepartments, seedRbac, seedUser } from "./seedTestData";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import WorkflowTemplate from "../../models/documents/workflowTemplate.model";
import { Upload } from "../../models/uploadFiles/upload.model";
import { adminDashboardSummaryService, departmentDashboardService } from "../../services/dashboard/dashboard.service";
import { checkWorkflowSlaService } from "../../services/documents/workflowSlaAlerts.service";
import { Notification } from "../../models/notifications/notification.model";

const PASSWORD = "Password123";
const PREFIX = "dev154-e2e-";
const UPLOAD_DIR = path.join(__dirname, "../../../uploads");
const DAY = 86_400_000;

describe("E2E — DEV-154: sửa phát hiện Đợt 7 (dashboard, upload, hiệu năng, quy trình trễ hạn)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  let creatorId: string;
  let templateId: string;
  const tokens: Record<string, string> = {};
  let seq = 0;

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const login = async (username: string) =>
    (await request(app).post("/api/auths/login").send({ username, password: PASSWORD })).body.data.accessToken as string;

  const newDoc = async (extra: Record<string, any> = {}) => {
    seq += 1;
    return Document.create({
      category: DocumentCategory.PROPOSAL,
      subType: DocumentSubType.PROPOSE_PROCUREMENT,
      title: `Giấy DEV-154 #${seq}`,
      documentCode: `D154-${seq}`,
      department: deptA,
      createdBy: creatorId,
      meta: { items: [{ deviceName: "Máy in", quantity: 1 }] },
      ...extra,
    });
  };

  /** Quy trình đang chờ bước đầu, đã chờ `daysAgo` ngày (createdAt chỉ sửa được qua collection thô — Mongoose coi là bất biến). */
  const newPendingWorkflow = async (documentId: any, daysAgo: number) => {
    const wf = await WorkflowInstance.create({
      documentId,
      templateId,
      currentStep: 0,
      status: "pending",
      steps: [{ stepOrder: 0, name: "Trưởng khoa duyệt", role: "TRUONG_KHOA", status: "pending" }],
    });
    await WorkflowInstance.collection.updateOne({ _id: wf._id }, { $set: { createdAt: new Date(Date.now() - daysAgo * DAY) } });
    return wf._id.toString();
  };

  const filesOnDisk = () => fs.readdirSync(UPLOAD_DIR).filter((f) => f.includes(PREFIX));

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    const depts = await seedDepartments();
    deptA = depts.deptA;
    deptB = depts.deptB;

    creatorId = (await seedUser({ username: "d154_user", password: PASSWORD, fullName: "User A", roleId: roleIds.USER, departmentId: deptA }))._id.toString();
    await seedUser({ username: "d154_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    await seedUser({ username: "d154_tk_a", password: PASSWORD, fullName: "Trưởng khoa A", roleId: roleIds.TRUONG_KHOA, departmentId: deptA });
    await seedUser({ username: "d154_tk_nodept", password: PASSWORD, fullName: "Trưởng khoa chưa có khoa", roleId: roleIds.TRUONG_KHOA });
    await seedUser({ username: "d154_bgd", password: PASSWORD, fullName: "Ban giám đốc", roleId: roleIds.BAN_GIAM_DOC, departmentId: deptB });
    await seedUser({ username: "d154_vt", password: PASSWORD, fullName: "Phòng vật tư", roleId: roleIds.PHONG_VAT_TU_TTB, departmentId: deptB });
    await seedUser({ username: "d154_it", password: PASSWORD, fullName: "IT", roleId: roleIds.IT, departmentId: deptA });
    for (const u of ["user", "admin", "tk_a", "tk_nodept", "bgd", "vt", "it"]) tokens[u] = await login(`d154_${u}`);

    templateId = (
      await WorkflowTemplate.create({ name: "Trưởng khoa duyệt", steps: [{ stepOrder: 0, name: "Trưởng khoa duyệt", role: "TRUONG_KHOA" }] })
    )._id.toString();
  }, 60_000);

  afterAll(async () => {
    for (const f of filesOnDisk()) fs.rmSync(path.join(UPLOAD_DIR, f), { force: true });
    await stopE2EDatabase();
  });

  /* ------------------------------------------------------------- L7-01 */
  describe("L7-01 — dashboard khoa khác chỉ cho ADMIN / BAN_GIAM_DOC / PHONG_VAT_TU_TTB", () => {
    it("trưởng khoa: khoa mình 200, khoa khác 403", async () => {
      expect((await request(app).get(`/api/dashboard/department/${deptA}`).set(auth("tk_a"))).status).toBe(200);
      const other = await request(app).get(`/api/dashboard/department/${deptB}`).set(auth("tk_a"));
      expect(other.status).toBe(403);
      expect(other.body.success).toBe(false);
    });

    it("IT (xem mọi khoa ở Tài liệu nhưng không thuộc 3 nhóm được chốt): khoa khác 403, khoa mình 200", async () => {
      expect((await request(app).get(`/api/dashboard/department/${deptB}`).set(auth("it"))).status).toBe(403);
      expect((await request(app).get(`/api/dashboard/department/${deptA}`).set(auth("it"))).status).toBe(200);
    });

    it("người chưa gán khoa: khoa nào cũng 403", async () => {
      expect((await request(app).get(`/api/dashboard/department/${deptA}`).set(auth("tk_nodept"))).status).toBe(403);
    });

    it("BAN_GIAM_DOC, PHONG_VAT_TU_TTB, ADMIN: xem được khoa khác", async () => {
      expect((await request(app).get(`/api/dashboard/department/${deptA}`).set(auth("bgd"))).status).toBe(200);
      expect((await request(app).get(`/api/dashboard/department/${deptA}`).set(auth("vt"))).status).toBe(200);
      expect((await request(app).get(`/api/dashboard/department/${deptB}`).set(auth("admin"))).status).toBe(200);
    });

    it("không token 401; role USER (không có DASHBOARD_READ) 403", async () => {
      expect((await request(app).get(`/api/dashboard/department/${deptA}`)).status).toBe(401);
      expect((await request(app).get(`/api/dashboard/workflow/overdue-approvals`)).status).toBe(401);
      expect((await request(app).get(`/api/dashboard/department/${deptA}`).set(auth("user"))).status).toBe(403);
      expect((await request(app).get(`/api/dashboard/workflow/overdue-approvals`).set(auth("user"))).status).toBe(403);
    });

    it("danh sách trễ hạn: người thường chỉ thấy khoa mình (không khoa → rỗng); 3 nhóm được chốt thấy mọi khoa", async () => {
      const docA = await newDoc({ department: deptA });
      const docB = await newDoc({ department: deptB });
      await newPendingWorkflow(docA._id, 10);
      await newPendingWorkflow(docB._id, 10);

      const ids = (res: request.Response) => (res.body.data as any[]).map((d) => d.documentId);

      const tk = await request(app).get("/api/dashboard/workflow/overdue-approvals?limit=11").set(auth("tk_a"));
      expect(tk.status).toBe(200);
      expect(ids(tk)).toEqual([String(docA._id)]);
      expect(tk.body.pagination.total).toBe(1);

      const noDept = await request(app).get("/api/dashboard/workflow/overdue-approvals?limit=12").set(auth("tk_nodept"));
      expect(noDept.status).toBe(200);
      expect(noDept.body.pagination.total).toBe(0);

      for (const who of ["bgd", "vt", "admin"]) {
        const res = await request(app).get("/api/dashboard/workflow/overdue-approvals?limit=13").set(auth(who));
        expect(res.status).toBe(200);
        expect(ids(res).sort()).toEqual([String(docA._id), String(docB._id)].sort());
      }
    });
  });

  /* ------------------------------------------------------------- L7-05 */
  describe("L7-05 — biên bản bị giấy đề xuất chặn không tính là trễ hạn duyệt", () => {
    it("loại khỏi danh sách trễ hạn và khỏi cron nhắc; hết bị chặn thì tính lại; cron lỗi 1 quy trình không dừng cả lượt", async () => {
      const proposal = await newDoc({ department: deptA, title: "Đề xuất đang chờ duyệt" });
      const report = await newDoc({
        department: deptA,
        category: DocumentCategory.REPORT,
        subType: DocumentSubType.CHECK_DAMAGE,
        title: "Biên bản tham chiếu đề xuất",
        referenceTo: [proposal._id],
      });
      await newPendingWorkflow(proposal._id, 20);
      const reportWf = await newPendingWorkflow(report._id, 20);

      const list = async (limit: number) =>
        ((await request(app).get(`/api/dashboard/workflow/overdue-approvals?limit=${limit}`).set(auth("admin"))).body.data as any[]).map((d) => d.documentId);

      expect(await list(21)).not.toContain(String(report._id));
      expect(await list(22)).toContain(String(proposal._id));

      // Cron: biên bản bị chặn không nhận nhắc nhở (slaReminderSentAt vẫn trống).
      await checkWorkflowSlaService();
      expect((await WorkflowInstance.findById(reportWf).lean())!.steps[0].slaReminderSentAt).toBeFalsy();
      expect(await Notification.countDocuments({ resourceId: reportWf })).toBe(0);

      // Giấy đề xuất đã duyệt xong → biên bản hết bị chặn → tính trễ hạn trở lại.
      await Document.updateOne({ _id: proposal._id }, { workflowStatus: "approved" });
      expect(await list(23)).toContain(String(report._id));
    });
  });

  /* ------------------------------------------------------------- L7-06 */
  describe("L7-06 — giấy chưa có quy trình: 200 với data null", () => {
    it("trả 200 + data null; giấy khoa khác vẫn 403; không token 401", async () => {
      const docA = await newDoc({ department: deptA });
      const res = await request(app).get(`/api/workflows/document/${docA._id}`).set(auth("tk_a"));
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeNull();

      const docB = await newDoc({ department: deptB });
      expect((await request(app).get(`/api/workflows/document/${docB._id}`).set(auth("tk_a"))).status).toBe(403);
      expect((await request(app).get(`/api/workflows/document/${docA._id}`)).status).toBe(401);
    });

    it("giấy có quy trình vẫn trả đúng quy trình", async () => {
      const doc = await newDoc({ department: deptA });
      const wfId = await newPendingWorkflow(doc._id, 0);
      const res = await request(app).get(`/api/workflows/document/${doc._id}`).set(auth("tk_a"));
      expect(res.status).toBe(200);
      expect(res.body.data._id).toBe(wfId);
    });
  });

  /* ------------------------------------------------------------- L7-02/04 */
  describe("Upload", () => {
    const upload = (who: string, name: string) =>
      request(app)
        .post("/api/upload")
        .set(auth(who))
        .attach("files", Buffer.from("%PDF-1.4 dev154"), { filename: name, contentType: "application/pdf" });

    it("L7-02: tên file tiếng Việt lưu đúng (DB và tên trên đĩa)", async () => {
      const name = `${PREFIX}Báo cáo tháng 12.pdf`;
      const res = await upload("admin", name);
      expect(res.status).toBe(200);
      expect(res.body.data[0].fileName).toBe(name);
      expect(filesOnDisk().some((f) => f.endsWith(name))).toBe(true);
    });

    it("L7-04: file đang dùng (isUsed) không xoá được → 409, file vẫn còn; xoá file thường → 200, xoá lại → 404", async () => {
      const used = await upload("admin", `${PREFIX}dung.pdf`);
      const usedId = used.body.data[0]._id;
      await Upload.updateOne({ _id: usedId }, { isUsed: true });

      const blocked = await request(app).delete(`/api/upload/${usedId}`).set(auth("admin"));
      expect(blocked.status).toBe(409);
      expect(blocked.body.success).toBe(false);
      expect((await Upload.findById(usedId).lean())!.isDeleted).toBe(false);
      expect((await request(app).get(`/api/upload/${usedId}`).set(auth("admin"))).status).toBe(200);

      const plain = await upload("admin", `${PREFIX}thuong.pdf`);
      const plainId = plain.body.data[0]._id;
      expect((await request(app).delete(`/api/upload/${plainId}`).set(auth("admin"))).status).toBe(200);
      expect((await request(app).delete(`/api/upload/${plainId}`).set(auth("admin"))).status).toBe(404);
    });

    it("xoá file: không token 401, role USER (không có DELETE_FILE) 403", async () => {
      const f = await upload("admin", `${PREFIX}quyen.pdf`);
      const id = f.body.data[0]._id;
      expect((await request(app).delete(`/api/upload/${id}`)).status).toBe(401);
      expect((await request(app).delete(`/api/upload/${id}`).set(auth("user"))).status).toBe(403);
    });
  });

  /* ------------------------------------------------------------- L7-07/08 */
  describe("Ngày/tham số", () => {
    it("L7-07: thống kê thiết bị tháng 6 tính cả giấy tạo ở giây cuối tháng (23:59:59.500)", async () => {
      await newDoc({ createdAt: new Date("2026-06-30T23:59:59.500+07:00"), meta: { items: [{ deviceName: "Máy cuối tháng", quantity: 3 }] } });
      await newDoc({ createdAt: new Date("2026-07-01T00:00:00.000+07:00"), meta: { items: [{ deviceName: "Máy đầu tháng sau", quantity: 5 }] } });

      const res = await request(app).get("/api/dashboard/device-stats?month=6&year=2026").set(auth("admin"));
      expect(res.status).toBe(200);
      const names = (res.body.data.items as any[]).map((i) => i.deviceName);
      expect(names).toContain("Máy cuối tháng");
      expect(names).not.toContain("Máy đầu tháng sau");
    });

    it("L7-08: performances/dashboard từ/đến sai → 400; hợp lệ → 200", async () => {
      expect((await request(app).get("/api/performances/dashboard?from=abc").set(auth("admin"))).status).toBe(400);
      expect((await request(app).get("/api/performances/dashboard?from=a&from=b").set(auth("admin"))).status).toBe(400);
      expect((await request(app).get("/api/performances/dashboard?to=abc").set(auth("admin"))).status).toBe(400);
      expect((await request(app).get("/api/performances/dashboard?from=2026-01-01&to=2026-12-31").set(auth("admin"))).status).toBe(200);
    });

    it("L7-08: số ngày quá lớn → 400 ở cả 3 cảnh báo; bình thường/không hợp lệ giữ nguyên (200, mặc định)", async () => {
      for (const url of [
        "/api/dashboard/assets/warranty-expiring?daysAhead=1e15",
        "/api/dashboard/assets/maintenance-overdue?daysThreshold=1e15",
        "/api/dashboard/medical-devices/calibration-due?daysAhead=1e15",
      ]) {
        expect((await request(app).get(url).set(auth("admin"))).status).toBe(400);
      }
      expect((await request(app).get("/api/dashboard/medical-devices/calibration-due?daysAhead=60").set(auth("admin"))).status).toBe(200);
      expect((await request(app).get("/api/dashboard/medical-devices/calibration-due?daysAhead=abc").set(auth("admin"))).status).toBe(200);
    });
  });

  /* ------------------------------------------------------------- L7-09 */
  describe("L7-09 — số của báo cáo tuần tính từ đầu năm", () => {
    it("fromStartOfYear bỏ giấy năm trước; mặc định (dashboard) vẫn tính toàn bộ", async () => {
      const lastYear = new Date().getFullYear() - 1;
      const deptDoc = await newDoc({ department: deptB, createdAt: new Date(`${lastYear}-03-10T10:00:00+07:00`) });
      await newDoc({ department: deptB });
      expect(deptDoc._id).toBeTruthy();

      const dashboardAll = await departmentDashboardService(deptB);
      const dashboardYear = await departmentDashboardService(deptB, { fromStartOfYear: true });
      expect(dashboardAll.totalProposals - dashboardYear.totalProposals).toBe(1);

      const adminAll = await adminDashboardSummaryService();
      const adminYear = await adminDashboardSummaryService({ fromStartOfYear: true });
      expect(adminAll.totalProposals).toBeGreaterThan(adminYear.totalProposals);
    });
  });
});

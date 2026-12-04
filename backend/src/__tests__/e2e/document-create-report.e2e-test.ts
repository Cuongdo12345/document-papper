/**
 * DEV-127 (2026-12-03) — E2E: lập BIÊN BẢN từ giấy đề xuất trên web. Qua HTTP THẬT
 * (supertest + MongoDB in-memory). Theo CLAUDE.md §18: verify 401/403 thật với người thiếu quyền,
 * 201 với người đủ quyền, và các ràng buộc nghiệp vụ (đúng cặp loại, 1 biên bản đang hoạt động / đề xuất,
 * không lập cho đề xuất đã xoá).
 *
 * Dùng PROPOSE_INK ↔ CONFIRM_STATUS cho gọn (PROPOSE_REPAIR bắt buộc có tài sản); cặp sai
 * (CHECK_DAMAGE trỏ vào giấy thay mực) dùng để kiểm tra từ chối.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { Document, DocumentCategory } from "../../models/documents/document.model";

const PASSWORD = "Password123";

describe("E2E — Lập biên bản từ giấy đề xuất (DEV-127)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  const tokens: Record<string, string> = {};

  const post = (who: string | null, body: Record<string, unknown>) => {
    const req = request(app).post("/api/documents/proposal");
    if (who) req.set("Authorization", `Bearer ${tokens[who]}`);
    return req.send(body);
  };

  const createProposal = async (who: string, department: string, subType = "PROPOSE_INK") => {
    const res = await post(who, {
      category: "PROPOSAL",
      subType,
      title: "Đề xuất thay mực",
      department,
      meta: { items: [{ deviceName: "Máy in HP 1020", quantity: 1, unitPrice: 0, totalPrice: 0 }], totalAmount: 0 },
    });
    expect(res.status).toBe(201);
    return res.body.data._id as string;
  };

  const reportBody = (department: string, referenceTo: string, over: Record<string, unknown> = {}) => ({
    category: "REPORT",
    subType: "CONFIRM_STATUS",
    title: "Biên bản xác nhận tình trạng thiết bị",
    department,
    referenceTo,
    meta: {
      location: "Phòng KHTH-VTTBYT",
      participants: [{ salutation: "Ông", fullName: "Nguyễn Văn A", position: "nhân viên CNTT" }],
      inspectedDevices: ["Máy in HP 1020"],
      inspectionResult: "Hết mực",
      items: [],
      totalAmount: 0,
    },
    ...over,
  });

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;

    const roleIds = await seedRbac();
    ({ deptA, deptB } = await seedDepartments());

    const extraPerm = await Permission.findOne({ name: "DOCUMENT_CREATE_ALL_DEPARTMENTS" });
    const userRole = await Role.findById(roleIds.USER);
    const crossRole = await Role.create({
      name: "USER_CROSS_DEPT",
      permissions: [...userRole!.permissions, extraPerm!._id],
    });

    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    await seedUser({ username: "user_b", password: PASSWORD, fullName: "User khoa B", roleId: roleIds.USER, departmentId: deptB });
    await seedUser({ username: "cross_a", password: PASSWORD, fullName: "Có quyền tạo mọi khoa", roleId: crossRole._id.toString(), departmentId: deptA });
    await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });

    for (const u of ["user_a", "user_b", "cross_a", "admin_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("không token -> 401", async () => {
    const res = await post(null, reportBody(deptB, "64b000000000000000000001"));
    expect(res.status).toBe(401);
  });

  it("người cùng khoa lập biên bản -> 201, lưu đúng khoa/tham chiếu/meta, mã BB và KHÔNG có workflow", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const res = await post("user_b", reportBody(deptB, proposalId));

    expect(res.status).toBe(201);
    expect(res.body.data.category).toBe("REPORT");
    expect(res.body.data.subType).toBe("CONFIRM_STATUS");
    expect(res.body.data.department.toString()).toBe(deptB);
    expect(res.body.data.referenceTo.map(String)).toEqual([proposalId]);
    expect(res.body.data.meta.participants[0].fullName).toBe("Nguyễn Văn A");

    const saved = await Document.findById(res.body.data._id).lean();
    expect(saved?.workflowStatus).toBe("pending"); // bản nháp, chưa gửi duyệt (user chốt)
  });

  it("danh sách biên bản của đề xuất trả đúng biên bản vừa lập", async () => {
    const proposalId = await createProposal("user_b", deptB);
    await post("user_b", reportBody(deptB, proposalId));

    const res = await request(app)
      .get(`/api/documents/${proposalId}/reports`)
      .set("Authorization", `Bearer ${tokens.user_b}`);
    expect(res.status).toBe(200);
    expect(res.body.data.totalReports).toBe(1);
  });

  it("🔒 lập biên bản thứ 2 cùng loại cho cùng đề xuất -> 409, không tạo thêm", async () => {
    const proposalId = await createProposal("user_b", deptB);
    expect((await post("user_b", reportBody(deptB, proposalId))).status).toBe(201);

    const before = await Document.countDocuments({ category: DocumentCategory.REPORT, referenceTo: proposalId });
    const res = await post("user_b", reportBody(deptB, proposalId));
    expect(res.status).toBe(409);
    expect(res.body.message).toContain("đã có biên bản");
    expect(await Document.countDocuments({ category: DocumentCategory.REPORT, referenceTo: proposalId })).toBe(before);
  });

  it("sau khi biên bản cũ bị ẩn (xoá mềm) thì lập lại được", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const first = await post("user_b", reportBody(deptB, proposalId));
    expect(first.status).toBe(201);
    await Document.updateOne({ _id: first.body.data._id }, { isActive: false });

    expect((await post("user_b", reportBody(deptB, proposalId))).status).toBe(201);
  });

  it("🔒 USER khoa A lập biên bản cho giấy của khoa B (thiếu DOCUMENT_CREATE_ALL_DEPARTMENTS) -> 403, không tạo gì", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const before = await Document.countDocuments({ category: DocumentCategory.REPORT });

    const res = await post("user_a", reportBody(deptB, proposalId));
    expect(res.status).toBe(403);
    expect(await Document.countDocuments({ category: DocumentCategory.REPORT })).toBe(before);
  });

  it("🔒 body giả isAdmin/canCreateAllDepartments/callerDepartment -> không có tác dụng (403)", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const res = await post(
      "user_a",
      reportBody(deptB, proposalId, { isAdmin: true, canCreateAllDepartments: true, callerDepartment: deptB }),
    );
    expect(res.status).toBe(403);
  });

  it("có DOCUMENT_CREATE_ALL_DEPARTMENTS -> lập biên bản cho giấy khoa khác được (201)", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const res = await post("cross_a", reportBody(deptB, proposalId));
    expect(res.status).toBe(201);
    expect(res.body.data.department.toString()).toBe(deptB);
  });

  it("biên bản phải cùng khoa với đề xuất: ADMIN gửi department khác khoa đề xuất -> 400", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const res = await post("admin_a", reportBody(deptA, proposalId));
    expect(res.status).toBe(400);
  });

  it("sai cặp loại (CHECK_DAMAGE trỏ vào giấy thay mực) -> 400", async () => {
    const proposalId = await createProposal("user_b", deptB, "PROPOSE_INK");
    const res = await post("user_b", reportBody(deptB, proposalId, { subType: "CHECK_DAMAGE", title: "Biên bản kiểm tra hư hỏng" }));
    expect(res.status).toBe(400);
  });

  it("thiếu referenceTo -> 400", async () => {
    const res = await post("user_b", { ...reportBody(deptB, "x"), referenceTo: undefined });
    expect(res.status).toBe(400);
  });

  it("🔒 giấy đề xuất đã bị xoá -> 400, không lập biên bản", async () => {
    const proposalId = await createProposal("user_b", deptB);
    await Document.updateOne({ _id: proposalId }, { isActive: false });

    const before = await Document.countDocuments({ category: DocumentCategory.REPORT, referenceTo: proposalId });
    const res = await post("user_b", reportBody(deptB, proposalId));
    expect(res.status).toBe(400);
    expect(await Document.countDocuments({ category: DocumentCategory.REPORT, referenceTo: proposalId })).toBe(before);
  });

  it("bản giấy của biên bản vừa lập dùng đúng nội dung đã nhập (GET /:id/paper)", async () => {
    const proposalId = await createProposal("user_b", deptB);
    const created = await post("user_b", reportBody(deptB, proposalId));
    expect(created.status).toBe(201);

    const res = await request(app)
      .get(`/api/documents/${created.body.data._id}/paper`)
      .set("Authorization", `Bearer ${tokens.admin_a}`);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body.data.paper);
    expect(text).toContain("Nguyễn Văn A");
    expect(text).toContain("Máy in HP 1020");
    expect(text).toContain("Hết mực");
  });
});

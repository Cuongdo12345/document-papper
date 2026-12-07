/**
 * DEV-130 (đợt 2, 2026-12-04) — E2E: "tên gọi khác trên bảng kê" của khoa/phòng (`Department.aliases`)
 * qua API khoa có sẵn (`POST /api/departments`, `PUT /api/departments/:id`, `PATCH /:id/restore`).
 * Quy tắc (DEV-130 mục 3.1): chuẩn hoá (hoa/thường, khoảng trắng thừa), một tên chỉ thuộc một khoa
 * đang hoạt động, không chứa dấu phẩy. Không có route/quyền mới — vẫn kiểm 401/403 để chắc trường mới
 * không mở đường ghi cho người thiếu `DEPARTMENT_UPDATE`.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import Department from "../../models/departments/department.model";

const PASSWORD = "Password123";

describe("E2E — Tên gọi khác của khoa trên bảng kê công nợ (DEV-130 đợt 2)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const aliasesOf = async (id: string) => (await Department.findById(id).lean())?.aliases;

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    ({ deptA, deptB } = await seedDepartments());
    await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    for (const u of ["admin_a", "user_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("tạo khoa kèm tên gọi khác → chuẩn hoá khoảng trắng, bỏ trùng không phân biệt hoa/thường", async () => {
    const res = await request(app)
      .post("/api/departments")
      .set(as("admin_a"))
      .send({ code: "PTCKT", name: "Phòng Tài chính Kế toán", aliases: ["  Thu   Phí ", "thu phí", "BHYT"] });
    expect(res.status).toBe(201);
    expect(await aliasesOf(res.body.data._id)).toEqual(["Thu Phí", "BHYT"]);
  });

  it("GET /:id trả kèm aliases", async () => {
    await request(app).put(`/api/departments/${deptA}`).set(as("admin_a")).send({ aliases: ["BNCT", "Lão Học"] });
    const res = await request(app).get(`/api/departments/${deptA}`).set(as("admin_a"));
    expect(res.status).toBe(200);
    expect(res.body.data.aliases).toEqual(["BNCT", "Lão Học"]);
  });

  it("tên đã thuộc khoa đang hoạt động khác (khác hoa/thường) → 400 nêu tên khoa đang giữ, không ghi gì", async () => {
    const before = await aliasesOf(deptB);
    const res = await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ aliases: ["Kho lẻ", "THU  PHÍ"] });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("PTCKT");
    expect(await aliasesOf(deptB)).toEqual(before);
  });

  it("tạo khoa mới với tên đã có chủ → 400, không tạo khoa", async () => {
    const res = await request(app).post("/api/departments").set(as("admin_a")).send({ code: "KHOA-X", name: "Khoa X", aliases: ["bnct"] });
    expect(res.status).toBe(400);
    expect(await Department.countDocuments({ code: "KHOA-X" })).toBe(0);
  });

  it("chính khoa đó lưu lại tên của mình (đổi hoa/thường) → 200, không tự đụng với chính mình", async () => {
    const res = await request(app).put(`/api/departments/${deptA}`).set(as("admin_a")).send({ aliases: ["bnct", "Lão Học", "Nội TMLH"] });
    expect(res.status).toBe(200);
    expect(await aliasesOf(deptA)).toEqual(["bnct", "Lão Học", "Nội TMLH"]);
  });

  it("tên chứa dấu phẩy / rỗng → 400 (DTO)", async () => {
    let res = await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ aliases: ["Dược, Thu Phí"] });
    expect(res.status).toBe(400);
    res = await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ aliases: ["   "] });
    expect(res.status).toBe(400);
  });

  it("sửa khoa mà KHÔNG gửi aliases → giữ nguyên; gửi [] → xoá hết", async () => {
    await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ aliases: ["Kho lẻ"] });
    let res = await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ name: "Khoa B (đổi tên)" });
    expect(res.status).toBe(200);
    expect(await aliasesOf(deptB)).toEqual(["Kho lẻ"]);

    res = await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ aliases: [] });
    expect(res.status).toBe(200);
    expect(await aliasesOf(deptB)).toEqual([]);
  });

  it("khôi phục khoa đã xoá mà tên gọi khác của nó nay thuộc khoa khác → 400, khoa vẫn ở trạng thái đã xoá", async () => {
    const created = await request(app).post("/api/departments").set(as("admin_a")).send({ code: "KHOA-C", name: "Khoa C", aliases: ["Kho chính"] });
    expect(created.status).toBe(201);
    const deptC = created.body.data._id as string;

    expect((await request(app).delete(`/api/departments/${deptC}`).set(as("admin_a"))).status).toBe(200);
    // Khoa đã xoá không giữ chỗ → khoa B nhận được "Kho chính".
    expect((await request(app).put(`/api/departments/${deptB}`).set(as("admin_a")).send({ aliases: ["KHO CHÍNH"] })).status).toBe(200);

    const res = await request(app).patch(`/api/departments/${deptC}/restore`).set(as("admin_a"));
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("KHOA-B");
    expect((await Department.findById(deptC).lean())?.isActive).toBe(false);
  });

  it("không token → 401; USER thiếu DEPARTMENT_UPDATE → 403, không ghi gì", async () => {
    const before = await aliasesOf(deptA);
    expect((await request(app).put(`/api/departments/${deptA}`).send({ aliases: ["hack"] })).status).toBe(401);
    expect((await request(app).put(`/api/departments/${deptA}`).set(as("user_a")).send({ aliases: ["hack"] })).status).toBe(403);
    expect(await aliasesOf(deptA)).toEqual(before);
  });
});

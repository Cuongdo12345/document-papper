/**
 * DEV-124 (2026-11-29) — E2E: `GET /api/system-design/data-flows` qua HTTP
 * thật. Route mới, gate `SYSTEM_DESIGN_VIEW` (dùng lại quyền của trang
 * System Design, không tạo quyền mới): không token → 401, USER thiếu quyền →
 * 403, ADMIN → 200 kèm nội dung markdown thật của `docs/DATA_FLOW_DIAGRAMS.md`.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";

const PASSWORD = "Password123";

describe("E2E — System Design: tài liệu luồng dữ liệu (DEV-124)", () => {
  let app: import("express").Express;
  let adminToken: string;
  let userToken: string;

  const getDataFlows = (token?: string) => {
    const req = request(app).get("/api/system-design/data-flows");
    return token ? req.set("Authorization", `Bearer ${token}`) : req;
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    const { deptA } = await seedDepartments();
    await seedUser({ username: "df_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    await seedUser({ username: "df_user", password: PASSWORD, fullName: "User", roleId: roleIds.USER, departmentId: deptA });
    adminToken = (await request(app).post("/api/auths/login").send({ username: "df_admin", password: PASSWORD })).body.data.accessToken;
    userToken = (await request(app).post("/api/auths/login").send({ username: "df_user", password: PASSWORD })).body.data.accessToken;
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("không token -> 401", async () => {
    expect((await getDataFlows()).status).toBe(401);
  });

  it("USER thiếu SYSTEM_DESIGN_VIEW -> 403, không lộ nội dung", async () => {
    const res = await getDataFlows(userToken);
    expect(res.status).toBe(403);
    expect(res.body.data).toBeUndefined();
  });

  it("ADMIN -> 200, trả nguyên văn tài liệu (markdown + Mermaid)", async () => {
    const res = await getDataFlows(adminToken);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.path).toBe("docs/DATA_FLOW_DIAGRAMS.md");
    expect(res.body.data.title).toBe("SƠ ĐỒ LUỒNG DỮ LIỆU HỆ THỐNG");
    expect(res.body.data.content).toContain("```mermaid");
    expect(res.body.data.content).toContain("## 4. Luồng chạy nền (cron)");
  });

  it("route /api/system-design cũ vẫn hoạt động (không bị route mới che)", async () => {
    const res = await getDataFlows(adminToken);
    expect(res.status).toBe(200);
    const design = await request(app).get("/api/system-design").set("Authorization", `Bearer ${adminToken}`);
    expect(design.status).toBe(200);
    expect(Array.isArray(design.body.data.modules)).toBe(true);
  });
});

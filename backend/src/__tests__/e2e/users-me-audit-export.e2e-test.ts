/**
 * DEV-158 (L8-12) — E2E:
 *  1. `PATCH /api/users/me` chỉ nhận fullName/username/subscribedToWeeklyReport: role/isActive/department gửi kèm KHÔNG
 *     có tác dụng (không tự nâng quyền), chỉ có khoá lạ → 400.
 *  2. `GET /api/user-audits/export` không còn 400 vì `limit`/`page` (export tải toàn bộ dòng khớp, không phân trang).
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedDepartments, seedRbac, seedUser } from "./seedTestData";

const PASSWORD = "Password123";

describe("E2E — PATCH /users/me và GET /user-audits/export (DEV-158, L8-12)", () => {
  let app: import("express").Express;
  let adminToken: string;
  let userToken: string;
  let roleIds: Record<string, string>;

  const asBinary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("end", () => cb(null, Buffer.concat(chunks)));
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    roleIds = (await seedRbac()) as unknown as Record<string, string>;
    const deptId = (await seedDepartments()).deptA;
    await seedUser({ username: "me_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptId });
    await seedUser({ username: "me_user", password: PASSWORD, fullName: "Nguoi Dung", roleId: roleIds.USER, departmentId: deptId });
    adminToken = (await request(app).post("/api/auths/login").send({ username: "me_admin", password: PASSWORD })).body.data.accessToken;
    userToken = (await request(app).post("/api/auths/login").send({ username: "me_user", password: PASSWORD })).body.data.accessToken;
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  describe("PATCH /users/me", () => {
    const patchMe = (token: string, body: object) => request(app).patch("/api/users/me").set("Authorization", `Bearer ${token}`).send(body);
    const getMe = (token: string) => request(app).get("/api/users/me").set("Authorization", `Bearer ${token}`);

    it("sửa được fullName và subscribedToWeeklyReport", async () => {
      const res = await patchMe(userToken, { fullName: "Ten Moi", subscribedToWeeklyReport: true });
      expect(res.status).toBe(200);
      expect(res.body.data.fullName).toBe("Ten Moi");
      expect(res.body.data.subscribedToWeeklyReport).toBe(true);
    });

    it("role/isActive/department gửi kèm KHÔNG có tác dụng (không tự nâng quyền)", async () => {
      const before = (await getMe(userToken)).body.data;
      const res = await patchMe(userToken, { fullName: "Van Ten Moi", role: roleIds.ADMIN, isActive: false, email: "hack@example.com" });
      expect(res.status).toBe(200);
      const after = (await getMe(userToken)).body.data;
      expect(after.fullName).toBe("Van Ten Moi");
      expect(String(after.role?._id ?? after.role)).toBe(String(before.role?._id ?? before.role));
      expect(after.isActive).toBe(true);
      expect(after.email).toBe(before.email);
      // quyền thật không đổi: vẫn bị chặn ở route của ADMIN
      const denied = await request(app).get("/api/user-audits").set("Authorization", `Bearer ${userToken}`);
      expect(denied.status).toBe(403);
    });

    it("chỉ gửi khoá không được phép → 400", async () => {
      const res = await patchMe(userToken, { role: roleIds.ADMIN });
      expect(res.status).toBe(400);
    });

    it("không token → 401", async () => {
      const res = await request(app).patch("/api/users/me").send({ fullName: "X" });
      expect(res.status).toBe(401);
    });
  });

  describe("GET /user-audits/export", () => {
    it("không bị 400 khi gửi limit lớn / page (trước đây limit>100 → 400)", async () => {
      const res = await request(app)
        .get("/api/user-audits/export?format=csv&limit=500&page=7")
        .set("Authorization", `Bearer ${adminToken}`)
        .buffer(true)
        .parse(asBinary as never);
      expect(res.status).toBe(200);
      expect(String(res.headers["content-type"])).toContain("text/csv");
    });

    it("mặc định vẫn xuất xlsx", async () => {
      const res = await request(app).get("/api/user-audits/export").set("Authorization", `Bearer ${adminToken}`).buffer(true).parse(asBinary as never);
      expect(res.status).toBe(200);
      expect(String(res.headers["content-type"])).toContain("spreadsheetml");
    });

    it("không token → 401; user thiếu AUDIT_VIEW → 403", async () => {
      expect((await request(app).get("/api/user-audits/export")).status).toBe(401);
      expect((await request(app).get("/api/user-audits/export?limit=500").set("Authorization", `Bearer ${userToken}`)).status).toBe(403);
    });
  });
});

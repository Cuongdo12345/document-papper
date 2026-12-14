/**
 * DEV-148 (sửa phát hiện Đợt 1 của DEV-147: L1-01→L1-06, L1-08, L1-09) —
 * E2E qua HTTP THẬT (supertest + MongoDB in-memory), mailer được mock.
 *
 * Ghim các quy tắc đã chốt với user (2026-12-13):
 *  - Tài khoản ADMIN chỉ chính nó sửa được; không ai đổi/hạ role ADMIN, không
 *    tự đổi role mình, không tự vô hiệu hoá mình (luôn còn ≥ 1 ADMIN).
 *  - Form Sửa user (PUT /users/:id) vẫn đổi được role, nhưng cần USER_ASSIGN_ROLE.
 *  - Quên mật khẩu: tối đa 3 yêu cầu/15 phút/user (vượt = vẫn 200, không gửi mail).
 *  - Token reset chỉ dùng được 1 lần kể cả khi 2 request chạy song song.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { User } from "../../models/users/user.model";
import { Permission } from "../../models/rbac/permission.model";
import Department from "../../models/departments/department.model";
import PasswordResetToken from "../../models/auth/passwordResetToken.model";
import RefreshToken from "../../models/auth/refreshToken.model";
import { clearAllPermissionCache } from "../../services/rbac/permission.cache";

const sentMails: Array<{ to: string; html: string }> = [];
jest.mock("../../shared/utils/mailer", () => ({
  sendMail: jest.fn(async (opts: { to: string; html: string }) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    sentMails.push({ to: opts.to, html: opts.html });
  }),
}));

const PASSWORD = "Password123";

describe("E2E — Rào ADMIN, đổi role, quên mật khẩu (DEV-148)", () => {
  let app: import("express").Express;
  let roleIds: Record<string, string>;
  let deptA: string;

  const login = async (username: string) =>
    (await request(app).post("/api/auths/login").send({ username, password: PASSWORD })).body.data.accessToken as string;

  const grant = async (userId: string, names: string[]) => {
    const perms = await Permission.find({ name: { $in: names } });
    await User.updateOne({ _id: userId }, { $set: { extraPermissions: perms.map((p) => p._id) } });
    clearAllPermissionCache();
  };

  let adminId: string;
  let adminToken: string;
  let staffId: string; // người "quản lý user" có USER_UPDATE (không phải ADMIN)
  let staffToken: string;
  let victimId: string; // user thường bị tác động

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    roleIds = await seedRbac();
    ({ deptA } = await seedDepartments());

    const admin = await seedUser({ username: "admin_dev148", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN });
    await User.updateOne({ _id: admin._id }, { email: "admin148@example.com" });
    adminId = admin._id.toString();

    const staff = await seedUser({ username: "staff_dev148", password: PASSWORD, fullName: "Staff", roleId: roleIds.IT, departmentId: deptA });
    staffId = staff._id.toString();
    const victim = await seedUser({ username: "victim_dev148", password: PASSWORD, fullName: "Victim", roleId: roleIds.IT, departmentId: deptA });
    victimId = victim._id.toString();

    await grant(staffId, ["USER_UPDATE", "USER_DELETE"]);
    adminToken = await login("admin_dev148");
    staffToken = await login("staff_dev148");
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  describe("PUT /users/:id (USER_UPDATE)", () => {
    it("L1-01: người chỉ có USER_UPDATE KHÔNG sửa được tài khoản ADMIN (400), email ADMIN giữ nguyên", async () => {
      const res = await request(app)
        .put(`/api/users/${adminId}`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ email: "attacker@example.com" });
      expect(res.status).toBe(400);
      expect((await User.findById(adminId))!.email).toBe("admin148@example.com");
    });

    it("không có token → 401; user không có USER_UPDATE → 403", async () => {
      expect((await request(app).put(`/api/users/${victimId}`).send({ fullName: "X" })).status).toBe(401);
      const victimToken = await login("victim_dev148");
      const res = await request(app).put(`/api/users/${victimId}`).set("Authorization", `Bearer ${victimToken}`).send({ fullName: "X" });
      expect(res.status).toBe(403);
    });

    it("L1-02: đổi role KHÔNG có USER_ASSIGN_ROLE → 403, role giữ nguyên", async () => {
      const res = await request(app)
        .put(`/api/users/${victimId}`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ role: roleIds.BAN_GIAM_DOC });
      expect(res.status).toBe(403);
      expect(String((await User.findById(victimId))!.role)).toBe(roleIds.IT);
    });

    it("L1-02: có USER_ASSIGN_ROLE thì đổi role qua form Sửa được (200)", async () => {
      await grant(staffId, ["USER_UPDATE", "USER_DELETE", "USER_ASSIGN_ROLE"]);
      const res = await request(app)
        .put(`/api/users/${victimId}`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ role: roleIds.DIEU_DUONG_TRUONG, fullName: "Victim đổi tên" });
      expect(res.status).toBe(200);
      expect(String((await User.findById(victimId))!.role)).toBe(roleIds.DIEU_DUONG_TRUONG);
    });

    it("L1-03: không tự đổi role của chính mình qua PUT (400)", async () => {
      const res = await request(app)
        .put(`/api/users/${staffId}`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ role: roleIds.BAN_GIAM_DOC });
      expect(res.status).toBe(400);
      expect(String((await User.findById(staffId))!.role)).toBe(roleIds.IT);
    });

    it("L1-03: ADMIN không tự hạ role mình qua PUT (400) nhưng gửi lại đúng role hiện tại + đổi tên vẫn 200", async () => {
      const demote = await request(app)
        .put(`/api/users/${adminId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: roleIds.IT });
      expect(demote.status).toBe(400);

      const sameRole = await request(app)
        .put(`/api/users/${adminId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: roleIds.ADMIN, fullName: "Admin đổi tên" });
      expect(sameRole.status).toBe(200);
      expect(String((await User.findById(adminId))!.role)).toBe(roleIds.ADMIN);
    });
  });

  describe("PATCH /users/:id/role và DELETE /users/:id", () => {
    it("L1-03: người có USER_ASSIGN_ROLE không hạ được role của ADMIN (400)", async () => {
      const res = await request(app)
        .patch(`/api/users/${adminId}/role`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ roleId: roleIds.IT });
      expect(res.status).toBe(400);
      expect(String((await User.findById(adminId))!.role)).toBe(roleIds.ADMIN);
    });

    it("L1-03: không tự vô hiệu hoá chính mình (400), vẫn vô hiệu hoá được người khác (200)", async () => {
      const self = await request(app).delete(`/api/users/${staffId}`).set("Authorization", `Bearer ${staffToken}`);
      expect(self.status).toBe(400);
      expect((await User.findById(staffId))!.isActive).toBe(true);

      const other = await request(app).delete(`/api/users/${victimId}`).set("Authorization", `Bearer ${staffToken}`);
      expect(other.status).toBe(200);
      expect((await User.findById(victimId))!.isActive).toBe(false);
    });
  });

  describe("Ô lọc 'Tất cả' (L1-08)", () => {
    it("GET /users: mặc định chỉ user đang hoạt động; isActive=all gồm cả user đã khoá", async () => {
      const def = await request(app).get("/api/users?limit=100").set("Authorization", `Bearer ${adminToken}`);
      const all = await request(app).get("/api/users?limit=100&isActive=all").set("Authorization", `Bearer ${adminToken}`);
      expect(def.status).toBe(200);
      expect(all.status).toBe(200);
      const defNames = def.body.data.map((u: any) => u.username);
      const allNames = all.body.data.map((u: any) => u.username);
      expect(defNames).not.toContain("victim_dev148");
      expect(allNames).toContain("victim_dev148");
    });

    it("GET /departments: isActive=all gồm cả khoa đã ẩn", async () => {
      await Department.create({ code: "KHOA-AN", name: "Khoa đã ẩn", isActive: false });
      const def = await request(app).get("/api/departments?limit=100").set("Authorization", `Bearer ${adminToken}`);
      const all = await request(app).get("/api/departments?limit=100&isActive=all").set("Authorization", `Bearer ${adminToken}`);
      const codes = (res: any) => (res.body.data?.departments ?? res.body.data ?? []).map((d: any) => d.code);
      expect(codes(def)).not.toContain("KHOA-AN");
      expect(codes(all)).toContain("KHOA-AN");
    });
  });

  describe("Quên / đặt lại mật khẩu (L1-04, L1-05, L1-06)", () => {
    let userId: string;

    beforeAll(async () => {
      const u = await seedUser({ username: "forgot_dev148", password: PASSWORD, fullName: "Forgot", roleId: roleIds.IT, departmentId: deptA });
      await User.updateOne({ _id: u._id }, { email: "forgot148@example.com" });
      userId = u._id.toString();
    });

    it("L1-04: 5 lần liên tiếp đều 200 nhưng chỉ gửi 3 email, chỉ còn 1 token hiệu lực", async () => {
      sentMails.length = 0;
      for (let i = 0; i < 5; i++) {
        const res = await request(app).post("/api/auths/forgot-password").send({ username: "forgot_dev148" });
        expect(res.status).toBe(200);
      }
      // mail gửi nền (L1-05) — chờ gửi xong
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(sentMails).toHaveLength(3);
      expect(await PasswordResetToken.countDocuments({ user: userId, used: false })).toBe(1);
    });

    it("L1-05: response không chờ SMTP (mock chậm 200 ms) — thời gian user có thật ≈ user không tồn tại", async () => {
      await PasswordResetToken.deleteMany({ user: userId });
      const t0 = Date.now();
      await request(app).post("/api/auths/forgot-password").send({ username: "forgot_dev148" });
      const real = Date.now() - t0;
      expect(real).toBeLessThan(200 + 1500); // không cộng thêm độ trễ SMTP 200 ms giả lập
      const t1 = Date.now();
      await request(app).post("/api/auths/forgot-password").send({ username: "khong_ton_tai_148" });
      const fake = Date.now() - t1;
      expect(Math.abs(real - fake)).toBeLessThan(150);
    });

    it("L1-06: 2 request đặt lại mật khẩu song song cùng token → đúng 1 request thành công", async () => {
      // chờ mail nền của test trước (gửi chậm 200 ms) về hết rồi mới reset
      await new Promise((resolve) => setTimeout(resolve, 500));
      await PasswordResetToken.deleteMany({ user: userId });
      sentMails.length = 0;
      await request(app).post("/api/auths/forgot-password").send({ username: "forgot_dev148" });
      await new Promise((resolve) => setTimeout(resolve, 500));
      const token = /token=([a-f0-9]+)/.exec(sentMails[sentMails.length - 1].html)![1];

      const [r1, r2] = await Promise.all([
        request(app).post("/api/auths/reset-password").send({ token, newPassword: "NewPassword123" }),
        request(app).post("/api/auths/reset-password").send({ token, newPassword: "OtherPassword123" }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 400]);
    });
  });

  describe("refresh-token (L1-09)", () => {
    it("user đã bị xoá cứng khỏi DB → 401 (trước đây 500)", async () => {
      const ghost = await seedUser({ username: "ghost_dev148", password: PASSWORD, fullName: "Ghost", roleId: roleIds.IT, departmentId: deptA });
      const loginRes = await request(app).post("/api/auths/login").send({ username: "ghost_dev148", password: PASSWORD });
      const refreshToken = loginRes.body.data.refreshToken as string;
      expect(await RefreshToken.countDocuments({ user: ghost._id })).toBeGreaterThan(0);
      await User.deleteOne({ _id: ghost._id });

      const res = await request(app).post("/api/auths/refresh-token").send({ refreshToken });
      expect(res.status).toBe(401);
    });
  });
});

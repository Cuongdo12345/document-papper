/**
 * DEV-156 (L8-08) — E2E: `GET /api/departments` phải thực sự áp dụng `sortBy`/`order`/`code`/`name`.
 * Trước đây `QueryDepartmentDTO` không khai báo 4 tham số này nên `validateQuery` xoá hết,
 * bấm tiêu đề cột trên trang Khoa/Phòng không đổi thứ tự.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedDepartments, seedRbac, seedUser } from "./seedTestData";

const PASSWORD = "Password123";

describe("E2E — Khoa/Phòng: sắp xếp và lọc theo mã/tên (DEV-156, L8-08)", () => {
  let app: import("express").Express;
  let adminToken: string;
  let userToken: string;

  const get = (token: string, url: string) => request(app).get(url).set("Authorization", `Bearer ${token}`);

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    const deptId = (await seedDepartments()).deptA;
    await seedUser({ username: "sort_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptId });
    await seedUser({ username: "sort_user", password: PASSWORD, fullName: "User", roleId: roleIds.USER, departmentId: deptId });
    adminToken = (await request(app).post("/api/auths/login").send({ username: "sort_admin", password: PASSWORD })).body.data.accessToken;
    userToken = (await request(app).post("/api/auths/login").send({ username: "sort_user", password: PASSWORD })).body.data.accessToken;

    for (const [code, name] of [
      ["SRT-B", "Zeta khoa"],
      ["SRT-A", "Mu khoa"],
      ["SRT-C", "Alpha khoa"],
    ]) {
      const res = await request(app).post("/api/departments").set("Authorization", `Bearer ${adminToken}`).send({ code, name });
      expect(res.status).toBe(201);
    }
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  const codes = (res: request.Response) => (res.body.data as Array<{ code: string }>).map((d) => d.code).filter((c) => c.startsWith("SRT-"));

  it("mặc định sắp theo mã tăng dần", async () => {
    const res = await get(adminToken, "/api/departments?limit=100");
    expect(res.status).toBe(200);
    expect(codes(res)).toEqual(["SRT-A", "SRT-B", "SRT-C"]);
  });

  it("sortBy=name&order=asc sắp theo tên (khác thứ tự theo mã)", async () => {
    const res = await get(adminToken, "/api/departments?limit=100&keyword=SRT-&sortBy=name&order=asc");
    expect(res.status).toBe(200);
    expect(codes(res)).toEqual(["SRT-C", "SRT-A", "SRT-B"]); // Alpha, Mu, Zeta
  });

  it("sortBy=name&order=desc đảo chiều", async () => {
    const res = await get(adminToken, "/api/departments?limit=100&keyword=SRT-&sortBy=name&order=desc");
    expect(codes(res)).toEqual(["SRT-B", "SRT-A", "SRT-C"]);
  });

  it("sortBy=code&order=desc", async () => {
    const res = await get(adminToken, "/api/departments?limit=100&keyword=SRT-&sortBy=code&order=desc");
    expect(codes(res)).toEqual(["SRT-C", "SRT-B", "SRT-A"]);
  });

  it("lọc theo name và code (khớp một phần, không phân biệt hoa thường)", async () => {
    const byName = await get(adminToken, "/api/departments?limit=100&name=alpha");
    expect(codes(byName)).toEqual(["SRT-C"]);
    const byCode = await get(adminToken, "/api/departments?limit=100&code=srt-b");
    expect(codes(byCode)).toEqual(["SRT-B"]);
  });

  it("sortBy ngoài danh sách cột -> 400 (không đi thẳng vào .sort() của Mongo)", async () => {
    const res = await get(adminToken, "/api/departments?sortBy=password");
    expect(res.status).toBe(400);
    const bad = await get(adminToken, "/api/departments?order=sideways");
    expect(bad.status).toBe(400);
  });

  it("không token -> 401; user không có DEPARTMENT_VIEW -> 403 (quyền không đổi)", async () => {
    const noAuth = await request(app).get("/api/departments?sortBy=name");
    expect(noAuth.status).toBe(401);
    const noPerm = await get(userToken, "/api/departments?sortBy=name");
    expect(noPerm.status).toBe(403);
  });
});

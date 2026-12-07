/**
 * DEV-130 (đợt 1, 2026-12-04) — E2E: bảng kê công nợ không lọt vào route tài liệu chung.
 * [DEV-133 đợt 5, 2026-12-05] Bảng kê đã ra bảng riêng (`SupplierStatement`), `STATEMENT` / `SUPPLIER_STATEMENT` bỏ
 * khỏi enum `Document`, chốt chặn ở service đã gỡ. Bộ test nay kiểm rằng module Tài liệu KHÔNG còn nhận loại đó ở
 * bất kỳ đâu: DB từ chối lưu, danh sách lọc theo `category=STATEMENT` → 400 (DTO), tạo qua route chung → 400; giấy tờ
 * nghiệp vụ vẫn bình thường. (Bảng kê nhập qua API riêng không ghi gì vào `documents`: `supplier-statement-api`.)
 * Qua HTTP THẬT (supertest + MongoDB in-memory).
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";

const PASSWORD = "Password123";

describe("E2E — module Tài liệu không còn loại bảng kê công nợ (DEV-130 → DEV-133 đợt 5)", () => {
  let app: import("express").Express;
  let deptA: string;
  let adminId: string;
  const tokens: Record<string, string> = {};
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const PROPOSAL_CODE = "PR-KHOA-A-2026-0001";

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;

    const roleIds = await seedRbac();
    ({ deptA } = await seedDepartments());

    adminId = (
      await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA })
    )._id.toString();
    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    for (const u of ["admin_a", "user_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }

    await Document.create({
      category: DocumentCategory.PROPOSAL,
      subType: DocumentSubType.PROPOSE_PROCUREMENT,
      title: "Đề xuất mua sắm mẫu",
      documentCode: PROPOSAL_CODE,
      department: deptA,
      createdBy: adminId,
      meta: { items: [{ deviceName: "Máy in", quantity: 1, unitPrice: 1000, totalPrice: 1000 }], totalAmount: 1000 },
    });
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("DB từ chối lưu tài liệu category STATEMENT / subType SUPPLIER_STATEMENT", async () => {
    await expect(
      Document.create({
        // Cố ý truyền giá trị đã bỏ khỏi enum để kiểm DB từ chối.
        category: "STATEMENT" as DocumentCategory,
        subType: "SUPPLIER_STATEMENT" as DocumentSubType,
        title: "Bảng kê công nợ",
        documentCode: "BK-KHOA-A-2026-0001",
        department: deptA,
        meta: { lines: [] },
      }),
    ).rejects.toThrow(/STATEMENT/);
    expect(await Document.countDocuments({ documentCode: "BK-KHOA-A-2026-0001" })).toBe(0);
  });

  describe("GET /api/documents", () => {
    it("mặc định trả giấy tờ nghiệp vụ", async () => {
      const res = await request(app).get("/api/documents?limit=100").set(as("admin_a"));
      expect(res.status).toBe(200);
      expect(res.body.data.map((d: any) => d.documentCode)).toContain(PROPOSAL_CODE);
    });

    it("lọc category=STATEMENT → 400 (không còn trong enum)", async () => {
      const res = await request(app).get("/api/documents?category=STATEMENT").set(as("admin_a"));
      expect(res.status).toBe(400);
    });

    it("không token → 401", async () => {
      expect((await request(app).get("/api/documents?category=STATEMENT")).status).toBe(401);
    });
  });

  describe("POST /api/documents/proposal với loại bảng kê", () => {
    const body = () => ({
      category: "STATEMENT",
      subType: "SUPPLIER_STATEMENT",
      title: "Tạo lậu bảng kê",
      department: deptA,
      meta: { lines: [] },
    });

    it("ADMIN → 400, không tạo tài liệu", async () => {
      const before = await Document.countDocuments({});
      const res = await request(app).post("/api/documents/proposal").set(as("admin_a")).send(body());
      expect(res.status).toBe(400);
      expect(await Document.countDocuments({})).toBe(before);
    });

    it("không token → 401", async () => {
      expect((await request(app).post("/api/documents/proposal").send(body())).status).toBe(401);
    });
  });
});

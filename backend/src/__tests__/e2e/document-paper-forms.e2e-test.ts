/**
 * DEV-125 (2026-12-02) — E2E: tên viết tắt khoa/phòng (`Department.shortName`)
 * và xuất PDF theo mẫu giấy thật. Qua HTTP THẬT (supertest + MongoDB in-memory).
 * Không có route mới: dùng lại `/api/departments` và `/api/documents/:id/export-pdf`
 * (quyền giữ nguyên). Câu chữ trên giấy đã có unit test ở
 * `services/documents/__tests__/documentForm.template.test.ts`; ở đây kiểm luồng
 * thật: lưu/xoá shortName, xuất PDF 2 trang (mẫu giấy + phụ lục) cho giấy đề xuất.
 */
import crypto from "crypto";
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import Department from "../../models/departments/department.model";
import { Document } from "../../models/documents/document.model";

const PASSWORD = "Password123";

/** Đọc body nhị phân (PDF) thay vì để superagent cố parse. */
const binaryParser = (res: any, callback: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

/** Số trang của PDF do pdfkit sinh (từ điển đối tượng không nén). */
const countPdfPages = (pdf: Buffer): number => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe("E2E — Mẫu giấy tờ Document (DEV-125)", () => {
  let app: import("express").Express;
  let deptA: string;
  let adminToken: string;

  beforeAll(async () => {
    // Môi trường test không có khoá ký PDF thật: sinh cặp khoá tạm (đúng định dạng base64 PEM của .env).
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    process.env.PDF_SIGN_PRIVATE_KEY = Buffer.from(privateKey).toString("base64");
    process.env.PDF_SIGN_PUBLIC_KEY = Buffer.from(publicKey).toString("base64");

    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    ({ deptA } = await seedDepartments());
    await seedUser({ username: "admin_forms", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    adminToken = (await request(app).post("/api/auths/login").send({ username: "admin_forms", password: PASSWORD })).body.data
      .accessToken;
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  const auth = (r: request.Test) => r.set("Authorization", `Bearer ${adminToken}`);

  it("tạo khoa/phòng kèm tên viết tắt → lưu được", async () => {
    const res = await auth(request(app).post("/api/departments")).send({
      code: "PTCKT",
      name: "Phòng Tài Chính Kế Toán",
      shortName: "  Phòng TCKT ",
    });
    expect(res.status).toBe(201);
    const saved = await Department.findOne({ code: "PTCKT" }).lean();
    expect(saved?.shortName).toBe("Phòng TCKT");
  });

  it("cập nhật tên viết tắt; chuỗi rỗng = bỏ tên viết tắt", async () => {
    let res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ shortName: "Khoa A" });
    expect(res.status).toBe(200);
    expect((await Department.findById(deptA).lean())?.shortName).toBe("Khoa A");

    res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ shortName: "" });
    expect(res.status).toBe(200);
    expect((await Department.findById(deptA).lean())?.shortName).toBe("");
  });

  it("tên viết tắt quá 80 ký tự → 400", async () => {
    const res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ shortName: "x".repeat(81) });
    expect(res.status).toBe(400);
  });


  it("người đại diện khoa/phòng (DEV-135): lưu Ông/Bà + họ tên, chuỗi rỗng = bỏ; không token -> 401; quá dài -> 400", async () => {
    let res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ representativeSalutation: " Bà ", representativeName: " Mai Nhã Uyên " });
    expect(res.status).toBe(200);
    const saved = await Department.findById(deptA).lean();
    expect(saved?.representativeSalutation).toBe("Bà");
    expect(saved?.representativeName).toBe("Mai Nhã Uyên");

    res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ representativeName: "" });
    expect(res.status).toBe(200);
    expect((await Department.findById(deptA).lean())?.representativeName).toBe("");

    res = await request(app).put(`/api/departments/${deptA}`).send({ representativeName: "Ai đó" });
    expect(res.status).toBe(401);

    res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ representativeName: "x".repeat(81) });
    expect(res.status).toBe(400);
    res = await auth(request(app).put(`/api/departments/${deptA}`)).send({ representativeSalutation: "x".repeat(11) });
    expect(res.status).toBe(400);
  });
  it("xuất PDF giấy đề xuất thay mực → 200, PDF 2 trang (mẫu giấy + phụ lục)", async () => {
    await auth(request(app).put(`/api/departments/${deptA}`)).send({ shortName: "Khoa A" });
    const created = await auth(request(app).post("/api/documents/proposal")).send({
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: "Đề xuất thay mực DEV-125",
      department: deptA,
      meta: { items: [{ deviceName: "Máy in", quantity: 2, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
    });
    expect(created.status).toBe(201);

    const res = await auth(request(app).get(`/api/documents/${created.body.data._id}/export-pdf`))
      .buffer(true)
      .parse(binaryParser);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    const pdf = res.body as Buffer;
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(countPdfPages(pdf)).toBe(2);
  });

  // [DEV-143] Giấy đề xuất đã có biên bản → PDF in kèm tờ biên bản: mẫu giấy + biên bản + phụ lục = 3 trang.
  it("xuất PDF giấy đề xuất đã có biên bản → 3 trang (giấy + biên bản + phụ lục); biên bản bị xoá → về lại 2 trang (DEV-150: chỉ biên bản đã duyệt mới in kèm)", async () => {
    const proposal = await auth(request(app).post("/api/documents/proposal")).send({
      category: "PROPOSAL",
      subType: "PROPOSE_REPAIR",
      title: "Giấy báo sửa chữa DEV-143",
      department: deptA,
      meta: { items: [{ deviceName: "Máy in Canon", quantity: 1, unitPrice: 0, totalPrice: 0, note: "Kẹt giấy" }], totalAmount: 0 },
    });
    expect(proposal.status).toBe(201);
    const proposalId = proposal.body.data._id;

    const exportPages = async () => {
      const res = await auth(request(app).get(`/api/documents/${proposalId}/export-pdf`)).buffer(true).parse(binaryParser);
      expect(res.status).toBe(200);
      return countPdfPages(res.body as Buffer);
    };
    expect(await exportPages()).toBe(2);

    const report = await auth(request(app).post("/api/documents/proposal")).send({
      category: "REPORT",
      subType: "CHECK_DAMAGE",
      title: "Biên bản kiểm tra DEV-143",
      department: deptA,
      referenceTo: proposalId,
      meta: { inspectionResult: "Hỏng trục cao su", items: [] },
    });
    expect(report.status).toBe(201);
    // [DEV-150, L3-06] Biên bản chưa duyệt (nháp/chờ duyệt) KHÔNG in kèm; duyệt xong mới in.
    expect(await exportPages()).toBe(2);
    await Document.updateOne({ _id: report.body.data._id }, { $set: { workflowStatus: "approved" } });
    expect(await exportPages()).toBe(3);

    // "Chỉ tờ giấy": ?withReports=false → không in kèm biên bản.
    const only = await auth(request(app).get(`/api/documents/${proposalId}/export-pdf?withReports=false`)).buffer(true).parse(binaryParser);
    expect(only.status).toBe(200);
    expect(countPdfPages(only.body as Buffer)).toBe(2);

    // Biên bản đã xoá mềm (isActive=false) thì không in kèm nữa.
    const del = await auth(request(app).delete(`/api/documents/${report.body.data._id}`));
    expect(del.status).toBe(200);
    expect(await exportPages()).toBe(2);
  });

  it("không token → 401 (quyền xuất PDF giữ nguyên)", async () => {
    const res = await request(app).get(`/api/documents/${deptA}/export-pdf`);
    expect(res.status).toBe(401);
  });
});

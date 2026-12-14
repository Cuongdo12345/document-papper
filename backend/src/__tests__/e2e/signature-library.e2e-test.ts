/**
 * DEV-145 (2026-12-11) — E2E: thư viện chữ ký khoa/phòng + gán chữ ký vào giấy đề xuất. Qua HTTP THẬT (supertest +
 * MongoDB in-memory). Theo CLAUDE.md §18: quyền mới phải verify 401/403 với người thiếu quyền, 200/201 với người có quyền.
 *
 * Luật user chốt 2026-12-11: chỉ chọn chữ ký của khoa/phòng mình; người lập giấy KHÔNG tự gán chữ ký trưởng khoa trừ khi được
 * phân quyền; chữ ký đã chọn in lên bản giấy/PDF; mọi lần gán/gỡ ghi nhật ký.
 */
import request from "supertest";
import zlib from "zlib";
import crypto from "crypto";
import { Types } from "mongoose";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import Department from "../../models/departments/department.model";
import UserAudit from "../../models/users/userAudit.model";
import { Document, DocumentCategory } from "../../models/documents/document.model";
import { Signature } from "../../models/signatures/signature.model";
import { seedSignaturePermissions } from "../../services/rbac/signaturePermissionsSeed";

const PASSWORD = "Password123";

/** PNG thật, trong suốt, kích thước tuỳ ý; `seed` làm mỗi ảnh có băm khác nhau. */
function makePng(width: number, height: number, seed = 0): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const o = row + 1 + x * 4;
      raw[o] = (seed + x) & 0xff;
      raw[o + 1] = (seed * 7 + y) & 0xff;
      raw[o + 2] = 40;
      raw[o + 3] = x === y ? 255 : 0; // vài điểm ảnh có mực, còn lại trong suốt
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("E2E — Thư viện chữ ký khoa/phòng + gán chữ ký vào giấy (DEV-145)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  let deptKhth: string;
  const tokens: Record<string, string> = {};
  const sig: Record<string, string> = {};

  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const upload = (who: string, fields: Record<string, string>, png: Buffer | null, filename = "chu-ky.png", contentType = "image/png") => {
    let req = request(app).post("/api/signatures").set(as(who));
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    if (png) req = req.attach("image", png, { filename, contentType });
    return req;
  };

  const proposalBody = (department: string, signatures?: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: "Đề xuất thay mực",
    department,
    meta: { items: [{ deviceName: "Máy in Canon", quantity: 1, note: "Hết mực" }], ...(signatures ? { signatures } : {}) },
    ...extra,
  });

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
    ({ deptA, deptB } = await seedDepartments());
    deptKhth = (await Department.create({ code: "PKHTH-VTTBYT", name: "Phòng KHTH-VTTBYT (test)" }))._id.toString();

    // Giả lập DB CŨ (chưa có quyền mới): gỡ 4 quyền khỏi catalog và mọi role rồi đưa lại bằng ĐÚNG script seed.
    const names = ["SIGNATURE_VIEW", "SIGNATURE_MANAGE", "SIGNATURE_ATTACH_HEAD", "SIGNATURE_ATTACH_ANY_DEPARTMENT"];
    const stale = await Permission.find({ name: { $in: names } });
    expect(stale).toHaveLength(4);
    await Permission.deleteMany({ name: { $in: names } });
    await Role.updateMany({}, { $pull: { permissions: { $in: stale.map((p) => p._id) } } });

    const preview = await seedSignaturePermissions({ apply: false });
    expect(preview.catalogCreated).toHaveLength(4);
    expect(await Permission.countDocuments({ name: { $in: names } })).toBe(0); // xem trước KHÔNG ghi
    const applied = await seedSignaturePermissions({ apply: true });
    expect(applied.catalogCreated).toHaveLength(4);
    expect(applied.adminAdded).toHaveLength(4);
    expect(await seedSignaturePermissions({ apply: true })).toMatchObject({ catalogCreated: [], adminAdded: [] });

    const permId = async (name: string) => (await Permission.findOne({ name }))!._id;
    const userRole = await Role.findById(roleIds.USER);
    const mkRole = (name: string, extra: string[]) =>
      Promise.all(extra.map(permId)).then((ids) => Role.create({ name, permissions: [...userRole!.permissions, ...ids] }));
    const managerRole = await mkRole("SIG_MANAGER", ["SIGNATURE_VIEW", "SIGNATURE_MANAGE"]);
    const headRole = await mkRole("SIG_HEAD", ["SIGNATURE_ATTACH_HEAD"]);
    const anyRole = await mkRole("SIG_ANY", ["SIGNATURE_ATTACH_ANY_DEPARTMENT"]);

    const users: Array<[string, string, string]> = [
      ["user_a", roleIds.USER, deptA],
      ["user_b", roleIds.USER, deptB],
      ["mgr", managerRole._id.toString(), deptA],
      ["head_a", headRole._id.toString(), deptA],
      ["any_a", anyRole._id.toString(), deptA],
      ["khth_user", roleIds.USER, deptKhth],
      ["admin_a", roleIds.ADMIN, deptA],
    ];
    for (const [username, roleId, departmentId] of users) {
      await seedUser({ username, password: PASSWORD, fullName: username, roleId, departmentId });
      tokens[username] = (await request(app).post("/api/auths/login").send({ username, password: PASSWORD })).body.data.accessToken;
    }
  }, 120_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  /* ---------- Thư viện: quyền ---------- */
  describe("Quyền vào route thư viện", () => {
    it("không đăng nhập -> 401", async () => {
      expect((await request(app).get("/api/signatures")).status).toBe(401);
      expect((await request(app).post("/api/signatures")).status).toBe(401);
      expect((await request(app).get(`/api/signatures/${new Types.ObjectId()}/image`)).status).toBe(401);
    });

    it("USER thiếu quyền -> 403 (nhập, xem danh sách, tải ảnh, sửa, xoá)", async () => {
      expect((await upload("user_a", { department: deptA, role: "HEAD", signerName: "Nguyễn Văn A" }, makePng(80, 40, 1))).status).toBe(403);
      expect((await request(app).get("/api/signatures").set(as("user_a"))).status).toBe(403);
      const fake = new Types.ObjectId().toString();
      expect((await request(app).get(`/api/signatures/${fake}/image`).set(as("user_a"))).status).toBe(403);
      expect((await request(app).patch(`/api/signatures/${fake}`).set(as("user_a")).send({ isActive: false })).status).toBe(403);
      expect((await request(app).delete(`/api/signatures/${fake}`).set(as("user_a"))).status).toBe(403);
      expect(await Signature.countDocuments()).toBe(0);
    });
  });

  /* ---------- Thư viện: nhập ảnh ---------- */
  describe("POST /api/signatures", () => {
    it("người có SIGNATURE_MANAGE nhập chữ ký -> 201, không trả ảnh, có nhật ký", async () => {
      const png = makePng(120, 50, 1);
      const res = await upload("mgr", { department: deptA, role: "HEAD", roleLabel: "Trưởng khoa", signerName: "BS. Lê Thị Kim Quý", sourceFile: "Scan_0003.pdf", sourcePage: "1" }, png);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ role: "HEAD", signerName: "BS. Lê Thị Kim Quý", width: 120, height: 50, sourcePage: 1 });
      expect(res.body.data).not.toHaveProperty("image");
      sig.headA = res.body.data._id;
      expect(await UserAudit.countDocuments({ action: "SIGNATURE_UPLOAD" })).toBe(1);

      // Ảnh không nằm trong bản ghi trả về ở mọi chỗ khác: lấy qua endpoint ảnh có xác thực.
      const img = await request(app).get(`/api/signatures/${sig.headA}/image`).set(as("mgr"));
      expect(img.status).toBe(200);
      expect(img.headers["content-type"]).toContain("image/png");
      expect(img.headers["cache-control"]).toContain("no-store");
      expect(Buffer.compare(img.body, png)).toBe(0);
    });

    it("nhập thêm: người lập khoa A, người lập khoa B, ô KHTH", async () => {
      const mk = async (fields: Record<string, string>, seed: number) => {
        const res = await upload("mgr", fields, makePng(90, 40, seed));
        expect(res.status).toBe(201);
        return res.body.data._id as string;
      };
      sig.prepA = await mk({ department: deptA, role: "PREPARER", signerName: "CN. Hồ Thị Thu Lan" }, 2);
      sig.prepB = await mk({ department: deptB, role: "PREPARER", signerName: "Võ Thị Diễm My" }, 3);
      sig.headB = await mk({ department: deptB, role: "HEAD", signerName: "BS. Nguyễn Đỗ Thành" }, 4);
      sig.khth = await mk({ department: deptKhth, role: "KHTH", signerName: "Đỗ Mạnh Cường" }, 5);
    });

    it("trùng ảnh y hệt trong cùng khoa -> 409", async () => {
      const res = await upload("mgr", { department: deptA, role: "PREPARER", signerName: "Người khác" }, makePng(90, 40, 2));
      expect(res.status).toBe(409);
    });

    it("không phải PNG thật (đổi đuôi) -> 400; sai đuôi/mimetype -> 400; thiếu file -> 400; quá lớn -> 400", async () => {
      const fake = Buffer.from("đây không phải ảnh png ".repeat(20));
      expect((await upload("mgr", { department: deptA, role: "HEAD", signerName: "Giả mạo" }, fake)).status).toBe(400);
      expect((await upload("mgr", { department: deptA, role: "HEAD", signerName: "Sai đuôi" }, makePng(80, 40, 9), "a.jpg", "image/jpeg")).status).toBe(400);
      expect((await upload("mgr", { department: deptA, role: "HEAD", signerName: "Thiếu file" }, null)).status).toBe(400);
      // 700x700 điểm ảnh ngẫu nhiên không nén được > 400 KB.
      const big = makePng(700, 700, 11);
      const noisy = Buffer.concat([big, Buffer.alloc(420 * 1024, 7)]);
      expect((await upload("mgr", { department: deptA, role: "HEAD", signerName: "Quá lớn" }, noisy)).status).toBe(400);
      // Kích thước điểm ảnh quá nhỏ / quá lớn.
      expect((await upload("mgr", { department: deptA, role: "HEAD", signerName: "Quá nhỏ" }, makePng(5, 5, 12))).status).toBe(400);
    });

    it("sai dữ liệu: thiếu tên người ký, vai trò lạ, khoa không có -> 400/404", async () => {
      expect((await upload("mgr", { department: deptA, role: "HEAD", signerName: "" }, makePng(80, 40, 13))).status).toBe(400);
      expect((await upload("mgr", { department: deptA, role: "BOSS", signerName: "Ai đó" }, makePng(80, 40, 14))).status).toBe(400);
      expect((await upload("mgr", { department: new Types.ObjectId().toString(), role: "HEAD", signerName: "Ai đó" }, makePng(80, 40, 15))).status).toBe(404);
    });
  });

  /* ---------- Danh sách chọn khi lập giấy ---------- */
  describe("GET /api/signatures/selectable", () => {
    const selectable = (who: string, department: string, slot: string) =>
      request(app).get("/api/signatures/selectable").query({ department, slot }).set(as(who));

    it("USER khoa A thấy chữ ký NGƯỜI LẬP của khoa A (kèm ảnh), không thấy của khoa B", async () => {
      const res = await selectable("user_a", deptA, "preparer");
      expect(res.status).toBe(200);
      expect(res.body.data.map((s: any) => s._id)).toEqual([sig.prepA]);
      expect(res.body.data[0].imageDataUri).toMatch(/^data:image\/png;base64,/);
    });

    it("USER khoa A xin chữ ký của khoa B -> danh sách rỗng (không phải lỗi, không lộ ảnh)", async () => {
      expect((await selectable("user_a", deptB, "preparer")).body.data).toEqual([]);
    });

    it("ô TRƯỞNG KHOA: người lập thường -> rỗng; người có SIGNATURE_ATTACH_HEAD -> thấy", async () => {
      expect((await selectable("user_a", deptA, "head")).body.data).toEqual([]);
      expect((await selectable("head_a", deptA, "head")).body.data.map((s: any) => s._id)).toEqual([sig.headA]);
    });

    it("SIGNATURE_ATTACH_ANY_DEPARTMENT thấy chữ ký người lập khoa B", async () => {
      expect((await selectable("any_a", deptB, "preparer")).body.data.map((s: any) => s._id)).toEqual([sig.prepB]);
    });

    it("ô KHTH: người của phòng KHTH thấy, người khoa khác không", async () => {
      expect((await selectable("khth_user", deptKhth, "khth")).body.data.map((s: any) => s._id)).toEqual([sig.khth]);
      expect((await selectable("user_a", deptA, "khth")).body.data).toEqual([]);
    });

    it("tham số sai -> 400; không đăng nhập -> 401", async () => {
      expect((await selectable("user_a", deptA, "boss")).status).toBe(400);
      expect((await selectable("user_a", "abc", "head")).status).toBe(400);
      expect((await request(app).get("/api/signatures/selectable").query({ department: deptA, slot: "head" })).status).toBe(401);
    });
  });

  /* ---------- Gán chữ ký khi tạo giấy ---------- */
  describe("Tạo giấy đề xuất có chọn chữ ký", () => {
    let docId: string;

    it("người lập thường gán chữ ký TRƯỞNG KHOA -> 403, không tạo giấy", async () => {
      const before = await Document.countDocuments();
      const res = await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { head: sig.headA }));
      expect(res.status).toBe(403);
      expect(await Document.countDocuments()).toBe(before);
    });

    it("gán chữ ký khoa B vào giấy khoa A -> 400 (không đúng khoa của giấy), kể cả người có quyền khoa khác", async () => {
      expect((await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: sig.prepB }))).status).toBe(400);
      expect((await request(app).post("/api/documents/proposal").set(as("any_a")).send(proposalBody(deptA, { preparer: sig.prepB }))).status).toBe(400);
      // Người khoa B lập giấy cho khoa A (không có quyền tạo khác khoa) thì bị chặn từ vòng quyền tạo.
      expect((await request(app).post("/api/documents/proposal").set(as("user_b")).send(proposalBody(deptA, { preparer: sig.prepB }))).status).toBe(403);
    });

    it("chữ ký sai vai trò (người lập đặt vào ô trưởng khoa) -> 400; ô lạ -> 400", async () => {
      expect((await request(app).post("/api/documents/proposal").set(as("head_a")).send(proposalBody(deptA, { head: sig.prepA }))).status).toBe(400);
      expect((await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { boss: sig.prepA }))).status).toBe(400);
    });

    it("ID chữ ký không có / sai định dạng -> 400", async () => {
      expect((await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: new Types.ObjectId().toString() }))).status).toBe(400);
      expect((await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: "không-phải-id" }))).status).toBe(400);
    });

    it("biên bản KHÔNG có ô trưởng khoa -> 400 (DEV-146: biên bản chỉ có ô người sử dụng + người kiểm tra)", async () => {
      const proposal = await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA));
      expect(proposal.status).toBe(201);
      const res = await request(app)
        .post("/api/documents/proposal")
        .set(as("head_a"))
        .send({ category: "REPORT", subType: "CONFIRM_STATUS", title: "BB", department: deptA, referenceTo: proposal.body.data._id, meta: { signatures: { head: sig.headA } } });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("không có ô ký");
    });

    it("người lập gán chữ ký người lập của khoa mình -> 201, lưu người gắn + ghi nhật ký", async () => {
      const res = await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: sig.prepA }));
      expect(res.status).toBe(201);
      docId = res.body.data._id;
      const saved = await Document.findById(docId).lean();
      expect((saved!.meta as any).signatures.preparer).toMatchObject({ signatureId: sig.prepA });
      expect((saved!.meta as any).signatures.preparer.attachedBy).toBeTruthy();
      const logs = await UserAudit.find({ action: "SIGNATURE_ATTACH" }).lean();
      expect(logs.some((l) => l.note?.includes("CN. Hồ Thị Thu Lan") && l.note.includes(saved!.documentCode!))).toBe(true);
    });

    it("người có SIGNATURE_ATTACH_HEAD gán được chữ ký trưởng khoa của khoa mình -> 201", async () => {
      const res = await request(app).post("/api/documents/proposal").set(as("head_a")).send(proposalBody(deptA, { head: sig.headA, preparer: sig.prepA }));
      expect(res.status).toBe(201);
      expect((await Document.findById(res.body.data._id).lean())!.meta).toMatchObject({ signatures: { head: { signatureId: sig.headA } } });
    });

    it("body giả quyền (canAttachHeadSignature/isAdmin) không có tác dụng", async () => {
      const res = await request(app)
        .post("/api/documents/proposal")
        .set(as("user_a"))
        .send(proposalBody(deptA, { head: sig.headA }, { canAttachHeadSignature: true, canAttachAnyDepartmentSignature: true, isAdmin: true }));
      expect(res.status).toBe(403);
    });

    it("ADMIN gán được cả ô KHTH và trưởng khoa", async () => {
      const res = await request(app).post("/api/documents/proposal").set(as("admin_a")).send(proposalBody(deptA, { khth: sig.khth, head: sig.headA, preparer: sig.prepA }));
      expect(res.status).toBe(201);
    });

    /* ----- Sửa giấy ----- */
    it("sửa giấy mà meta mới KHÔNG nhắc tới chữ ký -> chữ ký cũ được giữ nguyên", async () => {
      const res = await request(app)
        .put(`/api/documents/${docId}`)
        .set(as("user_a"))
        .send({ meta: { items: [{ deviceName: "Máy in HP", quantity: 2, note: "Mờ" }] } });
      expect(res.status).toBe(200);
      const saved = await Document.findById(docId).lean();
      expect((saved!.meta as any).items[0].deviceName).toBe("Máy in HP");
      expect((saved!.meta as any).signatures.preparer.signatureId).toBe(sig.prepA);
    });

    it("người lập thường KHÔNG gỡ/đổi được chữ ký trưởng khoa đã gắn (403), dữ liệu không đổi", async () => {
      const withHead = await request(app).post("/api/documents/proposal").set(as("head_a")).send(proposalBody(deptA, { head: sig.headA }));
      const id = withHead.body.data._id;
      const res = await request(app).put(`/api/documents/${id}`).set(as("user_a")).send({ meta: { items: [{ deviceName: "X", quantity: 1 }], signatures: { head: null } } });
      expect(res.status).toBe(403);
      expect((await Document.findById(id).lean())!.meta).toMatchObject({ signatures: { head: { signatureId: sig.headA } } });
    });

    it("gỡ chữ ký người lập -> 200, chữ ký mất khỏi giấy, nhật ký có dòng 'Gỡ'", async () => {
      const res = await request(app).put(`/api/documents/${docId}`).set(as("user_a")).send({ meta: { items: [{ deviceName: "X", quantity: 1 }], signatures: { preparer: null } } });
      expect(res.status).toBe(200);
      expect((await Document.findById(docId).lean())!.meta).not.toHaveProperty("signatures");
      expect((await UserAudit.find({ action: "SIGNATURE_ATTACH" }).lean()).some((l) => l.note?.startsWith("Gỡ chữ ký"))).toBe(true);
    });

    it("gán lại cùng chữ ký đã gắn không tạo thêm dòng nhật ký", async () => {
      await request(app).put(`/api/documents/${docId}`).set(as("user_a")).send({ meta: { items: [{ deviceName: "X", quantity: 1 }], signatures: { preparer: sig.prepA } } });
      const before = await UserAudit.countDocuments({ action: "SIGNATURE_ATTACH" });
      const res = await request(app).put(`/api/documents/${docId}`).set(as("user_a")).send({ meta: { items: [{ deviceName: "Y", quantity: 1 }], signatures: { preparer: sig.prepA } } });
      expect(res.status).toBe(200);
      expect(await UserAudit.countDocuments({ action: "SIGNATURE_ATTACH" })).toBe(before);
    });
  });

  /* ---------- In lên bản giấy + PDF ---------- */
  describe("Chữ ký in trên bản giấy và PDF", () => {
    let docId: string;

    beforeAll(async () => {
      const res = await request(app).post("/api/documents/proposal").set(as("head_a")).send(proposalBody(deptA, { head: sig.headA, preparer: sig.prepA }));
      expect(res.status).toBe(201);
      docId = res.body.data._id;
    });

    it("GET /documents/:id/paper trả ô ký + ảnh chữ ký song song với `signers`", async () => {
      const res = await request(app).get(`/api/documents/${docId}/paper`).set(as("admin_a"));
      expect(res.status).toBe(200);
      const { paper } = res.body.data;
      expect(paper.signerSlots).toEqual(["khth", "head", "preparer"]);
      expect(paper.signers).toHaveLength(3);
      expect(paper.signatures[0]).toBeNull();
      expect(paper.signatures[1]).toMatchObject({ signerName: "BS. Lê Thị Kim Quý" });
      expect(paper.signatures[1].dataUri).toMatch(/^data:image\/png;base64,/);
      expect(paper.signatures[2]).toMatchObject({ signerName: "CN. Hồ Thị Thu Lan" });
    });

    it("PDF xuất ra có nhúng ảnh chữ ký (lớn hơn bản không có chữ ký)", async () => {
      const bare = await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA));
      const pdf = (id: string) => request(app).get(`/api/documents/${id}/export-pdf`).set(as("admin_a")).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
      const withSig = await pdf(docId);
      const without = await pdf(bare.body.data._id);
      expect(withSig.status).toBe(200);
      expect(without.status).toBe(200);
      expect((withSig.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
      expect((withSig.body as Buffer).length).toBeGreaterThan((without.body as Buffer).length);
    });

    it("paper-draft: gõ giấy chưa lưu có chữ ký -> bản giấy có ảnh; chữ ký trưởng khoa của người thiếu quyền -> 403", async () => {
      const draft = (who: string, signatures: Record<string, string>) =>
        request(app).post("/api/documents/paper-draft").set(as(who)).send({ category: "PROPOSAL", subType: "PROPOSE_INK", department: deptA, meta: { items: [{ deviceName: "Máy in", quantity: 1 }], signatures } });
      const ok = await draft("user_a", { preparer: sig.prepA });
      expect(ok.status).toBe(200);
      expect(ok.body.data.paper.signatures[2]).toMatchObject({ signerName: "CN. Hồ Thị Thu Lan" });
      expect((await draft("user_a", { head: sig.headA })).status).toBe(403);
      // Xem trước không phải đường vòng đọc ảnh chữ ký của khoa khác.
      expect((await draft("user_a", { preparer: sig.prepB })).status).toBe(400);
    });
  });

  /* ---------- Biên bản (DEV-146) ---------- */
  describe("Biên bản có chọn chữ ký (người sử dụng = người lập của khoa, người kiểm tra = Phòng KHTH-VTTBYT)", () => {
    const reportBody = (department: string, referenceTo: string, signatures?: Record<string, unknown>, subType = "CONFIRM_STATUS") => ({
      category: "REPORT",
      subType,
      title: "Biên bản kiểm tra",
      department,
      referenceTo,
      meta: { location: "phòng TCKT", ...(signatures ? { signatures } : {}) },
    });
    const newProposal = async (who: string, department: string) => {
      const res = await request(app).post("/api/documents/proposal").set(as(who)).send(proposalBody(department));
      expect(res.status).toBe(201);
      return res.body.data._id as string;
    };
    const createReport = (who: string, body: Record<string, unknown>) => request(app).post("/api/documents/proposal").set(as(who)).send(body);
    const pdf = (id: string) =>
      request(app).get(`/api/documents/${id}/export-pdf`).set(as("admin_a")).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });

    it("người lập khoa A gán chữ ký NGƯỜI LẬP của khoa mình vào ô người sử dụng -> 201, ghi nhật ký", async () => {
      const proposalId = await newProposal("user_a", deptA);
      const res = await createReport("user_a", reportBody(deptA, proposalId, { preparer: sig.prepA }));
      expect(res.status).toBe(201);
      const saved = await Document.findById(res.body.data._id).lean();
      expect((saved!.meta as any).signatures.preparer).toMatchObject({ signatureId: sig.prepA });
      const logs = await UserAudit.find({ action: "SIGNATURE_ATTACH" }).lean();
      expect(logs.some((l) => l.note?.includes("Người lập") && l.note.includes(saved!.documentCode!))).toBe(true);
    });

    it("ô người kiểm tra là chữ ký KHTH: người khoa A không gán được (403), người phòng KHTH và ADMIN gán được", async () => {
      const p1 = await newProposal("user_a", deptA);
      expect((await createReport("user_a", reportBody(deptA, p1, { khth: sig.khth }))).status).toBe(403);
      const p2 = await newProposal("user_a", deptA);
      const byAdmin = await createReport("admin_a", reportBody(deptA, p2, { khth: sig.khth, preparer: sig.prepA }));
      expect(byAdmin.status).toBe(201);
      expect((await Document.findById(byAdmin.body.data._id).lean())!.meta).toMatchObject({
        signatures: { khth: { signatureId: sig.khth }, preparer: { signatureId: sig.prepA } },
      });
    });

    it("chữ ký khoa B vào biên bản khoa A -> 400; ô trưởng khoa -> 400; chữ ký người lập đặt sai ô KHTH -> 400", async () => {
      const proposalId = await newProposal("user_a", deptA);
      expect((await createReport("user_a", reportBody(deptA, proposalId, { preparer: sig.prepB }))).status).toBe(400);
      expect((await createReport("head_a", reportBody(deptA, proposalId, { head: sig.headA }))).status).toBe(400);
      expect((await createReport("admin_a", reportBody(deptA, proposalId, { khth: sig.prepA }))).status).toBe(400);
    });

    it("GET /documents/:id/paper của biên bản: ô ký [người sử dụng, người kiểm tra] kèm ảnh chữ ký", async () => {
      const proposalId = await newProposal("user_a", deptA);
      const created = await createReport("admin_a", reportBody(deptA, proposalId, { khth: sig.khth, preparer: sig.prepA }));
      const res = await request(app).get(`/api/documents/${created.body.data._id}/paper`).set(as("admin_a"));
      expect(res.status).toBe(200);
      const { paper } = res.body.data;
      expect(paper.kind).toBe("report");
      expect(paper.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);
      expect(paper.signerSlots).toEqual(["preparer", "khth"]);
      expect(paper.signatures[0]).toMatchObject({ signerName: "CN. Hồ Thị Thu Lan" });
      expect(paper.signatures[1]).toMatchObject({ signerName: "Đỗ Mạnh Cường" });
      expect(paper.signatures[1].dataUri).toMatch(/^data:image\/png;base64,/);
    });

    it("biên bản của Phòng KHTH loại 'xác nhận tình trạng' có ô trống đầu: ô ký [null, khth]", async () => {
      const proposalId = await newProposal("khth_user", deptKhth);
      const created = await createReport("admin_a", reportBody(deptKhth, proposalId, { khth: sig.khth }, "CONFIRM_STATUS"));
      expect(created.status).toBe(201);
      const { paper } = (await request(app).get(`/api/documents/${created.body.data._id}/paper`).set(as("admin_a"))).body.data;
      expect(paper.signerSlots).toEqual([null, "khth"]);
      expect(paper.signatures[0]).toBeNull();
      expect(paper.signatures[1]).toMatchObject({ signerName: "Đỗ Mạnh Cường" });
    });

    it("paper-draft: biên bản chưa lưu có chữ ký -> bản giấy có ảnh; ô trưởng khoa -> 400; chữ ký khoa khác -> 400", async () => {
      const draft = (who: string, signatures: Record<string, string>) =>
        request(app)
          .post("/api/documents/paper-draft")
          .set(as(who))
          .send({ category: "REPORT", subType: "CONFIRM_STATUS", department: deptA, referenceMeta: { items: [{ deviceName: "Máy in", quantity: 1 }] }, meta: { signatures } });
      const ok = await draft("user_a", { preparer: sig.prepA });
      expect(ok.status).toBe(200);
      expect(ok.body.data.paper.signerSlots).toEqual(["preparer", "khth"]);
      expect(ok.body.data.paper.signatures[0]).toMatchObject({ signerName: "CN. Hồ Thị Thu Lan" });
      expect((await draft("user_a", { head: sig.headA })).status).toBe(400);
      expect((await draft("user_a", { preparer: sig.prepB })).status).toBe(400);
      expect((await draft("user_a", { khth: sig.khth })).status).toBe(403); // không phải đường vòng đọc ảnh chữ ký KHTH
    });

    it("sửa biên bản: meta mới không nhắc tới chữ ký -> giữ nguyên; gỡ chữ ký người sử dụng -> 200", async () => {
      const proposalId = await newProposal("user_a", deptA);
      const created = await createReport("user_a", reportBody(deptA, proposalId, { preparer: sig.prepA }));
      const id = created.body.data._id;
      const keep = await request(app).put(`/api/documents/${id}`).set(as("user_a")).send({ meta: { location: "phòng khác" } });
      expect(keep.status).toBe(200);
      expect((await Document.findById(id).lean())!.meta).toMatchObject({ location: "phòng khác", signatures: { preparer: { signatureId: sig.prepA } } });
      const drop = await request(app).put(`/api/documents/${id}`).set(as("user_a")).send({ meta: { location: "phòng khác", signatures: { preparer: null } } });
      expect(drop.status).toBe(200);
      expect((await Document.findById(id).lean())!.meta).not.toHaveProperty("signatures");
    });

    it("PDF giấy đề xuất in kèm biên bản: chữ ký của biên bản được nhúng (PDF lớn hơn bản không có chữ ký)", async () => {
      const withSigProposal = await newProposal("user_a", deptA);
      expect((await createReport("admin_a", reportBody(deptA, withSigProposal, { khth: sig.khth, preparer: sig.prepA }))).status).toBe(201);
      const bareProposal = await newProposal("user_a", deptA);
      expect((await createReport("user_a", reportBody(deptA, bareProposal))).status).toBe(201);
      // DEV-150 (L3-06): PDF chỉ in biên bản ĐÃ DUYỆT → duyệt các biên bản vừa tạo rồi mới so kích thước.
      const pending = await pdf(withSigProposal);
      await Document.updateMany({ category: DocumentCategory.REPORT, referenceTo: { $in: [withSigProposal, bareProposal] } }, { $set: { workflowStatus: "approved" } });
      const withSig = await pdf(withSigProposal);
      const without = await pdf(bareProposal);
      expect((withSig.body as Buffer).length).toBeGreaterThan((pending.body as Buffer).length); // biên bản chưa duyệt không được in
      expect(withSig.status).toBe(200);
      expect((withSig.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
      expect((withSig.body as Buffer).length).toBeGreaterThan((without.body as Buffer).length);
    });
  });

  /* ---------- Ẩn / xoá ---------- */
  describe("Ẩn và xoá chữ ký", () => {
    it("DEV-150 (L3-01): chữ ký đang dùng ở giấy → không đổi được vai trò/khoa (409), vẫn đổi tên và ẩn/hiện; chưa dùng thì đổi được", async () => {
      const used = await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: sig.prepA }));
      expect(used.status).toBe(201);

      const role = await request(app).patch(`/api/signatures/${sig.prepA}`).set(as("mgr")).send({ role: "HEAD" });
      expect(role.status).toBe(409);
      expect(role.body.message).toMatch(/đang được dùng/);
      expect((await request(app).patch(`/api/signatures/${sig.prepA}`).set(as("mgr")).send({ department: deptB })).status).toBe(409);
      expect(await Signature.findById(sig.prepA).lean()).toMatchObject({ role: "PREPARER", department: new Types.ObjectId(deptA) });

      // Gửi lại đúng giá trị hiện có hoặc chỉ đổi tên/chức danh → không bị chặn.
      const rename = await request(app).patch(`/api/signatures/${sig.prepA}`).set(as("mgr")).send({ role: "PREPARER", department: deptA, signerName: "CN. Hồ Thị Thu Lan" });
      expect(rename.status).toBe(200);

      // Chưa giấy nào dùng → đổi vai trò được (rồi trả lại để các test sau không bị ảnh hưởng).
      const free = await request(app).patch(`/api/signatures/${sig.headB}`).set(as("mgr")).send({ role: "PREPARER" });
      expect(free.status).toBe(200);
      expect(free.body.data.role).toBe("PREPARER");
      expect((await request(app).patch(`/api/signatures/${sig.headB}`).set(as("mgr")).send({ role: "HEAD" })).status).toBe(200);
    });

    it("chữ ký đang được dùng ở giấy: xoá -> 409; ẩn -> 200, giấy cũ vẫn in, ô chọn không còn", async () => {
      const used = await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: sig.prepA }));
      expect(used.status).toBe(201);

      expect((await request(app).delete(`/api/signatures/${sig.prepA}`).set(as("mgr"))).status).toBe(409);

      const hide = await request(app).patch(`/api/signatures/${sig.prepA}`).set(as("mgr")).send({ isActive: false });
      expect(hide.status).toBe(200);
      expect(hide.body.data.isActive).toBe(false);

      const paper = await request(app).get(`/api/documents/${used.body.data._id}/paper`).set(as("admin_a"));
      expect(paper.body.data.paper.signatures[2]).toMatchObject({ signerName: "CN. Hồ Thị Thu Lan" });

      const list = await request(app).get("/api/signatures/selectable").query({ department: deptA, slot: "preparer" }).set(as("user_a"));
      expect(list.body.data).toEqual([]);
      // Giấy MỚI không gán được chữ ký đã ẩn.
      expect((await request(app).post("/api/documents/proposal").set(as("user_a")).send(proposalBody(deptA, { preparer: sig.prepA }))).status).toBe(400);
    });

    it("chữ ký chưa dùng: xoá -> 200 và mất hẳn; sửa tên -> 200 có nhật ký", async () => {
      const patched = await request(app).patch(`/api/signatures/${sig.headB}`).set(as("mgr")).send({ signerName: "BS. Nguyễn Đỗ Thành (đã sửa)" });
      expect(patched.status).toBe(200);
      expect(patched.body.data.signerName).toContain("đã sửa");
      expect((await request(app).patch(`/api/signatures/${sig.headB}`).set(as("mgr")).send({})).status).toBe(400);
      expect((await request(app).delete(`/api/signatures/${sig.headB}`).set(as("mgr"))).status).toBe(200);
      expect(await Signature.findById(sig.headB)).toBeNull();
      expect(await UserAudit.countDocuments({ action: { $in: ["SIGNATURE_UPDATE", "SIGNATURE_DELETE"] } })).toBeGreaterThanOrEqual(2);
    });

    it("danh sách: lọc theo khoa/vai trò, mặc định chỉ chữ ký đang hiện, phân trang", async () => {
      const res = await request(app).get("/api/signatures").query({ department: deptA }).set(as("mgr"));
      expect(res.status).toBe(200);
      expect(res.body.data.every((s: any) => s.department._id === deptA)).toBe(true);
      expect(res.body.data.some((s: any) => s._id === sig.prepA)).toBe(false); // đã ẩn
      expect(res.body.pagination).toMatchObject({ page: 1 });
      const hidden = await request(app).get("/api/signatures").query({ department: deptA, isActive: "false" }).set(as("mgr"));
      expect(hidden.body.data.map((s: any) => s._id)).toContain(sig.prepA);
    });
  });
});

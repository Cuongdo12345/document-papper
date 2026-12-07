/**
 * DEV-139 — tạo giấy đề xuất/biên bản bằng cách gõ trên bản giấy. Qua HTTP THẬT (supertest + MongoDB in-memory):
 *  - `POST /api/documents/paper-draft` (route MỚI, quyền `DOCUMENT_CREATE` + quyền theo khoa): 401 / 403 / 200, không ghi DB;
 *  - `POST /api/documents/proposal` nhận thêm `createdAt` (ngày giấy: quá khứ được, tương lai 400, mã giấy theo năm của
 *    ngày đó), `markCompleted` (chỉ ADMIN hoặc người có quyền nhập bù) và giấy sửa chữa KHÔNG còn bắt buộc tài sản.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document } from "../../models/documents/document.model";

const PASSWORD = "Password123";

describe("E2E — Tạo giấy bằng bản giấy (DEV-139)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  const tokens: Record<string, string> = {};

  const draft = (who: string | null, body: Record<string, unknown>) => {
    const req = request(app).post("/api/documents/paper-draft");
    if (who) req.set("Authorization", `Bearer ${tokens[who]}`);
    return req.send(body);
  };
  const create = (who: string, body: Record<string, unknown>) =>
    request(app).post("/api/documents/proposal").set("Authorization", `Bearer ${tokens[who]}`).send(body);

  const inkBody = (department: string, extra: Record<string, unknown> = {}) => ({
    category: "PROPOSAL",
    subType: "PROPOSE_INK",
    title: "Giấy đề xuất thay mực",
    department,
    meta: { items: [{ deviceName: "Máy in", quantity: 2, note: "Mực sạc – phòng A" }] },
    ...extra,
  });

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    ({ deptA, deptB } = await seedDepartments());

    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    await seedUser({ username: "it_a", password: PASSWORD, fullName: "IT", roleId: roleIds.IT, departmentId: deptA });
    await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    // TRUONG_KHOA không có DOCUMENT_CREATE → mô phỏng người thiếu quyền tạo giấy.
    await seedUser({ username: "head_a", password: PASSWORD, fullName: "Trưởng khoa", roleId: roleIds.TRUONG_KHOA, departmentId: deptA });

    for (const u of ["user_a", "it_a", "admin_a", "head_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  describe("POST /api/documents/paper-draft", () => {
    it("không token → 401", async () => {
      expect((await draft(null, inkBody(deptA))).status).toBe(401);
    });

    it("thiếu quyền DOCUMENT_CREATE → 403", async () => {
      expect((await draft("head_a", inkBody(deptA))).status).toBe(403);
    });

    it("USER dựng bản giấy cho khoa KHÁC → 403; khoa của mình → 200", async () => {
      expect((await draft("user_a", inkBody(deptB))).status).toBe(403);
      expect((await draft("user_a", inkBody(deptA))).status).toBe(200);
    });

    it("trả đúng bản giấy thay mực, không ghi DB, ngày giấy theo ngày chọn", async () => {
      const before = await Document.countDocuments();
      const res = await draft("user_a", inkBody(deptA, { createdAt: "2026-09-29" }));
      expect(res.status).toBe(200);
      const { paper, hints, duplicates } = res.body.data;
      expect(paper.title).toBe("GIẤY ĐỀ XUẤT THAY MỰC");
      expect(paper.headerRight.placeDate).toContain("ngày 29 tháng 09 năm 2026");
      const table = paper.blocks.find((b: any) => b.type === "table");
      expect(table.rows[0]).toEqual(["1", "Máy in", "2", "Mực sạc – phòng A"]);
      expect(hints).toEqual([]);
      expect(duplicates).toEqual([]);
      expect(await Document.countDocuments()).toBe(before);
    });

    it("ngày tương lai hoặc sai định dạng → 400", async () => {
      expect((await draft("user_a", inkBody(deptA, { createdAt: "2999-01-01" }))).status).toBe(400);
      expect((await draft("user_a", inkBody(deptA, { createdAt: "29/09/2026" }))).status).toBe(400);
    });

    it("giấy dự trù ghi “mực sạc” → nhắc đổi sang giấy thay mực (chỉ nhắc, không tự đổi)", async () => {
      const res = await draft("user_a", {
        ...inkBody(deptA),
        subType: "PROPOSE_PROCUREMENT",
        meta: { items: [{ deviceName: "Máy in", quantity: 1, note: "Mực sạc" }] },
      });
      expect(res.status).toBe(200);
      expect(res.body.data.paper.title).toBe("GIẤY ĐỀ XUẤT DỰ TRÙ");
      expect(res.body.data.hints[0]).toMatchObject({ code: "LOOKS_LIKE_INK", suggestedSubType: "PROPOSE_INK", rows: [1] });
    });

    it("nhắc trùng và giấy thay mực cùng ngày (linh kiện máy in)", async () => {
      const first = await create("user_a", inkBody(deptA, { createdAt: "2026-10-05" }));
      expect(first.status).toBe(201);

      const dup = await draft("user_a", inkBody(deptA, { createdAt: "2026-10-05" }));
      expect(dup.body.data.duplicates.map((d: any) => d.id)).toEqual([first.body.data._id]);

      const otherDay = await draft("user_a", inkBody(deptA, { createdAt: "2026-10-06" }));
      expect(otherDay.body.data.duplicates).toEqual([]);

      const part = await draft("user_a", {
        ...inkBody(deptA, { createdAt: "2026-10-05" }),
        meta: { items: [{ deviceName: "Máy in", quantity: 1, note: "Thay linh kiện – phòng A" }] },
      });
      expect(part.body.data.hints[0]).toMatchObject({ code: "PRINTER_PART", level: "info", suggestedReportSubType: "CONFIRM_STATUS" });
      expect(part.body.data.sameDayInkProposals).toEqual([
        { id: first.body.data._id, documentCode: first.body.data.documentCode, title: "Giấy đề xuất thay mực", hasReport: false },
      ]);
    });

    it("biên bản: dựng theo giấy đề xuất, báo giấy đã có biên bản; giấy khác khoa → 400", async () => {
      const proposal = await create("user_a", inkBody(deptA, { createdAt: "2026-10-07" }));
      const reportBody = {
        category: "REPORT",
        subType: "CONFIRM_STATUS",
        title: "Biên bản xác nhận tình trạng",
        department: deptA,
        referenceTo: proposal.body.data._id,
        meta: { location: "phòng A" },
      };

      const empty = await draft("user_a", reportBody);
      expect(empty.status).toBe(200);
      expect(empty.body.data.paper.kind).toBe("report");
      expect(empty.body.data.existingReport).toBeNull();
      expect(JSON.stringify(empty.body.data.paper)).toContain("Máy in"); // tên thiết bị lấy từ giấy đề xuất

      const saved = await create("user_a", reportBody);
      expect(saved.status).toBe(201);
      const again = await draft("user_a", reportBody);
      expect(again.body.data.existingReport.id).toBe(saved.body.data._id);

      expect((await draft("admin_a", { ...reportBody, department: deptB })).status).toBe(400);
    });

    // DEV-140: lập biên bản cùng lúc với giấy đề xuất CHƯA LƯU.
    describe("biên bản theo giấy đề xuất chưa lưu (referenceMeta)", () => {
      const inlineBody = (department: string, extra: Record<string, unknown> = {}) => ({
        category: "REPORT",
        subType: "CONFIRM_STATUS",
        department,
        referenceMeta: { items: [{ deviceName: "Máy in Brother", quantity: 1, note: "Thay linh kiện" }] },
        meta: { location: "phòng A" },
        ...extra,
      });

      it("dựng bản giấy biên bản với thiết bị lấy từ giấy đang gõ, không ghi DB", async () => {
        const before = await Document.countDocuments();
        const res = await draft("user_a", inlineBody(deptA));
        expect(res.status).toBe(200);
        expect(res.body.data.paper.kind).toBe("report");
        expect(res.body.data.existingReport).toBeNull();
        expect(res.body.data.department).toEqual(expect.objectContaining({ name: expect.any(String), code: expect.any(String) }));
        expect(JSON.stringify(res.body.data.paper)).toContain("Máy in Brother");
        expect(await Document.countDocuments()).toBe(before);
      });

      it("không có referenceTo lẫn referenceMeta → vẫn 400 như cũ", async () => {
        const { referenceMeta: _ignored, ...withoutMeta } = inlineBody(deptA);
        expect((await draft("user_a", withoutMeta)).status).toBe(400);
      });

      it("vẫn bị chặn quyền: không token 401, thiếu DOCUMENT_CREATE 403, khoa khác 403", async () => {
        expect((await draft(null, inlineBody(deptA))).status).toBe(401);
        expect((await draft("head_a", inlineBody(deptA))).status).toBe(403);
        expect((await draft("user_a", inlineBody(deptB))).status).toBe(403);
      });

      it("lưu thật biên bản vẫn bắt buộc referenceTo (referenceMeta không thay được)", async () => {
        const res = await create("user_a", { ...inlineBody(deptA), title: "Biên bản xác nhận tình trạng" });
        expect(res.status).toBe(400);
      });
    });
  });

  describe("POST /api/documents/proposal — ngày giấy, tài sản, hoàn tất", () => {
    it("ngày quá khứ: lưu đúng ngày, mã giấy theo năm của ngày đó", async () => {
      const res = await create("user_a", inkBody(deptA, { createdAt: "2025-03-10" }));
      expect(res.status).toBe(201);
      expect(res.body.data.documentCode).toMatch(/-2025-\d{4}$/);
      const saved = await Document.findById(res.body.data._id).lean();
      expect(new Date(saved!.createdAt!).toISOString()).toBe("2025-03-10T05:00:00.000Z");
      expect(saved!.workflowStatus).toBe("pending");
    });

    it("không gửi ngày: lấy hôm nay như cũ", async () => {
      const res = await create("user_a", inkBody(deptA));
      expect(res.status).toBe(201);
      const saved = await Document.findById(res.body.data._id).lean();
      expect(Math.abs(Date.now() - new Date(saved!.createdAt!).getTime())).toBeLessThan(120_000);
    });

    it("ngày tương lai hoặc sai định dạng → 400, không tạo gì", async () => {
      const before = await Document.countDocuments();
      expect((await create("user_a", inkBody(deptA, { createdAt: "2999-01-01" }))).status).toBe(400);
      expect((await create("user_a", inkBody(deptA, { createdAt: "10/03/2025" }))).status).toBe(400);
      expect(await Document.countDocuments()).toBe(before);
    });

    it("giấy sửa chữa KHÔNG chọn tài sản → 201 (trước đây 400)", async () => {
      const res = await create("user_a", {
        category: "PROPOSAL",
        subType: "PROPOSE_REPAIR",
        title: "Giấy báo sửa chữa thiết bị",
        department: deptA,
        meta: { items: [{ deviceName: "Sửa điện thoại bàn", quantity: 1, note: "mất tiếng" }] },
      });
      expect(res.status).toBe(201);
      expect(res.body.data.relatedAsset).toBeUndefined();
    });

    it("“Đã ký, hoàn tất”: USER → 403 (không tạo gì); IT (nhập bù) và ADMIN → 201 trạng thái completed", async () => {
      const before = await Document.countDocuments();
      expect((await create("user_a", inkBody(deptA, { markCompleted: true }))).status).toBe(403);
      expect(await Document.countDocuments()).toBe(before);

      for (const who of ["it_a", "admin_a"]) {
        const res = await create(who, inkBody(deptA, { createdAt: "2026-08-01", markCompleted: true }));
        expect(res.status).toBe(201);
        expect(res.body.data.workflowStatus).toBe("completed");
      }
    });
  });
});

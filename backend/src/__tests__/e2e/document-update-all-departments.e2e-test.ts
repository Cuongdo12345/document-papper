/**
 * DEV-126 (2026-12-03) — E2E: quyền MỚI `DOCUMENT_UPDATE_ALL_DEPARTMENTS` (sửa tài liệu khoa khác),
 * route MỚI `POST /api/documents/bulk-fill-reports` (điền hàng loạt biên bản) và `GET /api/documents/:id/paper`
 * (bản giấy xem trước). Qua HTTP THẬT (supertest + MongoDB in-memory). Theo CLAUDE.md §18 phải verify 401/403
 * thật với người thiếu quyền, 200 với người có quyền.
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { Document } from "../../models/documents/document.model";
import Department from "../../models/departments/department.model";
import { seedDocumentUpdateAllDepartments } from "../../services/rbac/documentUpdateAllDepartmentsSeed";

const PASSWORD = "Password123";

describe("E2E — Sửa tài liệu mọi khoa, điền hàng loạt biên bản, bản giấy (DEV-126)", () => {
  let app: import("express").Express;
  let deptA: string;
  let deptB: string;
  const tokens: Record<string, string> = {};
  let reportB1: string;
  let reportB2: string;
  let proposalB: string;

  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  const createDoc = async (body: Record<string, unknown>) => {
    const res = await request(app).post("/api/documents/proposal").set(as("admin_a")).send(body);
    expect(res.status).toBe(201);
    return res.body.data._id as string;
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;

    const roleIds = await seedRbac();
    ({ deptA, deptB } = await seedDepartments());

    // `seedRbac` dựng sẵn mọi quyền trong `PERMISSIONS`. Giả lập DB CŨ (chưa có quyền mới): gỡ quyền khỏi
    // catalog và mọi role, rồi đưa vào lại qua ĐÚNG script seed (kiểm luôn script).
    const stale = await Permission.findOneAndDelete({ name: "DOCUMENT_UPDATE_ALL_DEPARTMENTS" });
    expect(stale).not.toBeNull();
    await Role.updateMany({}, { $pull: { permissions: stale!._id } });

    const seedReport = await seedDocumentUpdateAllDepartments({ apply: true });
    expect(seedReport.catalogCreated).toBe(true);
    expect(seedReport.adminAdded).toBe(true);
    // Chạy lại không đổi gì (an toàn nhiều lần).
    const again = await seedDocumentUpdateAllDepartments({ apply: true });
    expect(again).toMatchObject({ catalogCreated: false, adminAdded: false });

    const extraPerm = await Permission.findOne({ name: "DOCUMENT_UPDATE_ALL_DEPARTMENTS" });
    const userRole = await Role.findById(roleIds.USER);
    const crossRole = await Role.create({
      name: "USER_UPDATE_ALL_DEPT",
      permissions: [...userRole!.permissions, extraPerm!._id],
    });

    await seedUser({ username: "user_a", password: PASSWORD, fullName: "User khoa A", roleId: roleIds.USER, departmentId: deptA });
    await seedUser({ username: "user_b", password: PASSWORD, fullName: "User khoa B", roleId: roleIds.USER, departmentId: deptB });
    await seedUser({ username: "cross_a", password: PASSWORD, fullName: "Sửa mọi khoa", roleId: crossRole._id.toString(), departmentId: deptA });
    await seedUser({ username: "admin_a", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });

    for (const u of ["user_a", "user_b", "cross_a", "admin_a"]) {
      tokens[u] = (await request(app).post("/api/auths/login").send({ username: u, password: PASSWORD })).body.data.accessToken;
    }

    // Dữ liệu: đề xuất + 2 biên bản (dạng nhập từ Excel, chưa có trường mới) của khoa B.
    proposalB = await createDoc({
      category: "PROPOSAL",
      subType: "PROPOSE_INK",
      title: "Đề xuất thay mực khoa B",
      department: deptB,
      meta: { items: [{ deviceName: "Máy in Canon", quantity: 1, unitPrice: 0, totalPrice: 0, note: "Hết mực" }], totalAmount: 0 },
    });
    const excelMeta = { inspectionResult: "Drum 35A", items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }], totalAmount: 220000 };
    reportB1 = await createDoc({ category: "REPORT", subType: "CONFIRM_STATUS", title: "Biên bản B1", department: deptB, referenceTo: proposalB, meta: excelMeta });
    proposalB = proposalB; // eslint-disable-line no-self-assign
    const proposalB2 = await createDoc({ category: "PROPOSAL", subType: "PROPOSE_INK", title: "Đề xuất thay mực khoa B (2)", department: deptB, meta: { items: [{ deviceName: "Máy in HP", quantity: 1 }] } });
    reportB2 = await createDoc({ category: "REPORT", subType: "CONFIRM_STATUS", title: "Biên bản B2", department: deptB, referenceTo: proposalB2, meta: { ...excelMeta, location: "đã nhập tay" } });
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  /* ---------- PUT /:id — sửa tài liệu khoa khác ---------- */
  describe("PUT /api/documents/:id", () => {
    it("USER khoa A sửa biên bản khoa B (thiếu quyền mới) -> 403, dữ liệu không đổi", async () => {
      const res = await request(app).put(`/api/documents/${reportB1}`).set(as("user_a")).send({ meta: { remedy: "hack" } });
      expect(res.status).toBe(403);
      expect((await Document.findById(reportB1).lean())?.meta).not.toHaveProperty("remedy");
    });

    it("body giả canUpdateAllDepartments/isAdmin không có tác dụng -> vẫn 403", async () => {
      const res = await request(app)
        .put(`/api/documents/${reportB1}`)
        .set(as("user_a"))
        .send({ meta: { remedy: "hack" }, canUpdateAllDepartments: true, isAdmin: true });
      expect([400, 403]).toContain(res.status);
      expect((await Document.findById(reportB1).lean())?.meta).not.toHaveProperty("remedy");
    });

    it("có DOCUMENT_UPDATE_ALL_DEPARTMENTS -> sửa được biên bản khoa B (200)", async () => {
      const res = await request(app)
        .put(`/api/documents/${reportB1}`)
        .set(as("cross_a"))
        .send({ meta: { inspectionResult: "Drum 35A", remedy: "Đề xuất liên hệ công ty", location: "khoa B" } });
      expect(res.status).toBe(200);
      expect((await Document.findById(reportB1).lean())?.meta).toMatchObject({ remedy: "Đề xuất liên hệ công ty" });
    });

    it("USER cùng khoa vẫn sửa được như cũ (200)", async () => {
      // PUT thay CẢ `meta` nên gửi đủ linh kiện/chi phí để các test sau còn dữ liệu đối chiếu.
      const res = await request(app)
        .put(`/api/documents/${reportB2}`)
        .set(as("user_b"))
        .send({
          meta: {
            inspectionResult: "Drum 35A",
            location: "tự sửa",
            items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }],
            totalAmount: 220000,
          },
        });
      expect(res.status).toBe(200);
    });
  });

  /* ---------- POST /bulk-fill-reports ---------- */
  describe("POST /api/documents/bulk-fill-reports", () => {
    const body = () => ({
      ids: [reportB1, reportB2],
      location: "phòng TCKT",
      participants: [{ salutation: "Bà", fullName: "Nguyễn Thị Nữ Thúy", position: "phòng TCKT" }],
      remedy: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị",
    });

    it("không token -> 401", async () => {
      const res = await request(app).post("/api/documents/bulk-fill-reports").send(body());
      expect(res.status).toBe(401);
    });

    it("USER khoa A (thiếu quyền mới) điền biên bản khoa B -> từng biên bản bị từ chối, không ghi gì", async () => {
      const before = await Document.find({ _id: { $in: [reportB1, reportB2] } }).lean();
      const res = await request(app).post("/api/documents/bulk-fill-reports").set(as("user_a")).send(body());
      expect(res.status).toBe(200);
      expect(res.body.data.updatedIds).toEqual([]);
      expect(res.body.data.failed).toHaveLength(2);
      expect(res.body.data.failed[0].message).toMatch(/phòng ban khác/);
      const after = await Document.find({ _id: { $in: [reportB1, reportB2] } }).lean();
      expect(after.map((d) => d.meta)).toEqual(before.map((d) => d.meta));
    });

    it("body thiếu mọi trường để điền -> 400; ids rỗng -> 400", async () => {
      const a = await request(app).post("/api/documents/bulk-fill-reports").set(as("cross_a")).send({ ids: [reportB1] });
      expect(a.status).toBe(400);
      const b = await request(app).post("/api/documents/bulk-fill-reports").set(as("cross_a")).send({ ids: [], remedy: "x" });
      expect(b.status).toBe(400);
    });

    it("có quyền mới: điền chỗ trống, KHÔNG ghi đè dữ liệu đã nhập (fillBlankOnly mặc định), giữ linh kiện/chi phí", async () => {
      const res = await request(app).post("/api/documents/bulk-fill-reports").set(as("cross_a")).send({
        ...body(),
        ids: [reportB2], // B2 đã có location "tự sửa"
      });
      expect(res.status).toBe(200);
      expect(res.body.data.updatedIds).toEqual([reportB2]);
      const meta = (await Document.findById(reportB2).lean())!.meta as any;
      expect(meta.location).toBe("tự sửa"); // không bị ghi đè
      expect(meta.remedy).toBe("Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị");
      expect(meta.participants).toHaveLength(1);
      expect(meta.items).toHaveLength(1);
      expect(meta.totalAmount).toBe(220000);
    });

    it("gọi lại lần nữa -> không có gì để điền (unchanged), không tạo thêm phiên bản", async () => {
      const res = await request(app).post("/api/documents/bulk-fill-reports").set(as("cross_a")).send({ ...body(), ids: [reportB2] });
      expect(res.status).toBe(200);
      expect(res.body.data.updatedIds).toEqual([]);
      expect(res.body.data.unchangedIds).toEqual([reportB2]);
    });

    it("fillBlankOnly=false -> ghi đè; id là đề xuất (không phải biên bản) -> failed 'Chỉ áp dụng cho biên bản'", async () => {
      const res = await request(app).post("/api/documents/bulk-fill-reports").set(as("cross_a")).send({
        ids: [reportB2, proposalB],
        location: "ghi đè",
        fillBlankOnly: false,
      });
      expect(res.status).toBe(200);
      expect(res.body.data.updatedIds).toEqual([reportB2]);
      expect(res.body.data.failed).toEqual([{ id: proposalB, message: "Chỉ áp dụng cho biên bản" }]);
      expect(((await Document.findById(reportB2).lean())!.meta as any).location).toBe("ghi đè");
    });

    /* [DEV-134] locationFromDepartment: địa điểm tự lấy theo khoa/phòng của từng biên bản. Route và quyền không đổi. */
    describe("locationFromDepartment (DEV-134)", () => {
      let reportId: string;

      beforeAll(async () => {
        await Department.updateOne({ _id: deptB }, { shortName: "Phòng KB-TEST" });
        const proposalId = await createDoc({
          category: "PROPOSAL",
          subType: "PROPOSE_INK",
          title: "Đề xuất thay mực DEV-134",
          department: deptB,
          meta: { items: [{ deviceName: "Máy in Brother", quantity: 1 }] },
        });
        reportId = await createDoc({
          category: "REPORT",
          subType: "CONFIRM_STATUS",
          title: "Biên bản DEV-134",
          department: deptB,
          referenceTo: proposalId,
          meta: { inspectionResult: "Hết mực" },
        });
      });

      const send = (who: string, extra: Record<string, unknown> = {}) =>
        request(app)
          .post("/api/documents/bulk-fill-reports")
          .set(as(who))
          .send({ ids: [reportId], locationFromDepartment: true, ...extra });

      it("không token -> 401; USER khoa A (thiếu quyền sửa khoa khác) -> bị từ chối từng biên bản, không ghi gì", async () => {
        const noToken = await request(app).post("/api/documents/bulk-fill-reports").send({ ids: [reportId], locationFromDepartment: true });
        expect(noToken.status).toBe(401);

        const res = await send("user_a");
        expect(res.status).toBe(200);
        expect(res.body.data.updatedIds).toEqual([]);
        expect(res.body.data.failed).toHaveLength(1);
        expect(((await Document.findById(reportId).lean())!.meta as any).location).toBeUndefined();
      });

      it("chỉ có cờ (không có location/participants/remedy) vẫn hợp lệ; địa điểm = tên viết tắt khoa của biên bản, giữ dữ liệu cũ", async () => {
        const res = await send("cross_a");
        expect(res.status).toBe(200);
        expect(res.body.data.updatedIds).toEqual([reportId]);
        const meta = (await Document.findById(reportId).lean())!.meta as any;
        expect(meta.location).toBe("Phòng KB-TEST");
        expect(meta.inspectionResult).toBe("Hết mực");
      });

      it("gọi lại → đã có địa điểm nên không có gì để điền", async () => {
        const res = await send("cross_a");
        expect(res.status).toBe(200);
        expect(res.body.data.unchangedIds).toEqual([reportId]);
      });

      it("có gửi location thì dùng location, không lấy theo khoa (fillBlankOnly=false để ghi đè)", async () => {
        const res = await send("cross_a", { location: "phòng Họp", fillBlankOnly: false });
        expect(res.status).toBe(200);
        expect(((await Document.findById(reportId).lean())!.meta as any).location).toBe("phòng Họp");
      });
    });

    describe("representativeFromDepartment (DEV-135)", () => {
      let reportId: string;
      let khthReportId: string;
      const cuong = { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" };

      beforeAll(async () => {
        await Department.updateOne({ _id: deptB }, { shortName: "Phòng KB-TEST", representativeSalutation: "Bà", representativeName: "Mai Nhã Uyên" });
        const khth = await Department.create({ code: "PKHTH-VTTBYT", name: "Phòng KHTH test", shortName: "Phòng KHTH-VTTBYT", representativeName: "Không được dùng" });
        const mk = async (department: unknown, title: string) => {
          const proposalId = await createDoc({
            category: "PROPOSAL",
            subType: "PROPOSE_INK",
            title: `Đề xuất ${title}`,
            department,
            meta: { items: [{ deviceName: "Máy in", quantity: 1 }] },
          });
          return createDoc({
            category: "REPORT",
            subType: "CONFIRM_STATUS",
            title,
            department,
            referenceTo: proposalId,
            meta: { inspectionResult: "Hỏng", participants: [cuong] },
          });
        };
        reportId = await mk(deptB, "Biên bản khoa DEV-135");
        khthReportId = await mk(khth._id, "Biên bản KHTH DEV-135");
      });

      const send = (who: string | null, ids: string[]) => {
        const r = request(app).post("/api/documents/bulk-fill-reports");
        return (who ? r.set(as(who)) : r).send({ ids, representativeFromDepartment: true });
      };

      it("không token -> 401; USER khoa A (thiếu quyền sửa khoa khác) -> bị từ chối, không ghi gì", async () => {
        expect((await send(null, [reportId])).status).toBe(401);
        const res = await send("user_a", [reportId]);
        expect(res.status).toBe(200);
        expect(res.body.data.updatedIds).toEqual([]);
        expect(res.body.data.failed).toHaveLength(1);
        expect(((await Document.findById(reportId).lean())!.meta as any).deviceUser).toBeUndefined();
      });

      it("biên bản của khoa: thêm dòng đại diện lên đầu (không thêm người sử dụng — DEV-141); biên bản KHTH không đổi", async () => {
        const res = await send("cross_a", [reportId, khthReportId]);
        expect(res.status).toBe(200);
        expect(res.body.data.updatedIds).toEqual([reportId]);
        expect(res.body.data.unchangedIds).toEqual([khthReportId]);

        const meta = (await Document.findById(reportId).lean())!.meta as any;
        expect(meta.participants).toEqual([{ salutation: "Bà", fullName: "Mai Nhã Uyên", position: "đại diện phòng KB-TEST" }, cuong]);
        expect(meta.deviceUser).toBeUndefined();
        expect(meta.inspectionResult).toBe("Hỏng");

        const khthMeta = (await Document.findById(khthReportId).lean())!.meta as any;
        expect(khthMeta.participants).toEqual([cuong]);
        expect(khthMeta.deviceUser).toBeUndefined();
      });

      it("gọi lại -> không thêm trùng dòng đại diện", async () => {
        const res = await send("cross_a", [reportId]);
        expect(res.status).toBe(200);
        expect(res.body.data.unchangedIds).toEqual([reportId]);
        expect(((await Document.findById(reportId).lean())!.meta as any).participants).toHaveLength(2);
      });

      it("bản giấy: có dòng đại diện, KHÔNG có dòng 'Họ và tên người sử dụng' (mẫu khoa DEV-141) — cả biên bản khoa lẫn KHTH", async () => {
        const dept = await request(app).get(`/api/documents/${reportId}/paper`).set(as("admin_a"));
        const lines = dept.body.data.paper.blocks.map((b: any) => b.text ?? "");
        expect(lines.some((l: string) => l.startsWith("Họ và tên người sử dụng"))).toBe(false);
        expect(lines).toContain("- Bà Mai Nhã Uyên - đại diện phòng KB-TEST");

        const khth = await request(app).get(`/api/documents/${khthReportId}/paper`).set(as("admin_a"));
        expect(khth.body.data.paper.blocks.map((b: any) => b.text ?? "").some((l: string) => l.startsWith("Họ và tên người sử dụng"))).toBe(false);
      });
    });
  });

  /* ---------- GET /:id/paper ---------- */
  describe("GET /api/documents/:id/paper", () => {
    it("không token -> 401", async () => {
      const res = await request(app).get(`/api/documents/${reportB1}/paper`);
      expect(res.status).toBe(401);
    });

    it("USER khoa A xem bản giấy tài liệu khoa B -> bị chặn (cùng guard với chi tiết/PDF)", async () => {
      const res = await request(app).get(`/api/documents/${reportB1}/paper`).set(as("user_a"));
      expect([401, 403]).toContain(res.status);
      expect(res.body.data).toBeUndefined();
    });

    it("ADMIN xem bản giấy biên bản: có địa điểm đã điền, thiết bị lấy từ giấy đề xuất tham chiếu, khối ký 'Người sử dụng' + 'Người kiểm tra'", async () => {
      const res = await request(app).get(`/api/documents/${reportB1}/paper`).set(as("admin_a"));
      expect(res.status).toBe(200);
      const paper = res.body.data.paper;
      expect(paper.kind).toBe("report");
      expect(paper.headerLeft.unit).toBe("PHÒNG KHTH - VTTBYT");
      expect(paper.title).toBe("BIÊN BẢN");
      expect(paper.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);
      const lines = paper.blocks.map((b: any) => b.text ?? "").join("\n");
      expect(lines).toContain("tại khoa B gồm:"); // DEV-141: biên bản của khoa luôn dùng mẫu "gồm:"
      expect(paper.subtitle).toBe("Kiểm tra tình trạng hư hỏng của trang thiết bị");
      expect(lines).toContain("- Máy in Canon");
      expect(lines).toContain("Hướng khắc phục: Đề xuất liên hệ công ty");
    });

    it("ADMIN xem bản giấy giấy đề xuất: bảng thiết bị, cột 'Tình trạng'", async () => {
      const res = await request(app).get(`/api/documents/${proposalB}/paper`).set(as("admin_a"));
      expect(res.status).toBe(200);
      const table = res.body.data.paper.blocks.find((b: any) => b.type === "table");
      expect(table.headers).toEqual(["STT", "Tên thiết bị", "Số lượng", "Tình trạng"]);
      expect(table.rows).toEqual([["1", "Máy in Canon", "1", "Hết mực"]]);
    });
  });
});

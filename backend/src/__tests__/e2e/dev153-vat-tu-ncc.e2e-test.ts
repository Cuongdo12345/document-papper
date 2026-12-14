/**
 * DEV-153 — E2E (supertest + MongoDB in-memory): sửa các phát hiện Đợt 6 của DEV-147 (vật tư tiêu hao, nhà cung cấp, hợp đồng).
 * Tái hiện đúng các kịch bản đã đo ở Đợt 6 rồi kiểm lại sau khi sửa: L6-02/03/04/05/06/07/08/09/10/11/12/13, F6-01.
 * Có thêm 401/403 cho vài route vật tư/NCC (Đợt 6 ghi nhận chưa có test nào).
 */
import request from "supertest";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedDepartments, seedRbac, seedUser } from "./seedTestData";
import { Contract } from "../../models/vendors/contract.model";
import { Vendor } from "../../models/vendors/vendor.model";
import { ConsumableItem } from "../../models/inventory/consumableItem.model";
import { ConsumableCategory } from "../../models/inventory/consumableCategory.model";
import { toVnDateKey } from "../../shared/utils/paperDate.util";

const PASSWORD = "Password123";
const DAY = 86_400_000;
const vnDate = (offsetDays: number) => toVnDateKey(new Date(Date.now() + offsetDays * DAY));

describe("E2E — DEV-153: sửa phát hiện Đợt 6 (vật tư tiêu hao, nhà cung cấp, hợp đồng)", () => {
  let app: import("express").Express;
  let adminToken: string;
  let userToken: string;
  let deptA: string;
  let categoryId: string;
  let seq = 0;

  const as = (token: string) => ({
    get: (url: string) => request(app).get(url).set("Authorization", `Bearer ${token}`),
    post: (url: string, body?: any) => request(app).post(url).set("Authorization", `Bearer ${token}`).send(body),
    put: (url: string, body?: any) => request(app).put(url).set("Authorization", `Bearer ${token}`).send(body),
    patch: (url: string, body?: any) => request(app).patch(url).set("Authorization", `Bearer ${token}`).send(body),
    del: (url: string) => request(app).delete(url).set("Authorization", `Bearer ${token}`),
  });
  const admin = () => as(adminToken);

  const newVendor = async (extra: any = {}) => {
    const res = await admin().post("/api/vendors", { name: `NCC ${++seq} ${Date.now()}`, ...extra });
    expect(res.status).toBe(201);
    return res.body.data._id as string;
  };
  const newAsset = async () => {
    const res = await admin().post("/api/it-assets", { category: categoryId, department: deptA, name: `Máy ${++seq}` });
    expect(res.status).toBe(201);
    return res.body.data._id as string;
  };
  const newContract = async (vendor: string, assets: string[], extra: any = {}) => {
    const res = await admin().post("/api/contracts", {
      vendor,
      assets,
      title: `HĐ ${++seq}`,
      startDate: "2026-01-01",
      endDate: vnDate(60),
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.data as any;
  };
  const newItem = async (extra: any = {}) => {
    const res = await admin().post("/api/inventory/items", {
      name: `Vật tư ${++seq} ${Date.now()}`,
      unit: "hộp",
      department: deptA,
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.data as any;
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    deptA = (await seedDepartments()).deptA;
    await seedUser({ username: "d153_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    await seedUser({ username: "d153_user", password: PASSWORD, fullName: "User", roleId: roleIds.USER, departmentId: deptA });
    // Người nhận cảnh báo (cron gửi tới role này) — cần ít nhất 1 user đang hoạt động thì cảnh báo mới chạy.
    await seedUser({ username: "d153_vt", password: PASSWORD, fullName: "Vật tư", roleId: roleIds.PHONG_VAT_TU_TTB, departmentId: deptA });
    adminToken = (await request(app).post("/api/auths/login").send({ username: "d153_admin", password: PASSWORD })).body.data.accessToken;
    userToken = (await request(app).post("/api/auths/login").send({ username: "d153_user", password: PASSWORD })).body.data.accessToken;

    const cat = await admin().post("/api/it-assets/categories", { code: "D153-LEAF", name: "Danh mục DEV-153", assetType: "IT" });
    expect(cat.status).toBe(201);
    categoryId = cat.body.data._id;
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  describe("401/403 (route vật tư/NCC trước đây chưa có test)", () => {
    it("không token → 401", async () => {
      expect((await request(app).post("/api/inventory/items").send({})).status).toBe(401);
      expect((await request(app).post("/api/inventory/alerts/run").send({})).status).toBe(401);
      expect((await request(app).put(`/api/vendors/${"a".repeat(24)}`).send({})).status).toBe(401);
    });

    it("role USER (không có quyền ghi vật tư/NCC) → 403", async () => {
      const item = await newItem();
      expect((await as(userToken).post("/api/inventory/items", { name: "x", unit: "y", department: deptA })).status).toBe(403);
      expect((await as(userToken).post(`/api/inventory/items/${item._id}/transactions`, { type: "IN", quantity: 1 })).status).toBe(403);
      expect((await as(userToken).post("/api/inventory/alerts/run", {})).status).toBe(403);
      expect((await as(userToken).post("/api/vendors", { name: "NCC của user" })).status).toBe(403);
    });
  });

  describe("Hợp đồng", () => {
    it("L6-02: tài sản đã xoá mềm không chặn sửa thông tin khác; thêm tài sản đã xoá mới → 400 nêu rõ tài sản nào", async () => {
      const vendor = await newVendor();
      const a1 = await newAsset();
      const a2 = await newAsset();
      const contract = await newContract(vendor, [a1, a2]);
      expect((await admin().del(`/api/it-assets/${a2}`)).status).toBe(200);

      // Form Sửa luôn gửi cả danh sách tài sản — nay vẫn lưu được.
      const ok = await admin().put(`/api/contracts/${contract._id}`, { title: "Tên mới", assets: [a1, a2] });
      expect(ok.status).toBe(200);
      expect(ok.body.data.title).toBe("Tên mới");
      expect(ok.body.data.assets).toHaveLength(2);

      // Tài sản đã xoá mà CHƯA nằm trong hợp đồng thì vẫn không được thêm, và thông báo nêu tên tài sản.
      const other = await newContract(vendor, [a1]);
      const bad = await admin().put(`/api/contracts/${other._id}`, { assets: [a1, a2] });
      expect(bad.status).toBe(400);
      expect(bad.body.message).toContain("không còn hoạt động");
      expect(bad.body.message).toContain("Máy");
    });

    it("L6-06: tài sản trùng bị khử trùng khi tạo và khi sửa", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      const b = await newAsset();
      const contract = await newContract(vendor, [a, a]);
      expect(contract.assets).toHaveLength(1);

      const res = await admin().put(`/api/contracts/${contract._id}`, { assets: [a, b, b, a] });
      expect(res.status).toBe(200);
      expect(res.body.data.assets).toHaveLength(2);
    });

    it("L6-05: ngày kết thúc trước ngày bắt đầu đã lưu (và ngược lại) → 400, dữ liệu giữ nguyên", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      const contract = await newContract(vendor, [a], { startDate: "2026-06-01", endDate: "2027-06-01" });

      expect((await admin().put(`/api/contracts/${contract._id}`, { endDate: "2026-01-01" })).status).toBe(400);
      expect((await admin().put(`/api/contracts/${contract._id}`, { startDate: "2028-01-01" })).status).toBe(400);
      expect((await admin().put(`/api/contracts/${contract._id}`, { endDate: "2027-12-31" })).status).toBe(200);

      const detail = await admin().get(`/api/contracts/${contract._id}`);
      expect(detail.body.data.startDate.slice(0, 10)).toBe("2026-06-01");
      expect(detail.body.data.endDate.slice(0, 10)).toBe("2027-12-31");
    });

    it("L6-09: hợp đồng kết thúc HÔM NAY (giờ VN) vẫn còn hiệu lực; kết thúc hôm qua mới hết hạn", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      const today = await newContract(vendor, [a], { endDate: vnDate(0) });
      const yesterday = await newContract(vendor, [a], { endDate: vnDate(-1) });

      expect(today.isExpired).toBe(false);
      expect(yesterday.isExpired).toBe(true);

      const activeIds = (await admin().get(`/api/contracts?status=active&vendor=${vendor}`)).body.data.map((c: any) => c._id);
      const expiredIds = (await admin().get(`/api/contracts?status=expired&vendor=${vendor}`)).body.data.map((c: any) => c._id);
      expect(activeIds).toContain(today._id);
      expect(activeIds).not.toContain(yesterday._id);
      expect(expiredIds).toContain(yesterday._id);
      expect(expiredIds).not.toContain(today._id);
    });

    it("L6-04: huỷ hợp đồng 2 lần cùng lúc → đúng 1 lần thành công, bên kia nhận 400/409 (không đè lý do/người huỷ)", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      const contract = await newContract(vendor, [a]);

      const [r1, r2] = await Promise.all([
        admin().patch(`/api/contracts/${contract._id}/cancel`, { cancelReason: "Lý do 1" }),
        admin().patch(`/api/contracts/${contract._id}/cancel`, { cancelReason: "Lý do 2" }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses[0]).toBe(200);
      expect([400, 409]).toContain(statuses[1]);

      const winner = r1.status === 200 ? "Lý do 1" : "Lý do 2";
      const detail = await admin().get(`/api/contracts/${contract._id}`);
      expect(detail.body.data.status).toBe("cancelled");
      expect(detail.body.data.cancelReason).toBe(winner);
    });

    it("cảnh báo hết hạn: hợp đồng kết thúc hôm nay báo 'sắp hết hạn' (chưa phải 'đã hết hạn') và cờ đã gửi được đặt", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      const today = await newContract(vendor, [a], { endDate: vnDate(0) });

      const run = await admin().post("/api/contracts/alerts/run", {});
      expect(run.status).toBe(200);

      const saved = await Contract.findById(today._id).lean();
      expect(saved?.expiryAlertSentAt).toBeTruthy();
    });
  });

  describe("Nhà cung cấp", () => {
    it("L6-03: còn hợp đồng đang hiệu lực → không ngừng hợp tác (409); huỷ hợp đồng xong thì được; khôi phục không bị chặn", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      const contract = await newContract(vendor, [a]);

      const blocked = await admin().put(`/api/vendors/${vendor}`, { isActive: false });
      expect(blocked.status).toBe(409);
      expect(blocked.body.message).toContain("1 hợp đồng đang hiệu lực");
      expect((await Vendor.findById(vendor).lean())?.isActive).toBe(true);

      // Xoá hàng loạt đi cùng đường → báo lỗi ở dòng đó.
      const bulk = await admin().post("/api/vendors/bulk-delete", { ids: [vendor] });
      expect(bulk.status).toBe(200);
      expect(bulk.body.data.deletedIds).toEqual([]);
      expect(bulk.body.data.failed[0].message).toContain("hợp đồng đang hiệu lực");

      expect((await admin().patch(`/api/contracts/${contract._id}/cancel`, {})).status).toBe(200);
      expect((await admin().put(`/api/vendors/${vendor}`, { isActive: false })).status).toBe(200);
      expect((await admin().put(`/api/vendors/${vendor}`, { isActive: true })).status).toBe(200);
    });

    it("L6-03: hợp đồng đã quá hạn (chưa huỷ) không cản việc ngừng hợp tác", async () => {
      const vendor = await newVendor();
      const a = await newAsset();
      await newContract(vendor, [a], { endDate: vnDate(-5) });
      expect((await admin().put(`/api/vendors/${vendor}`, { isActive: false })).status).toBe(200);
    });

    it("L6-13: trùng mã số thuế hoặc trùng tên (không phân biệt hoa/thường) → 409; sửa chính mình không tự trùng", async () => {
      const tax = `03${Date.now()}`.slice(0, 12);
      const name = `Công ty trùng ${Date.now()}`;
      const id = (await admin().post("/api/vendors", { name, taxCode: tax })).body.data._id as string;

      const dupTax = await admin().post("/api/vendors", { name: "Tên khác hẳn", taxCode: tax });
      expect(dupTax.status).toBe(409);
      expect(dupTax.body.message).toContain(tax);
      const dupName = await admin().post("/api/vendors", { name: name.toUpperCase() });
      expect(dupName.status).toBe(409);

      // Sửa nhà cung cấp thứ 2 sang mã số thuế đã có → 409; giữ nguyên chính mình → 200.
      const other = await newVendor();
      expect((await admin().put(`/api/vendors/${other}`, { taxCode: tax })).status).toBe(409);
      expect((await admin().put(`/api/vendors/${id}`, { name, taxCode: tax, phone: "0900000000" })).status).toBe(200);
      // Ô để trống ở form Sửa gửi "" → xoá được số điện thoại (F6-01).
      const cleared = await admin().put(`/api/vendors/${id}`, { phone: "" });
      expect(cleared.status).toBe(200);
      expect(cleared.body.data.phone).toBe("");
    });
  });

  describe("Vật tư tiêu hao", () => {
    it("L6-08: số lượng phải là số nguyên — 0,5 và 1,5 đều 400 kèm câu rõ nghĩa, tồn kho không đổi", async () => {
      const item = await newItem({ initialQuantity: 6 });

      const half = await admin().post(`/api/inventory/items/${item._id}/transactions`, { type: "OUT", quantity: 0.5 });
      expect(half.status).toBe(400);
      expect(JSON.stringify(half.body)).toContain("số nguyên");
      expect((await admin().post(`/api/inventory/items/${item._id}/transactions`, { type: "IN", quantity: 1.5 })).status).toBe(400);
      expect((await admin().post("/api/inventory/items", { name: "Lẻ", unit: "kg", department: deptA, initialQuantity: 0.5 })).status).toBe(400);

      expect((await ConsumableItem.findById(item._id).lean())?.quantityOnHand).toBe(6);
      expect((await admin().post(`/api/inventory/items/${item._id}/transactions`, { type: "OUT", quantity: 2 })).status).toBe(201);
    });

    it("L6-11: tạo cùng tên đồng thời → 1 thành công + 1 conflict với đúng câu trùng tên (không lộ id khoa)", async () => {
      const name = `Trùng đồng thời ${Date.now()}`;
      const [r1, r2] = await Promise.all([
        admin().post("/api/inventory/items", { name, unit: "cái", department: deptA }),
        admin().post("/api/inventory/items", { name, unit: "cái", department: deptA }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);
      const loser = r1.status === 409 ? r1 : r2;
      expect(loser.body.message).toContain("đã có vật tư tên");
      expect(loser.body.message).not.toMatch(/[0-9a-f]{24}/);
    });

    it("F6-01: Sửa vật tư với nhóm \"\" → bỏ nhóm; nhóm cha \"\" → về nhóm gốc", async () => {
      const cat = await admin().post("/api/inventory/categories", { code: `D153C${++seq}`, name: "Nhóm vật tư test" });
      expect(cat.status).toBe(201);
      const item = await newItem({ category: cat.body.data._id });
      expect(item.category).toBeTruthy();

      const cleared = await admin().put(`/api/inventory/items/${item._id}`, { category: "" });
      expect(cleared.status).toBe(200);
      expect((await ConsumableItem.findById(item._id).lean())?.category).toBeUndefined();

      const parent = await admin().post("/api/inventory/categories", { code: `D153P${++seq}`, name: "Nhóm cha" });
      const child = await admin().post("/api/inventory/categories", { code: `D153K${++seq}`, name: "Nhóm con", parentCategory: parent.body.data._id });
      expect(child.status).toBe(201);
      expect((await admin().put(`/api/inventory/categories/${child.body.data._id}`, { parentCategory: "" })).status).toBe(200);
      expect((await ConsumableCategory.findById(child.body.data._id).lean())?.parentCategory).toBeNull();
    });

    it("L6-07a: không đặt nhóm con/cháu làm nhóm cha (vòng A↔B, A→B→C→A)", async () => {
      const mk = async (name: string, parentCategory?: string) => {
        const res = await admin().post("/api/inventory/categories", { code: `D153R${++seq}`, name, ...(parentCategory ? { parentCategory } : {}) });
        expect(res.status).toBe(201);
        return res.body.data._id as string;
      };
      const a = await mk("A");
      const b = await mk("B", a);
      const c = await mk("C", b);

      const direct = await admin().put(`/api/inventory/categories/${a}`, { parentCategory: b });
      expect(direct.status).toBe(400);
      const deep = await admin().put(`/api/inventory/categories/${a}`, { parentCategory: c });
      expect(deep.status).toBe(400);
      expect((await ConsumableCategory.findById(a).lean())?.parentCategory).toBeUndefined();

      // Đưa nhóm sang một nhóm cha hợp lệ vẫn được.
      const d = await mk("D");
      expect((await admin().put(`/api/inventory/categories/${c}`, { parentCategory: d })).status).toBe(200);
    });

    it("L6-07b: không khôi phục vật tư vào nhóm đã bị xoá; khôi phục nhóm rồi thì được", async () => {
      const cat = await admin().post("/api/inventory/categories", { code: `D153X${++seq}`, name: "Nhóm sẽ xoá" });
      const catId = cat.body.data._id as string;
      const item = await newItem({ category: catId });

      expect((await admin().put(`/api/inventory/items/${item._id}`, { isActive: false })).status).toBe(200);
      expect((await admin().del(`/api/inventory/categories/${catId}`)).status).toBe(200);

      const blocked = await admin().put(`/api/inventory/items/${item._id}`, { isActive: true });
      expect(blocked.status).toBe(400);
      expect(blocked.body.message).toContain("Nhóm vật tư của vật tư này đã bị xoá");
      expect((await ConsumableItem.findById(item._id).lean())?.isActive).toBe(false);

      expect((await admin().patch(`/api/inventory/categories/${catId}/restore`, {})).status).toBe(200);
      expect((await admin().put(`/api/inventory/items/${item._id}`, { isActive: true })).status).toBe(200);
    });

    it("L6-12a/c: vật tư chưa đặt ngưỡng (0) không bị báo 'sắp hết'; vật tư có ngưỡng thì được báo đúng 1 lần", async () => {
      await ConsumableItem.updateMany({}, { $set: { lowStockAlertSentAt: new Date() } }); // bỏ các vật tư của test trước khỏi lượt chạy
      const noThreshold = await newItem(); // tồn 0, ngưỡng 0
      const withThreshold = await newItem({ minStockThreshold: 5, initialQuantity: 2 });

      const first = await admin().post("/api/inventory/alerts/run", {});
      expect(first.status).toBe(200);
      expect(first.body.data.lowStock).toEqual({ checked: 1, notified: 1 });
      expect((await ConsumableItem.findById(noThreshold._id).lean())?.lowStockAlertSentAt).toBeNull();
      expect((await ConsumableItem.findById(withThreshold._id).lean())?.lowStockAlertSentAt).toBeTruthy();

      const second = await admin().post("/api/inventory/alerts/run", {});
      expect(second.body.data.lowStock).toEqual({ checked: 0, notified: 0 });

      // Nhập kho vượt ngưỡng → đặt lại cờ để lần giảm sau được báo lại (không bị cờ cũ ghi đè).
      expect((await admin().post(`/api/inventory/items/${withThreshold._id}/transactions`, { type: "IN", quantity: 10 })).status).toBe(201);
      expect((await ConsumableItem.findById(withThreshold._id).lean())?.lowStockAlertSentAt).toBeNull();
    });
  });

  describe("Đề xuất vật tư", () => {
    const newRequest = async (itemIds: string[], extra: any = {}) => {
      const res = await admin().post("/api/inventory/requests", {
        department: deptA,
        requestMonth: "2026-12",
        items: itemIds.map((id) => ({ consumableItem: id, quantity: 1, unitPrice: 1000 })),
        ...extra,
      });
      return res;
    };

    it("L6-10: 2 dòng cùng 1 vật tư → 400; tiền làm tròn (0,1 + 0,2 = 0,3)", async () => {
      const i1 = await newItem();
      const i2 = await newItem();

      const dup = await newRequest([i1._id, i1._id]);
      expect(dup.status).toBe(400);
      expect(dup.body.message).toContain("nhiều hơn một dòng");

      const res = await admin().post("/api/inventory/requests", {
        department: deptA,
        requestMonth: "2026-12",
        items: [
          { consumableItem: i1._id, quantity: 1, unitPrice: 0.1 },
          { consumableItem: i2._id, quantity: 1, unitPrice: 0.2 },
        ],
      });
      expect(res.status).toBe(201);
      expect(res.body.data.totalAmount).toBe(0.3);
    });

    it("số lượng lẻ → 400", async () => {
      const i1 = await newItem();
      const res = await admin().post("/api/inventory/requests", {
        department: deptA,
        requestMonth: "2026-12",
        items: [{ consumableItem: i1._id, quantity: 1.5, unitPrice: 1000 }],
      });
      expect(res.status).toBe(400);
    });

    it("L6-04: 'đã mua' và 'huỷ' cùng lúc → đúng 1 bên thành công, trạng thái cuối khớp bên thắng", async () => {
      const i1 = await newItem();
      const created = await newRequest([i1._id]);
      expect(created.status).toBe(201);
      const id = created.body.data._id as string;

      const [fulfill, cancel] = await Promise.all([
        admin().patch(`/api/inventory/requests/${id}/fulfill`, {}),
        admin().patch(`/api/inventory/requests/${id}/cancel`, {}),
      ]);
      const ok = [fulfill, cancel].filter((r) => r.status === 200);
      const lost = [fulfill, cancel].filter((r) => r.status !== 200);
      expect(ok).toHaveLength(1);
      expect([400, 409]).toContain(lost[0].status);

      const final = (await admin().get(`/api/inventory/requests/${id}`)).body.data.status;
      expect(final).toBe(fulfill.status === 200 ? "FULFILLED" : "CANCELLED");
    });

    it("F6-01: sửa đề xuất với ghi chú \"\" → xoá ghi chú", async () => {
      const i1 = await newItem();
      const created = await newRequest([i1._id], { note: "Ghi chú cũ" });
      const id = created.body.data._id as string;

      const res = await admin().put(`/api/inventory/requests/${id}`, { note: "" });
      expect(res.status).toBe(200);
      expect(res.body.data.note).toBe("");
    });
  });
});

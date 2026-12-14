/**
 * DEV-152 (sửa phát hiện Đợt 5 của DEV-147 — rà Tài sản) — E2E ghim các lỗi đã sửa:
 *   L5-01 cấp phát/thu hồi đồng thời  · L5-02 trạng thái sau bảo trì  · L5-03 ngày hiệu chuẩn tương lai
 *   L5-04 PUT danh mục isActive        · L5-05 xoá vĩnh viễn / khôi phục tham chiếu chết
 *   L5-06 nhập Excel (ngày, trùng serial, giá)  · L5-07 cảnh báo bảo trì thiếu mốc  · L5-08 cảnh báo thiết bị thanh lý
 *   L5-09 kế hoạch bảo trì             · L5-10 xoá trường đã nhập  · L5-11 giá trị bất hợp lý  · L5-15 bản quyền hết hạn
 */
import request from "supertest";
import ExcelJS from "exceljs";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedDepartments, seedRbac, seedUser } from "./seedTestData";
import { Asset, AssetStatus } from "../../models/assets/asset.model";
import { AssetCategory } from "../../models/assets/assetCategory.model";
import { AssetAssignmentHistory, AssetAssignmentActionType } from "../../models/assets/assetAssignmentHistory.model";
import { AssetMaintenancePlan } from "../../models/assets/assetMaintenancePlan.model";
import { MedicalDeviceProfile } from "../../models/medicalDevices/medicalDeviceProfile.model";
import { Document } from "../../models/documents/document.model";
import { SoftwareLicense } from "../../models/itDevices/softwareLicense.model";
import { startAssetMaintenanceService, resolveAssetMaintenanceService } from "../../services/assets/assetDevice/assetMaintenance.service";
import { checkMaintenanceOverdueService } from "../../services/assets/assetDevice/assetAlerts.service";
import { checkCalibrationDueService } from "../../services/assets/medicalDevice/medicalDeviceAlerts.service";
import { hardDeleteAssetCategoryService } from "../../services/assets/assetDevice/assetCategory.service";
import { assignAssetToLicenseService } from "../../services/itDevices/softwareLicense.service";
import { importAssetsExcel } from "../../services/assets/assetDevice/assetExcel.service";
import { MedicalDeviceClass } from "../../interfaces/assets/medicalDevice.interface";
import { SoftwareLicenseType } from "../../interfaces/itDevices/softwareLicense.interface";
import { ASSET_IMPORT_COLUMNS } from "../../shared/constants/excel.constants";

const PASSWORD = "Password123";

describe("E2E — Sửa phát hiện Đợt 5 (Tài sản, DEV-152)", () => {
  let app: import("express").Express;
  let token: string;
  let deptA: string;
  let deptB: string;
  let adminId: string;
  const ids: Record<string, string> = {};

  const api = () => ({
    post: (url: string, body: unknown = {}) => request(app).post(url).set("Authorization", `Bearer ${token}`).send(body as object),
    put: (url: string, body: unknown) => request(app).put(url).set("Authorization", `Bearer ${token}`).send(body as object),
    patch: (url: string, body: unknown = {}) => request(app).patch(url).set("Authorization", `Bearer ${token}`).send(body as object),
    del: (url: string) => request(app).delete(url).set("Authorization", `Bearer ${token}`),
    get: (url: string) => request(app).get(url).set("Authorization", `Bearer ${token}`),
  });

  const category = async (code: string, base: string, body: Record<string, unknown>) => {
    const res = await api().post(`${base}/categories`, { code, name: `DM ${code}`, ...body });
    expect(res.status).toBe(201);
    ids[code] = res.body.data._id;
  };
  let seq = 0;
  const newAsset = async (cat: string, base = "/api/it-assets", extra: Record<string, unknown> = {}) => {
    const res = await api().post(base, { category: ids[cat], department: deptA, name: `TS ${++seq}`, ...extra });
    expect(res.status).toBe(201);
    return res.body.data._id as string;
  };
  const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000);

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    ({ deptA, deptB } = await seedDepartments());
    const admin = await seedUser({ username: "dev152_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    adminId = admin._id.toString();
    // Người nhận cảnh báo (IT + Vật tư-TTB) — nếu không, cron cảnh báo bỏ qua toàn bộ (checked: 0).
    await seedUser({ username: "dev152_it", password: PASSWORD, fullName: "IT", roleId: roleIds.IT, departmentId: deptA });
    await seedUser({ username: "dev152_vt", password: PASSWORD, fullName: "VT", roleId: roleIds.PHONG_VAT_TU_TTB, departmentId: deptA });
    token = (await request(app).post("/api/auths/login").send({ username: "dev152_admin", password: PASSWORD })).body.data.accessToken;

    await category("IT_ROOT", "/api/it-assets", { assetType: "IT" });
    await category("IT_LEAF", "/api/it-assets", { parentCategory: ids.IT_ROOT });
    await category("MED_ROOT", "/api/medical-assets", { assetType: "MEDICAL" });
    await category("MED_LEAF", "/api/medical-assets", { parentCategory: ids.MED_ROOT });
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  describe("L5-01 — thao tác cấp phát / thu hồi đồng thời", () => {
    it("2 yêu cầu assign cùng lúc: đúng 1 thành công, chỉ 1 dòng lịch sử", async () => {
      const id = await newAsset("IT_LEAF");
      const [a, b] = await Promise.all([
        api().post(`/api/it-assets/${id}/assign`, { toDepartment: deptA }),
        api().post(`/api/it-assets/${id}/assign`, { toDepartment: deptB }),
      ]);
      const statuses = [a.status, b.status].sort();
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect([400, 409]).toContain(statuses.find((s) => s !== 200));
      expect(await AssetAssignmentHistory.countDocuments({ asset: id })).toBe(1);
    });

    it("2 yêu cầu return cùng lúc: đúng 1 thành công, chỉ 1 dòng RETURN", async () => {
      const id = await newAsset("IT_LEAF");
      expect((await api().post(`/api/it-assets/${id}/assign`, { toDepartment: deptA })).status).toBe(200);
      const [a, b] = await Promise.all([api().post(`/api/it-assets/${id}/return`, {}), api().post(`/api/it-assets/${id}/return`, {})]);
      expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
      expect(await AssetAssignmentHistory.countDocuments({ asset: id, actionType: AssetAssignmentActionType.RETURN })).toBe(1);
    });
  });

  describe("L5-02 — trạng thái sau khi sửa xong", () => {
    it("từ kho vào bảo trì rồi sửa xong → về kho (không thành 'đang sử dụng')", async () => {
      const id = await newAsset("IT_LEAF");
      await startAssetMaintenanceService(id, adminId);
      const done = await resolveAssetMaintenanceService(id, "REPAIRED", adminId);
      expect(done.status).toBe(AssetStatus.IN_STOCK);
      expect(done.statusBeforeMaintenance).toBeUndefined();
    });

    it("đang sử dụng vào bảo trì rồi sửa xong → vẫn đang sử dụng", async () => {
      const id = await newAsset("IT_LEAF");
      await api().post(`/api/it-assets/${id}/assign`, { toDepartment: deptA });
      await startAssetMaintenanceService(id, adminId);
      expect((await resolveAssetMaintenanceService(id, "REPAIRED", adminId)).status).toBe(AssetStatus.IN_USE);
    });

    it("dữ liệu cũ (đang bảo trì, chưa có trường nhớ) → đang sử dụng như trước", async () => {
      const id = await newAsset("IT_LEAF");
      await Asset.collection.updateOne({ _id: new (require("mongoose").Types.ObjectId)(id) }, { $set: { status: "UNDER_MAINTENANCE" } });
      expect((await resolveAssetMaintenanceService(id, "REPAIRED", adminId)).status).toBe(AssetStatus.IN_USE);
    });
  });

  describe("L5-03 — ngày hiệu chuẩn", () => {
    it("ngày kiểm định ở tương lai → 400; ngày hôm nay → 201", async () => {
      const id = await newAsset("MED_LEAF", "/api/medical-assets");
      expect(
        (await api().post(`/api/medical-assets/${id}/profile`, { deviceClass: "B", requiresCalibration: true, calibrationIntervalMonths: 12 })).status,
      ).toBe(201);
      const future = await api().post(`/api/medical-assets/${id}/calibration-records`, {
        calibratedAt: "2099-01-01",
        calibratedBy: "Trung tâm kiểm định",
        result: "PASS",
        nextDueDate: "2100-01-01",
      });
      expect(future.status).toBe(400);
      const today = await api().post(`/api/medical-assets/${id}/calibration-records`, {
        calibratedAt: new Date().toISOString().slice(0, 10),
        calibratedBy: "Trung tâm kiểm định",
        result: "PASS",
        nextDueDate: daysFromNow(365).toISOString().slice(0, 10),
      });
      expect(today.status).toBe(201);
    });
  });

  describe("L5-04 / L5-05 — danh mục", () => {
    it("PUT danh mục kèm isActive:false không làm ẩn danh mục còn tài sản", async () => {
      await category("C_ACTIVE", "/api/it-assets", { parentCategory: ids.IT_ROOT });
      await newAsset("C_ACTIVE");
      const res = await api().put(`/api/it-assets/categories/${ids.C_ACTIVE}`, { name: "Đổi tên", isActive: false });
      expect(res.status).toBe(200);
      const stored = await AssetCategory.findById(ids.C_ACTIVE);
      expect(stored!.isActive).toBe(true);
      expect(stored!.name).toBe("Đổi tên");
    });

    it("xoá vĩnh viễn danh mục còn tài sản đã xoá mềm → 400; khôi phục tài sản vào danh mục đã xoá → 400", async () => {
      await category("C_GONE", "/api/it-assets", { parentCategory: ids.IT_ROOT });
      const assetId = await newAsset("C_GONE");
      expect((await api().del(`/api/it-assets/${assetId}`)).status).toBe(200);
      expect((await api().del(`/api/it-assets/categories/${ids.C_GONE}`)).status).toBe(200);

      const hard = await api().del(`/api/it-assets/categories/${ids.C_GONE}/permanent`);
      expect(hard.status).toBe(400);
      expect(String(hard.body.message)).toContain("vẫn còn tài sản");
      expect(await AssetCategory.exists({ _id: ids.C_GONE })).toBeTruthy();

      const restore = await api().patch(`/api/it-assets/${assetId}/restore`);
      expect(restore.status).toBe(400);
      expect(String(restore.body.message)).toContain("danh mục");
      expect((await Asset.findById(assetId))!.isActive).toBe(false);
    });

    it("xoá vĩnh viễn danh mục còn danh mục con (đã xoá mềm) → 400", async () => {
      await category("C_PARENT", "/api/it-assets", { parentCategory: ids.IT_ROOT });
      await category("C_CHILD", "/api/it-assets", { parentCategory: ids.C_PARENT });
      expect((await api().del(`/api/it-assets/categories/${ids.C_CHILD}`)).status).toBe(200);
      expect((await api().del(`/api/it-assets/categories/${ids.C_PARENT}`)).status).toBe(200);
      await expect(hardDeleteAssetCategoryService(ids.C_PARENT)).rejects.toMatchObject({ status: 400 });
    });

    it("xoá vĩnh viễn tài sản còn tài liệu liên kết / kế hoạch bảo trì → 400", async () => {
      const withDoc = await newAsset("IT_LEAF");
      await Document.collection.insertOne({ relatedAsset: new (require("mongoose").Types.ObjectId)(withDoc), isActive: true });
      await api().del(`/api/it-assets/${withDoc}`);
      const r1 = await api().del(`/api/it-assets/${withDoc}/permanent`);
      expect(r1.status).toBe(400);
      expect(String(r1.body.message)).toContain("tài liệu");

      const withPlan = await newAsset("IT_LEAF");
      expect((await api().post(`/api/it-assets/maintenance-plans/asset/${withPlan}`, { title: "Vệ sinh", scheduledDate: daysFromNow(10).toISOString() })).status).toBe(201);
      await api().del(`/api/it-assets/${withPlan}`);
      const r2 = await api().del(`/api/it-assets/${withPlan}/permanent`);
      expect(r2.status).toBe(400);
      expect(String(r2.body.message)).toContain("kế hoạch bảo trì");

      const clean = await newAsset("IT_LEAF");
      await api().del(`/api/it-assets/${clean}`);
      expect((await api().del(`/api/it-assets/${clean}/permanent`)).status).toBe(200);
    });
  });

  describe("L5-06 — nhập Excel", () => {
    const buildSheet = async (rows: any[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Assets");
      ws.addRow(ASSET_IMPORT_COLUMNS.map((c) => c.header));
      rows.forEach((r) => ws.addRow(r));
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const row = (over: Record<number, any>) => {
      const r: any[] = ["", "IT_LEAF", "Máy nhập", "KHOA-A", "", "", "", "", "", "", "", ""];
      Object.entries(over).forEach(([k, v]) => (r[Number(k) - 1] = v));
      return r;
    };

    it("ô ngày kiểu số, chuỗi d/m/yyyy → cùng 00:00Z của ngày đó; mã tài sản đúng năm", async () => {
      // 45658 = 01/01/2025
      const buf = await buildSheet([row({ 5: "SN-A", 9: 45658 }), row({ 5: "SN-B", 9: "5/9/2026", 11: "05/09/2027" })]);
      const result = await importAssetsExcel(buf, adminId, { assetType: "IT" as any });
      expect(result.errors).toEqual([]);
      expect(result.created).toBe(2);
      const a = await Asset.findOne({ serialNumber: "SN-A" });
      const b = await Asset.findOne({ serialNumber: "SN-B" });
      expect(a!.purchaseDate!.toISOString()).toBe("2025-01-01T00:00:00.000Z");
      expect(a!.assetCode).toContain("2025");
      expect(b!.purchaseDate!.toISOString()).toBe("2026-09-05T00:00:00.000Z");
      expect(b!.warrantyExpiredAt!.toISOString()).toBe("2027-09-05T00:00:00.000Z");
    });

    it("nhập lại cùng file: dòng trùng serial bị báo lỗi, không tạo thêm; serial lặp trong file cũng vậy", async () => {
      const buf = await buildSheet([row({ 5: "SN-DUP" }), row({ 5: "SN-DUP" })]);
      const first = await importAssetsExcel(buf, adminId, { assetType: "IT" as any });
      expect(first.created).toBe(1);
      expect(first.errors).toHaveLength(1);
      expect(first.errors[0].message).toContain("bị lặp trong file");
      const second = await importAssetsExcel(buf, adminId, { assetType: "IT" as any });
      expect(second.created).toBe(0);
      expect(second.errors).toHaveLength(2);
      expect(second.errors[0].message).toContain("đã có ở tài sản");
      expect(await Asset.countDocuments({ serialNumber: "SN-DUP" })).toBe(1);
    });

    it("giá sai / hạn bảo hành trước ngày mua → lỗi dòng bằng tiếng Việt, không lộ chữ Mongoose, không tốn số mã", async () => {
      const before = await Asset.countDocuments({});
      const buf = await buildSheet([
        row({ 5: "SN-P1", 10: "14.500.000" }),
        row({ 5: "SN-P2", 10: -5 }),
        row({ 5: "SN-P3", 9: "10/10/2024", 11: "01/01/2024" }),
      ]);
      const result = await importAssetsExcel(buf, adminId, { assetType: "IT" as any });
      expect(result.created).toBe(0);
      expect(result.errors).toHaveLength(3);
      for (const e of result.errors) {
        expect(e.message).not.toMatch(/validation failed|Cast to/i);
      }
      expect(result.errors[0].message).toContain("Giá mua");
      expect(result.errors[2].message).toContain("Hạn bảo hành");
      expect(await Asset.countDocuments({})).toBe(before);
    });
  });

  describe("L5-07 / L5-08 — cảnh báo", () => {
    it("tài sản đang bảo trì quá hạn nhưng thiếu maintenanceStartedAt → vẫn được cảnh báo (dùng updatedAt)", async () => {
      const id = await newAsset("IT_LEAF");
      const old = new Date(Date.now() - 400 * 86_400_000);
      await Asset.collection.updateOne(
        { _id: new (require("mongoose").Types.ObjectId)(id) },
        { $set: { status: "UNDER_MAINTENANCE", updatedAt: old }, $unset: { maintenanceStartedAt: "" } },
      );
      const res = await checkMaintenanceOverdueService();
      expect(res.checked).toBeGreaterThanOrEqual(1);
      expect(res.notified).toBeGreaterThanOrEqual(1);
    });

    it("thiết bị y tế đã thanh lý quá hạn hiệu chuẩn → không gửi cảnh báo", async () => {
      const id = await newAsset("MED_LEAF", "/api/medical-assets");
      await MedicalDeviceProfile.create({
        asset: id,
        deviceClass: MedicalDeviceClass.B,
        requiresCalibration: true,
        calibrationIntervalMonths: 12,
        nextCalibrationDueDate: daysFromNow(-5),
      });
      await Asset.updateOne({ _id: id }, { $set: { status: AssetStatus.DISPOSED } });
      const res = await checkCalibrationDueService();
      expect(res.notified).toBe(0);
      expect((await MedicalDeviceProfile.findOne({ asset: id }))!.calibrationAlertSentAt ?? null).toBeNull();
    });
  });

  describe("L5-09 — kế hoạch bảo trì", () => {
    it("kế hoạch hẹn ĐÚNG HÔM NAY (giờ VN) chưa bị đánh dấu quá hạn; hẹn hôm qua thì có", async () => {
      const id = await newAsset("IT_LEAF");
      const vn = new Date(Date.now() + 7 * 3600_000);
      const todayStr = vn.toISOString().slice(0, 10);
      const yesterdayStr = new Date(vn.getTime() - 86_400_000).toISOString().slice(0, 10);
      const today = await api().post(`/api/it-assets/maintenance-plans/asset/${id}`, { title: "Hôm nay", scheduledDate: todayStr });
      expect(today.status).toBe(201);
      expect(today.body.data.isOverdue).toBe(false);
      const past = await api().post(`/api/it-assets/maintenance-plans/asset/${id}`, { title: "Hôm qua", scheduledDate: yesterdayStr });
      expect(past.body.data.isOverdue).toBe(true);
    });

    it("hoàn tất và huỷ cùng lúc: một bên thắng, kế hoạch chỉ có một mốc thời gian", async () => {
      const id = await newAsset("IT_LEAF");
      const plan = await api().post(`/api/it-assets/maintenance-plans/asset/${id}`, { title: "Đua", scheduledDate: daysFromNow(3).toISOString() });
      const pid = plan.body.data._id;
      const [a, b] = await Promise.all([
        api().patch(`/api/it-assets/maintenance-plans/${pid}/complete`, {}),
        api().patch(`/api/it-assets/maintenance-plans/${pid}/cancel`, {}),
      ]);
      expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
      const stored = await AssetMaintenancePlan.findById(pid);
      expect([stored!.completedAt, stored!.cancelledAt].filter(Boolean)).toHaveLength(1);
    });

    it("không lên kế hoạch cho tài sản đã thanh lý → 400", async () => {
      const id = await newAsset("IT_LEAF");
      await Asset.updateOne({ _id: id }, { $set: { status: AssetStatus.DISPOSED } });
      const res = await api().post(`/api/it-assets/maintenance-plans/asset/${id}`, { title: "x", scheduledDate: daysFromNow(3).toISOString() });
      expect(res.status).toBe(400);
    });
  });

  describe("L5-10 — xoá giá trị đã nhập", () => {
    it("PUT tài sản với \"\" / null xoá serial, ngày mua, bảo hành, giá, vị trí", async () => {
      const id = await newAsset("IT_LEAF", "/api/it-assets", {
        serialNumber: "SN-CLEAR",
        location: "Phòng 1",
        purchaseDate: "2024-01-10",
        warrantyExpiredAt: "2026-01-10",
        purchasePrice: 1000,
        supplier: "NCC",
      });
      const res = await api().put(`/api/it-assets/${id}`, { serialNumber: "", location: null, purchaseDate: "", warrantyExpiredAt: null, purchasePrice: "", supplier: "" });
      expect(res.status).toBe(200);
      const stored = await Asset.findById(id).lean();
      for (const k of ["serialNumber", "location", "purchaseDate", "warrantyExpiredAt", "purchasePrice", "supplier"]) {
        expect((stored as any)[k]).toBeUndefined();
      }
      expect(stored!.name).toBeTruthy();
    });

    it("hồ sơ y tế: registrationNumber / licenseExpiredAt xoá được bằng \"\"", async () => {
      const id = await newAsset("MED_LEAF", "/api/medical-assets");
      await api().post(`/api/medical-assets/${id}/profile`, { deviceClass: "A", registrationNumber: "SDK-1", licenseExpiredAt: "2030-01-01" });
      const res = await api().put(`/api/medical-assets/${id}/profile`, { registrationNumber: "", licenseExpiredAt: "" });
      expect(res.status).toBe(200);
      const stored = await MedicalDeviceProfile.findOne({ asset: id }).lean();
      expect((stored as any).registrationNumber).toBeUndefined();
      expect((stored as any).licenseExpiredAt).toBeUndefined();
    });
  });

  describe("L5-11 — giá trị bất hợp lý", () => {
    it("hạn bảo hành trước ngày mua / giá quá lớn / ngày mua tương lai → 400 (tạo và sửa)", async () => {
      const base = { category: ids.IT_LEAF, department: deptA, name: "Sai" };
      expect((await api().post("/api/it-assets", { ...base, purchaseDate: "2026-01-01", warrantyExpiredAt: "2019-01-01" })).status).toBe(400);
      expect((await api().post("/api/it-assets", { ...base, purchasePrice: 99_999_999_999_999 })).status).toBe(400);
      expect((await api().post("/api/it-assets", { ...base, purchaseDate: "2099-01-01" })).status).toBe(400);

      const id = await newAsset("IT_LEAF", "/api/it-assets", { purchaseDate: "2024-05-01" });
      const bad = await api().put(`/api/it-assets/${id}`, { warrantyExpiredAt: "2020-01-01" });
      expect(bad.status).toBe(400);
      expect(String(bad.body.message)).toContain("Hạn bảo hành");
      expect((await api().put(`/api/it-assets/${id}`, { warrantyExpiredAt: "2027-05-01" })).status).toBe(200);
    });

    it("chứng chỉ vận hành cấp cho danh mục nhóm → 400", async () => {
      const res = await api().post("/api/medical-assets/operator-certificates", {
        user: adminId,
        deviceCategory: ids.MED_ROOT,
        issuedAt: "2024-01-01",
        expiresAt: "2030-01-01",
      });
      expect(res.status).toBe(400);
      expect(String(res.body.message)).toContain("cấp cuối");
    });
  });

  describe("L5-15 — bản quyền hết hạn", () => {
    it("không gán thêm máy vào bản quyền đã hết hạn; bản quyền còn hạn / vĩnh viễn vẫn gán được", async () => {
      const id = await newAsset("IT_LEAF");
      const expired = await SoftwareLicense.create({ softwareName: "Hết hạn", licenseType: SoftwareLicenseType.SUBSCRIPTION, totalSeats: 5, expiresAt: daysFromNow(-3) });
      await expect(assignAssetToLicenseService(expired._id, id, adminId)).rejects.toMatchObject({ status: 400 });
      const valid = await SoftwareLicense.create({ softwareName: "Còn hạn", licenseType: SoftwareLicenseType.SUBSCRIPTION, totalSeats: 5, expiresAt: daysFromNow(30) });
      await expect(assignAssetToLicenseService(valid._id, id, adminId)).resolves.toBeTruthy();
      const forever = await SoftwareLicense.create({ softwareName: "Vĩnh viễn", licenseType: SoftwareLicenseType.PERPETUAL, totalSeats: 5 });
      await expect(assignAssetToLicenseService(forever._id, id, adminId)).resolves.toBeTruthy();
    });
  });
});

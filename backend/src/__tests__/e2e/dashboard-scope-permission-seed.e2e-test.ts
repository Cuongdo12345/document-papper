/**
 * DEV-154 (L7-01) — E2E (MongoDB in-memory): seed quyền `DASHBOARD_VIEW_ALL_DEPARTMENTS` vào catalog và gán cho ADMIN, BAN_GIAM_DOC,
 * PHONG_VAT_TU_TTB. Xem trước không ghi; --apply tạo catalog + gán; chạy lại không đổi; chỉ cộng thêm, không đụng role khác.
 */
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac } from "./seedTestData";
import { Role } from "../../models/rbac/role.model";
import { Permission } from "../../models/rbac/permission.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { seedDashboardScopePermission } from "../../services/rbac/dashboardScopePermissionsSeed";

describe("E2E — DEV-154: seed quyền DASHBOARD_VIEW_ALL_DEPARTMENTS", () => {
  beforeAll(async () => {
    await startE2EDatabase();
    await seedRbac();
  }, 60_000);
  afterAll(async () => {
    await stopE2EDatabase();
  });

  const roleHas = async (roleName: string) => {
    const role = await Role.findOne({ name: roleName }).lean();
    const perm = await Permission.findOne({ name: PERMISSIONS.DASHBOARD_VIEW_ALL_DEPARTMENTS }).select("_id").lean();
    return !!perm && role!.permissions.some((p) => String(p) === String(perm._id));
  };

  it("code map gán đúng 3 nhóm; role khác (IT, TRUONG_KHOA…) không có", async () => {
    expect(await roleHas("ADMIN")).toBe(true);
    expect(await roleHas("BAN_GIAM_DOC")).toBe(true);
    expect(await roleHas("PHONG_VAT_TU_TTB")).toBe(true);
    for (const r of ["IT", "TRUONG_KHOA", "DIEU_DUONG_TRUONG", "USER"]) expect(await roleHas(r)).toBe(false);
  });

  it("DB dev trước khi seed (catalog thiếu quyền): xem trước không ghi; --apply tạo catalog + gán 3 role; role khác không đổi", async () => {
    const perm = (await Permission.findOne({ name: PERMISSIONS.DASHBOARD_VIEW_ALL_DEPARTMENTS }).lean())!;
    await Role.updateMany({}, { $pull: { permissions: perm._id } });
    await Permission.deleteOne({ _id: perm._id });

    const preview = await seedDashboardScopePermission({ apply: false });
    expect(preview.catalogCreated).toBe(true);
    expect(await Permission.exists({ name: PERMISSIONS.DASHBOARD_VIEW_ALL_DEPARTMENTS })).toBeNull(); // chưa ghi

    const applied = await seedDashboardScopePermission({ apply: true });
    expect(applied.catalogCreated).toBe(true);
    expect(applied.rolesAdded.sort()).toEqual(["ADMIN", "BAN_GIAM_DOC", "PHONG_VAT_TU_TTB"]);
    expect(applied.rolesMissing).toEqual([]);

    for (const r of ["ADMIN", "BAN_GIAM_DOC", "PHONG_VAT_TU_TTB"]) expect(await roleHas(r)).toBe(true);
    for (const r of ["IT", "TRUONG_KHOA", "DIEU_DUONG_TRUONG", "USER"]) expect(await roleHas(r)).toBe(false);
  });

  it("chạy lại không đổi gì; thiếu role → báo bỏ qua", async () => {
    const again = await seedDashboardScopePermission({ apply: true });
    expect(again.catalogCreated).toBe(false);
    expect(again.rolesAdded).toEqual([]);

    await Role.deleteOne({ name: "BAN_GIAM_DOC" });
    const missing = await seedDashboardScopePermission({ apply: false });
    expect(missing.rolesMissing).toEqual(["BAN_GIAM_DOC"]);
  });
});

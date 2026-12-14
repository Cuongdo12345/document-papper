/**
 * DEV-150 (L3-04) — E2E (MongoDB in-memory): seed gán quyền nhập/xuất Excel giấy tờ cho role IT.
 * Chạy lại không đổi; chỉ cộng thêm (không xoá quyền khác); không gán EXCEL_DEPARTMENT_SYNC; xem trước không ghi.
 */
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac } from "./seedTestData";
import { Role } from "../../models/rbac/role.model";
import { Permission } from "../../models/rbac/permission.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { IT_EXCEL_PERMISSIONS, seedItExcelPermissions } from "../../services/rbac/itExcelPermissionsSeed";

describe("E2E — DEV-150: seed quyền Excel giấy tờ cho role IT", () => {
  beforeAll(async () => {
    await startE2EDatabase();
    await seedRbac();
  }, 60_000);
  afterAll(async () => {
    await stopE2EDatabase();
  });

  const itPermissionNames = async () => {
    const role = await Role.findOne({ name: "IT" }).lean();
    const perms = await Permission.find({ _id: { $in: role!.permissions } }).select("name").lean();
    return perms.map((p) => p.name);
  };

  it("DB giống thực tế dev: IT thiếu 4 quyền → xem trước không ghi; --apply thêm đúng 4 quyền, giữ nguyên quyền khác, không thêm EXCEL_DEPARTMENT_SYNC", async () => {
    // Dựng trạng thái DB dev: gỡ các quyền Excel khỏi IT.
    const excelIds = (await Permission.find({ name: { $regex: /EXCEL/ } }).select("_id").lean()).map((p) => String(p._id));
    const role = (await Role.findOne({ name: "IT" }))!;
    role.permissions = role.permissions.filter((p) => !excelIds.includes(String(p))) as any;
    await role.save();
    const before = await itPermissionNames();
    for (const n of IT_EXCEL_PERMISSIONS) expect(before).not.toContain(n);

    const preview = await seedItExcelPermissions({ apply: false });
    expect(preview).toMatchObject({ roleFound: true, missingFromCatalog: [] });
    expect([...preview.added].sort()).toEqual([...IT_EXCEL_PERMISSIONS].sort());
    expect(await itPermissionNames()).toHaveLength(before.length); // chưa ghi

    const applied = await seedItExcelPermissions({ apply: true });
    expect(applied.added).toHaveLength(4);
    const after = await itPermissionNames();
    expect(after).toHaveLength(before.length + 4);
    for (const n of before) expect(after).toContain(n); // không mất quyền nào
    for (const n of IT_EXCEL_PERMISSIONS) expect(after).toContain(n);
    expect(after).not.toContain(PERMISSIONS.EXCEL_DEPARTMENT_SYNC);
  });

  it("chạy lại không đổi gì", async () => {
    const again = await seedItExcelPermissions({ apply: true });
    expect(again.added).toEqual([]);
  });

  it("DB không có role IT → bỏ qua, không lỗi", async () => {
    await Role.deleteOne({ name: "IT" });
    expect(await seedItExcelPermissions({ apply: true })).toMatchObject({ roleFound: false, added: [] });
  });
});

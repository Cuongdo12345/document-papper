/**
 * DEV-153 (L6-01) — E2E (MongoDB in-memory): seed bổ sung quyền vật tư/NCC/hợp đồng cho PHONG_VAT_TU_TTB và IT theo `rolePermission.map.ts`.
 * Xem trước không ghi; --apply chỉ CỘNG THÊM (không xoá quyền khác, không đụng quyền ngoài 3 nhóm); chạy lại không đổi; thiếu role → bỏ qua.
 */
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac } from "./seedTestData";
import { Role } from "../../models/rbac/role.model";
import { Permission } from "../../models/rbac/permission.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { expectedVatTuNccPermissions, seedVatTuNccPermissions } from "../../services/rbac/vatTuNccPermissionsSeed";

describe("E2E — DEV-153: seed quyền vật tư/NCC/hợp đồng cho PHONG_VAT_TU_TTB và IT", () => {
  beforeAll(async () => {
    await startE2EDatabase();
    await seedRbac();
  }, 60_000);
  afterAll(async () => {
    await stopE2EDatabase();
  });

  const permissionNames = async (roleName: string) => {
    const role = await Role.findOne({ name: roleName }).lean();
    const perms = await Permission.find({ _id: { $in: role!.permissions } }).select("name").lean();
    return perms.map((p) => p.name);
  };

  it("DB giống thực tế dev: role chỉ có 4 quyền đề xuất → xem trước không ghi; --apply thêm đủ, giữ nguyên quyền khác", async () => {
    // Dựng trạng thái DB dev: PHONG_VAT_TU_TTB chỉ còn quyền đề xuất vật tư trong 3 nhóm (các nhóm khác giữ nguyên).
    const keep = new Set<string>([
      PERMISSIONS.CONSUMABLE_REQUEST_VIEW,
      PERMISSIONS.CONSUMABLE_REQUEST_CREATE,
      PERMISSIONS.CONSUMABLE_REQUEST_UPDATE,
      PERMISSIONS.CONSUMABLE_REQUEST_FULFILL,
    ]);
    const role = (await Role.findOne({ name: "PHONG_VAT_TU_TTB" }))!;
    const all = await Permission.find({ _id: { $in: role.permissions } }).select("name").lean();
    role.permissions = all
      .filter((p) => !/^(CONSUMABLE_|VENDOR_|CONTRACT_)/.test(p.name) || keep.has(p.name))
      .map((p) => p._id) as any;
    await role.save();
    const before = await permissionNames("PHONG_VAT_TU_TTB");
    expect(before.filter((n) => /^(CONSUMABLE_|VENDOR_|CONTRACT_)/.test(n)).sort()).toEqual([...keep].sort());

    const preview = await seedVatTuNccPermissions({ apply: false });
    const previewRole = preview.roles.find((r) => r.role === "PHONG_VAT_TU_TTB")!;
    expect(previewRole.roleFound).toBe(true);
    expect(previewRole.missingFromCatalog).toEqual([]);
    expect(previewRole.added).toEqual(expect.arrayContaining([PERMISSIONS.CONSUMABLE_VIEW, PERMISSIONS.VENDOR_VIEW, PERMISSIONS.CONTRACT_VIEW, PERMISSIONS.CONTRACT_UPDATE]));
    expect(await permissionNames("PHONG_VAT_TU_TTB")).toHaveLength(before.length); // chưa ghi

    const applied = await seedVatTuNccPermissions({ apply: true });
    const appliedRole = applied.roles.find((r) => r.role === "PHONG_VAT_TU_TTB")!;
    expect(appliedRole.added.length).toBe(previewRole.added.length);

    const after = await permissionNames("PHONG_VAT_TU_TTB");
    expect(after).toHaveLength(before.length + previewRole.added.length);
    for (const n of before) expect(after).toContain(n); // không mất quyền nào
    for (const n of expectedVatTuNccPermissions("PHONG_VAT_TU_TTB")) expect(after).toContain(n);
    // Không cộng quyền ngoài 3 nhóm.
    expect(after.filter((n) => !before.includes(n)).every((n) => /^(CONSUMABLE_|VENDOR_|CONTRACT_)/.test(n))).toBe(true);
  });

  it("chạy lại không đổi gì", async () => {
    const again = await seedVatTuNccPermissions({ apply: true });
    for (const r of again.roles) expect(r.added).toEqual([]);
  });

  it("`only`: chỉ xử lý role được chọn, role còn lại không bị đụng tới (kể cả khi --apply)", async () => {
    const contractView = (await Permission.findOne({ name: PERMISSIONS.CONTRACT_VIEW }).select("_id").lean())!;
    const it = (await Role.findOne({ name: "IT" }))!;
    it.permissions = it.permissions.filter((p) => String(p) !== String(contractView._id)) as any;
    await it.save();
    const before = await permissionNames("IT");
    expect(before).not.toContain(PERMISSIONS.CONTRACT_VIEW);

    const report = await seedVatTuNccPermissions({ apply: true, only: ["PHONG_VAT_TU_TTB"] });
    expect(report.roles.map((r) => r.role)).toEqual(["PHONG_VAT_TU_TTB"]);
    expect(await permissionNames("IT")).toHaveLength(before.length); // IT không đổi

    const both = await seedVatTuNccPermissions({ apply: true }); // không `only` → như cũ, cả hai role
    expect(both.roles.map((r) => r.role)).toEqual(["PHONG_VAT_TU_TTB", "IT"]);
    expect(await permissionNames("IT")).toContain(PERMISSIONS.CONTRACT_VIEW);
  });

  it("DB không có role IT → bỏ qua role đó, không lỗi", async () => {
    await Role.deleteOne({ name: "IT" });
    const report = await seedVatTuNccPermissions({ apply: true });
    expect(report.roles.find((r) => r.role === "IT")).toMatchObject({ roleFound: false, added: [] });
  });
});

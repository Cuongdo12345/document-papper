// services/rbac/vatTuNccPermissionsSeed.ts
//
// DEV-153 (L6-01): `rolePermission.map.ts` cho role PHONG_VAT_TU_TTB và IT đủ quyền vật tư tiêu hao / nhà cung cấp / hợp đồng, và cron cảnh báo
// (tồn kho thấp 08:15, hợp đồng sắp hết hạn 08:20) gửi tới đúng role PHONG_VAT_TU_TTB — nhưng map chỉ có tác dụng khi chạy seed-rbac, còn DB dev
// có role PHONG_VAT_TU_TTB chỉ 4 quyền đề xuất vật tư (người nhận cảnh báo không mở được trang vật tư/NCC/hợp đồng) và IT thiếu một số quyền.
//
// Script chỉ CỘNG THÊM quyền còn thiếu so với map (không xoá/ghi đè quyền nào), mặc định chỉ XEM TRƯỚC. Việc có cấp lại hay không là quyết định
// của người quản trị: nếu quyền đã được gỡ CHỦ Ý ở trang "Phân quyền" thì đừng chạy --apply (và nên đổi role nhận cảnh báo).

import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { ROLE_PERMISSIONS } from "../../shared/constants/rolePermission.map";
import { assignPermissionsToRoleService } from "./rbac.service";

export const VAT_TU_NCC_ROLES = ["PHONG_VAT_TU_TTB", "IT"];
const VAT_TU_NCC_PREFIXES = ["CONSUMABLE_", "VENDOR_", "CONTRACT_"];

/** Quyền vật tư/NCC/hợp đồng mà `rolePermission.map.ts` gán cho role (không phải toàn bộ quyền của role). */
export const expectedVatTuNccPermissions = (roleName: string): string[] =>
  (ROLE_PERMISSIONS[roleName] ?? []).filter((p) => VAT_TU_NCC_PREFIXES.some((prefix) => p.startsWith(prefix)));

export interface VatTuNccSeedRoleReport {
  role: string;
  roleFound: boolean;
  /** Quyền không có trong Permission catalog của DB (không tự tạo — chạy seed-rbac trước). */
  missingFromCatalog: string[];
  added: string[];
}

export interface VatTuNccSeedReport {
  apply: boolean;
  roles: VatTuNccSeedRoleReport[];
}

export async function seedVatTuNccPermissions(options: { apply: boolean; only?: string[] }): Promise<VatTuNccSeedReport> {
  const { apply, only } = options;
  const roles: VatTuNccSeedRoleReport[] = [];

  // `only` (tuỳ chọn): chỉ xử lý các role này (phải thuộc VAT_TU_NCC_ROLES); bỏ trống = cả hai role như trước.
  for (const roleName of VAT_TU_NCC_ROLES.filter((r) => !only?.length || only.includes(r))) {
    const role = await Role.findOne({ name: roleName });
    if (!role) {
      roles.push({ role: roleName, roleFound: false, missingFromCatalog: [], added: [] });
      continue;
    }

    const expected = expectedVatTuNccPermissions(roleName);
    const catalog = await Permission.find({ name: { $in: expected } }).select("_id name").lean();
    const byName = new Map(catalog.map((p) => [p.name, String(p._id)]));
    const missingFromCatalog = expected.filter((n) => !byName.has(n));

    const have = new Set(role.permissions.map((p) => String(p)));
    const toAdd = expected.filter((n) => byName.has(n) && !have.has(byName.get(n)!));

    if (apply && toAdd.length > 0) {
      // Qua service chuẩn: xoá cache quyền và thông báo user của role như luồng "Phân quyền".
      await assignPermissionsToRoleService(role._id, [...have, ...toAdd.map((n) => byName.get(n)!)]);
    }
    roles.push({ role: roleName, roleFound: true, missingFromCatalog, added: toAdd });
  }

  return { apply, roles };
}

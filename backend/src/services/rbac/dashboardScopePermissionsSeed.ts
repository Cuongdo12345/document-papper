// services/rbac/dashboardScopePermissionsSeed.ts
//
// DEV-154 (L7-01, user chốt 2026-12-14): đưa quyền `DASHBOARD_VIEW_ALL_DEPARTMENTS` vào Permission catalog của DB và gán cho ADMIN,
// BAN_GIAM_DOC, PHONG_VAT_TU_TTB. Catalog trong DB là nguồn sự thật riêng với `permission.constant.ts` — code xong mà DB thiếu quyền
// thì không gán được qua UI "Phân quyền" (đã xảy ra ở DEV-068/077/126).
//
// An toàn chạy nhiều lần, mặc định chỉ XEM TRƯỚC (`apply: false`). Chỉ cộng thêm, không xoá/ghi đè quyền nào của role.

import { Types } from "mongoose";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { assignPermissionsToRoleService } from "./rbac.service";

export const DASHBOARD_SCOPE_PERMISSION_META = {
  name: PERMISSIONS.DASHBOARD_VIEW_ALL_DEPARTMENTS,
  resource: "DASHBOARD",
  action: "VIEW_ALL_DEPARTMENTS",
  description: "Xem dashboard của khoa/phòng khác và danh sách đề xuất trễ hạn duyệt của mọi khoa",
};

export const DASHBOARD_SCOPE_ROLES = ["ADMIN", "BAN_GIAM_DOC", "PHONG_VAT_TU_TTB"] as const;

export interface DashboardScopeSeedReport {
  apply: boolean;
  catalogCreated: boolean;
  /** Role không tồn tại trong DB (bỏ qua). */
  rolesMissing: string[];
  /** Role được (sẽ) thêm quyền. */
  rolesAdded: string[];
}

export async function seedDashboardScopePermission(options: { apply: boolean }): Promise<DashboardScopeSeedReport> {
  const { apply } = options;
  let id = (await Permission.findOne({ name: DASHBOARD_SCOPE_PERMISSION_META.name }).select("_id").lean())?._id as Types.ObjectId | undefined;
  const catalogCreated = !id;
  if (!id && apply) id = (await Permission.create(DASHBOARD_SCOPE_PERMISSION_META))._id as Types.ObjectId;

  const rolesMissing: string[] = [];
  const rolesAdded: string[] = [];
  for (const roleName of DASHBOARD_SCOPE_ROLES) {
    const role = await Role.findOne({ name: roleName });
    if (!role) {
      rolesMissing.push(roleName);
      continue;
    }
    if (id && role.permissions.some((p) => String(p) === String(id))) continue;
    rolesAdded.push(roleName);
    if (apply && id) {
      // Qua service chuẩn: xoá cache quyền và thông báo user của role như luồng "Phân quyền".
      await assignPermissionsToRoleService(role._id, [...role.permissions.map((p) => String(p)), String(id)]);
    }
  }
  return { apply, catalogCreated, rolesMissing, rolesAdded };
}

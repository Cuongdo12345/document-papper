// services/rbac/itExcelPermissionsSeed.ts
//
// DEV-150 (L3-04, user chốt 2026-12-13): nhập/xuất Excel giấy tờ dành cho ADMIN và role IT. `rolePermission.map.ts` đã gán cho IT từ trước,
// nhưng DB dev đang có role IT KHÔNG có các quyền này (map chỉ có tác dụng khi chạy seed-rbac) nên phải bổ sung vào DB.
//
// Chỉ gán 4 quyền dùng cho giấy tờ: xuất, file mẫu, nhập, lịch sử nhập. KHÔNG gán `EXCEL_DEPARTMENT_SYNC` (tạo khoa/phòng hàng loạt):
// user chỉ nói "nhập xuất Excel", nên quyền tạo khoa vẫn để user quyết định riêng qua trang "Phân quyền".
// An toàn chạy nhiều lần, mặc định chỉ XEM TRƯỚC; chỉ cộng thêm, không xoá/ghi đè quyền nào của role.

import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { assignPermissionsToRoleService } from "./rbac.service";

export const IT_EXCEL_PERMISSIONS = [
  PERMISSIONS.DOCUMENT_EXCEL_EXPORT,
  PERMISSIONS.DOCUMENT_EXCEL_TEMPLATE,
  PERMISSIONS.DOCUMENT_EXCEL_IMPORT,
  PERMISSIONS.DOCUMENT_EXCEL_HISTORY,
];

export interface ItExcelSeedReport {
  apply: boolean;
  roleFound: boolean;
  /** Quyền không có trong Permission catalog của DB (không tự tạo — chạy seed-rbac trước). */
  missingFromCatalog: string[];
  added: string[];
}

export async function seedItExcelPermissions(options: { apply: boolean }): Promise<ItExcelSeedReport> {
  const { apply } = options;
  const role = await Role.findOne({ name: "IT" });
  if (!role) return { apply, roleFound: false, missingFromCatalog: [], added: [] };

  const catalog = await Permission.find({ name: { $in: IT_EXCEL_PERMISSIONS } }).select("_id name").lean();
  const byName = new Map(catalog.map((p) => [p.name, String(p._id)]));
  const missingFromCatalog = IT_EXCEL_PERMISSIONS.filter((n) => !byName.has(n));

  const have = new Set(role.permissions.map((p) => String(p)));
  const toAdd = IT_EXCEL_PERMISSIONS.filter((n) => byName.has(n) && !have.has(byName.get(n)!));

  if (apply && toAdd.length > 0) {
    // Qua service chuẩn: xoá cache quyền và thông báo user của role như luồng "Phân quyền".
    await assignPermissionsToRoleService(role._id, [...have, ...toAdd.map((n) => byName.get(n)!)]);
  }
  return { apply, roleFound: true, missingFromCatalog, added: toAdd };
}

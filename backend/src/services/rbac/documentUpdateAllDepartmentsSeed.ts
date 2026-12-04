// services/rbac/documentUpdateAllDepartmentsSeed.ts
//
// DEV-126 (2026-12-03): đưa quyền mới `DOCUMENT_UPDATE_ALL_DEPARTMENTS` vào Permission catalog của
// DB và gán cho ADMIN. Lý do cần: catalog trong DB là nguồn sự thật riêng với `permission.constant.ts`
// — code xong mà DB thiếu quyền thì không gán được qua UI "Phân quyền" (đã xảy ra ở DEV-068/077).
//
// An toàn chạy nhiều lần, mặc định chỉ XEM TRƯỚC (`apply: false`). Chỉ cộng thêm, không xoá/ghi đè
// quyền nào. KHÔNG gán cho role nào ngoài ADMIN — user tự gán qua UI "Phân quyền" (cùng cách
// DEV-092 làm với `DOCUMENT_CREATE_ALL_DEPARTMENTS`).

import { Types } from "mongoose";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { assignPermissionsToRoleService } from "./rbac.service";

export const DOCUMENT_UPDATE_ALL_DEPARTMENTS_META = {
  name: PERMISSIONS.DOCUMENT_UPDATE_ALL_DEPARTMENTS,
  resource: "DOCUMENT",
  action: "UPDATE_ALL_DEPARTMENTS",
  description: "Sửa tài liệu của khoa/phòng khác khoa của mình",
};

export interface DocumentUpdateAllDepartmentsSeedReport {
  apply: boolean;
  catalogCreated: boolean;
  adminFound: boolean;
  adminAdded: boolean;
}

export async function seedDocumentUpdateAllDepartments(options: { apply: boolean }): Promise<DocumentUpdateAllDepartmentsSeedReport> {
  const { apply } = options;
  const meta = DOCUMENT_UPDATE_ALL_DEPARTMENTS_META;

  let permissionId: Types.ObjectId | undefined = (await Permission.findOne({ name: meta.name }).select("_id").lean())?._id as
    | Types.ObjectId
    | undefined;
  const catalogCreated = !permissionId;
  if (!permissionId && apply) {
    permissionId = (await Permission.create(meta))._id as Types.ObjectId;
  }

  const admin = await Role.findOne({ name: "ADMIN" });
  if (!admin) return { apply, catalogCreated, adminFound: false, adminAdded: false };

  const alreadyHas = !!permissionId && admin.permissions.some((id) => String(id) === String(permissionId));
  const adminAdded = !alreadyHas;
  if (apply && adminAdded && permissionId) {
    // Qua service chuẩn: xoá cache quyền và thông báo user của role như luồng "Phân quyền".
    await assignPermissionsToRoleService(admin._id, [...admin.permissions.map((id) => String(id)), String(permissionId)]);
  }

  return { apply, catalogCreated, adminFound: true, adminAdded };
}

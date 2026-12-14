// services/rbac/signaturePermissionsSeed.ts
//
// DEV-145 (2026-12-11): đưa 4 quyền chữ ký khoa/phòng vào Permission catalog của DB và gán cho ADMIN. Lý do cần: catalog trong DB
// là nguồn sự thật riêng với `permission.constant.ts` — code xong mà DB thiếu quyền thì không gán được qua UI "Phân quyền"
// (đã xảy ra ở DEV-068/077/126).
//
// An toàn chạy nhiều lần, mặc định chỉ XEM TRƯỚC (`apply: false`). Chỉ cộng thêm, không xoá/ghi đè quyền nào. KHÔNG gán cho role
// nào ngoài ADMIN — user tự gán qua UI "Phân quyền" (cùng cách DEV-092/DEV-126 làm).

import { Types } from "mongoose";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { assignPermissionsToRoleService } from "./rbac.service";

export const SIGNATURE_PERMISSIONS_META = [
  { name: PERMISSIONS.SIGNATURE_VIEW, resource: "SIGNATURE", action: "VIEW", description: "Xem thư viện chữ ký khoa/phòng" },
  { name: PERMISSIONS.SIGNATURE_MANAGE, resource: "SIGNATURE", action: "MANAGE", description: "Nhập từ bản scan, sửa, ẩn/xoá chữ ký khoa/phòng" },
  {
    name: PERMISSIONS.SIGNATURE_ATTACH_HEAD,
    resource: "SIGNATURE",
    action: "ATTACH_HEAD",
    description: "Gán chữ ký trưởng khoa/phụ trách vào giấy đề xuất",
  },
  {
    name: PERMISSIONS.SIGNATURE_ATTACH_ANY_DEPARTMENT,
    resource: "SIGNATURE",
    action: "ATTACH_ANY_DEPARTMENT",
    description: "Gán chữ ký của khoa/phòng khác khoa của mình vào giấy đề xuất",
  },
];

export interface SignaturePermissionsSeedReport {
  apply: boolean;
  catalogCreated: string[];
  adminFound: boolean;
  adminAdded: string[];
}

export async function seedSignaturePermissions(options: { apply: boolean }): Promise<SignaturePermissionsSeedReport> {
  const { apply } = options;
  const catalogCreated: string[] = [];
  const ids = new Map<string, Types.ObjectId>();

  for (const meta of SIGNATURE_PERMISSIONS_META) {
    let id = (await Permission.findOne({ name: meta.name }).select("_id").lean())?._id as Types.ObjectId | undefined;
    if (!id) {
      catalogCreated.push(meta.name);
      if (apply) id = (await Permission.create(meta))._id as Types.ObjectId;
    }
    if (id) ids.set(meta.name, id);
  }

  const admin = await Role.findOne({ name: "ADMIN" });
  if (!admin) return { apply, catalogCreated, adminFound: false, adminAdded: [] };

  const missing = SIGNATURE_PERMISSIONS_META.filter((m) => {
    const id = ids.get(m.name);
    return !id || !admin.permissions.some((p) => String(p) === String(id));
  }).map((m) => m.name);

  if (apply && missing.length > 0) {
    // Qua service chuẩn: xoá cache quyền và thông báo user của role như luồng "Phân quyền".
    const toAdd = missing.map((name) => String(ids.get(name)));
    await assignPermissionsToRoleService(admin._id, [...admin.permissions.map((p) => String(p)), ...toAdd]);
  }

  return { apply, catalogCreated, adminFound: true, adminAdded: missing };
}

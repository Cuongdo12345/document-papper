// services/documents/supplierStatementSeed.ts
//
// DEV-130 (đợt 2, 2026-12-04) — dữ liệu nền cho bảng kê công nợ nhà cung cấp:
//   1. 3 quyền `SUPPLIER_STATEMENT_*` vào Permission catalog của DB + gán cho ADMIN, IT,
//      PHONG_VAT_TU_TTB (user chốt 2026-12-03). Catalog trong DB là nguồn sự thật riêng với
//      `permission.constant.ts` — code xong mà DB thiếu quyền thì không gán được qua UI (DEV-068/077).
//   2. Backfill `aliases: []` cho khoa có sẵn trước đợt 2 (quy tắc: thêm trường mới phải backfill
//      dữ liệu cũ, không trông vào `default` của Mongoose).
//   3. Tên gọi khác của 17 khoa theo bảng đối chiếu user đã xác nhận (DEV-130 mục 3.1).
//   4. Nhà cung cấp "Cường Thịnh" (DEV-130 mục 4.4).
//
// An toàn chạy nhiều lần, mặc định CHỈ XEM TRƯỚC (`apply: false`). Chỉ CỘNG THÊM: không xoá quyền,
// không bỏ tên gọi khác đang có, không sửa nhà cung cấp đã có. Tên gọi khác đang thuộc khoa khác thì
// BỎ QUA và báo lại (không cướp của khoa kia).

import { Types } from "mongoose";
import Department from "../../models/departments/department.model";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { Vendor } from "../../models/vendors/vendor.model";
import { PERMISSIONS } from "../../shared/constants/permission.constant";
import { aliasKey, normalizeAliasList } from "../../shared/utils/departmentAlias.util";
import { escapeRegex } from "../../shared/utils/regex.util";
import { assignPermissionsToRoleService } from "../rbac/rbac.service";

export const SUPPLIER_STATEMENT_PERMISSION_META = [
  {
    name: PERMISSIONS.SUPPLIER_STATEMENT_VIEW,
    resource: "SUPPLIER_STATEMENT",
    action: "VIEW",
    description: "Xem bảng kê công nợ nhà cung cấp",
  },
  {
    name: PERMISSIONS.SUPPLIER_STATEMENT_IMPORT,
    resource: "SUPPLIER_STATEMENT",
    action: "IMPORT",
    description: "Nhập Excel và xác nhận bảng kê công nợ nhà cung cấp",
  },
  {
    name: PERMISSIONS.SUPPLIER_STATEMENT_UPDATE,
    resource: "SUPPLIER_STATEMENT",
    action: "UPDATE",
    description: "Sửa dòng và xoá bảng kê công nợ còn nháp",
  },
  // DEV-133 đợt 6 (2026-12-05) — chạy lại `scripts/seed-supplier-statement.ts --apply` để thêm quyền này vào DB.
  {
    name: PERMISSIONS.SUPPLIER_STATEMENT_RECONCILE,
    resource: "SUPPLIER_STATEMENT",
    action: "RECONCILE",
    description: "Đối chiếu bảng kê công nợ với giấy tờ (ghép, sửa, chốt)",
  },
] as const;

/** Khớp `rolePermission.map.ts` (ADMIN có qua wildcard). */
export const SUPPLIER_STATEMENT_ROLES = ["ADMIN", "IT", "PHONG_VAT_TU_TTB"] as const;

/** Mã khoa (`Department.code` DB dev) → tên gọi khác. Nguồn: DEV-130 mục 3.1 / `ghi-chu/bang-ke-cong-no.md`. */
export const DEPARTMENT_ALIAS_SEED: Readonly<Record<string, readonly string[]>> = {
  "KNTM - LH": ["BNCT", "Lão", "Lão Học", "Nội Lão Học", "Nội TMLH", "Nội tim mạch"],
  KNTH: ["YHCT", "YCHT", "Thang máy YHCT", "Nội tổng hợp"],
  KNCXK: ["BNN", "Bệnh NN", "Nội cơ xương khớp"],
  NGTH: ["Ngoại tổng hợp", "Ngoại cơ xương khớp", "Chỉnh hình"],
  KD: ["Đông Y", "Dược", "Dược lẻ", "Kho chính", "Kho lẻ", "HC Dược", "Dược Kho chính", "Kế toán Dược"],
  "PKHTH - VTTBYT": ["Kế hoạch", "Máy chủ", "server", "sever", "camera"],
  PTCKT: ["Kế toán", "TCKT", "Thu phí", "Thu Phí Dược", "Bảo hiểm", "BHYT", "BHXH"],
  PTCHC: ["Tổ chức", "Tổ chức (Kim)", "Bảo vệ", "Nhà xe", "Cổng", "Hội trường", "HLT1", "HL T1"],
  "KVLTL - PHCN": ["Vật lý", "Khám vật lý", "Tập vật lý", "HC Vật lý"],
  "KCC - DS": ["CCDS", "Khám châm cứu"],
  "KKBĐK - HSCC": ["Khám", "Khám 1", "Khám 2", "Khám 3", "HC Khám", "TP Khám"],
  // DEV-133 (user sửa 2026-12-05): phòng "Điện Cơ" thuộc Khoa Xét nghiệm – CĐHA, KHÔNG phải KVLTL - PHCN (Claude gán nhầm ở DEV-130).
  "KXN - CĐHA": ["Xét nghiệm", "Xquang", "X Quang", "Siêu âm", "Điện Cơ"],
  "PĐD-NCKH-CĐT": ["Đào tạo"],
  PĐD: ["Điều dưỡng"],
  KKSNK: ["KSNK"],
  KDD: ["Dinh Dưỡng"],
  BANGIAMOC: ["PGĐ Hùng", "Giám đốc"],
};

export const CUONG_THINH_VENDOR = {
  name: "Công ty TNHH TMDV Công Nghệ Kỹ Thuật Cường Thịnh",
  address: "117B/17 Hoàng Văn Thụ, Nha Trang",
  /** Dò nhà cung cấp đã có (nhập tay trước đó) để không tạo trùng. */
  matchKeyword: "Cường Thịnh",
} as const;

export interface SupplierStatementSeedReport {
  apply: boolean;
  permissionsCreated: string[];
  roles: { name: string; found: boolean; added: string[] }[];
  aliasesBackfilled: number;
  departments: {
    code: string;
    found: boolean;
    added: string[];
    alreadyHad: string[];
    conflicts: { alias: string; heldBy: string }[];
  }[];
  vendor: { status: "created" | "exists" | "ambiguous"; names: string[] };
}

export async function seedSupplierStatementData(options: { apply: boolean }): Promise<SupplierStatementSeedReport> {
  const { apply } = options;

  /* ---------- 1. Quyền ---------- */
  const permissionIds = new Map<string, Types.ObjectId>();
  const permissionsCreated: string[] = [];
  for (const meta of SUPPLIER_STATEMENT_PERMISSION_META) {
    const existing = await Permission.findOne({ name: meta.name }).select("_id").lean();
    if (existing) {
      permissionIds.set(meta.name, existing._id as Types.ObjectId);
      continue;
    }
    permissionsCreated.push(meta.name);
    if (apply) permissionIds.set(meta.name, (await Permission.create({ ...meta }))._id as Types.ObjectId);
  }

  const roles: SupplierStatementSeedReport["roles"] = [];
  for (const roleName of SUPPLIER_STATEMENT_ROLES) {
    const role = await Role.findOne({ name: roleName });
    if (!role) {
      roles.push({ name: roleName, found: false, added: [] });
      continue;
    }
    const held = new Set(role.permissions.map((id) => String(id)));
    const added = SUPPLIER_STATEMENT_PERMISSION_META.filter((meta) => {
      const id = permissionIds.get(meta.name);
      return !id || !held.has(String(id));
    }).map((meta) => meta.name);
    roles.push({ name: roleName, found: true, added });

    if (apply && added.length) {
      const next = [...held, ...added.map((name) => String(permissionIds.get(name)))];
      // Qua service chuẩn: xoá cache quyền + thông báo user của role như luồng "Phân quyền".
      await assignPermissionsToRoleService(role._id, next);
    }
  }

  /* ---------- 2. Backfill aliases cho khoa cũ ---------- */
  const missingFilter = { aliases: { $exists: false } };
  const aliasesBackfilled = await Department.countDocuments(missingFilter);
  if (apply && aliasesBackfilled) {
    await Department.collection.updateMany(missingFilter, { $set: { aliases: [] } });
  }

  /* ---------- 3. Tên gọi khác của 17 khoa ---------- */
  const activeDepts = await Department.find({ isActive: true }).select("code aliases").lean();
  // Ai đang giữ khoá nào (tính cả phần sẽ thêm trong lần chạy này, để 2 khoa trong bảng seed không giành nhau).
  const holder = new Map<string, string>();
  for (const d of activeDepts) for (const a of d.aliases ?? []) holder.set(aliasKey(a), d.code);

  const departments: SupplierStatementSeedReport["departments"] = [];
  for (const [code, wanted] of Object.entries(DEPARTMENT_ALIAS_SEED)) {
    const dept = activeDepts.find((d) => d.code === code);
    if (!dept) {
      departments.push({ code, found: false, added: [], alreadyHad: [], conflicts: [] });
      continue;
    }
    const current = normalizeAliasList(dept.aliases);
    const added: string[] = [];
    const alreadyHad: string[] = [];
    const conflicts: { alias: string; heldBy: string }[] = [];

    for (const alias of normalizeAliasList(wanted)) {
      const key = aliasKey(alias);
      const heldBy = holder.get(key);
      if (heldBy === code) alreadyHad.push(alias);
      else if (heldBy) conflicts.push({ alias, heldBy });
      else {
        added.push(alias);
        holder.set(key, code);
      }
    }
    departments.push({ code, found: true, added, alreadyHad, conflicts });

    if (apply && added.length) {
      await Department.updateOne({ _id: dept._id }, { $set: { aliases: [...current, ...added] } });
    }
  }

  /* ---------- 4. Nhà cung cấp ---------- */
  const matches = await Vendor.find({
    name: { $regex: escapeRegex(CUONG_THINH_VENDOR.matchKeyword), $options: "i" },
  })
    .select("name")
    .lean();
  let vendor: SupplierStatementSeedReport["vendor"];
  if (matches.length === 1) vendor = { status: "exists", names: [matches[0].name] };
  else if (matches.length > 1) vendor = { status: "ambiguous", names: matches.map((m) => m.name) };
  else {
    vendor = { status: "created", names: [CUONG_THINH_VENDOR.name] };
    if (apply) await Vendor.create({ name: CUONG_THINH_VENDOR.name, address: CUONG_THINH_VENDOR.address });
  }

  return { apply, permissionsCreated, roles, aliasesBackfilled, departments, vendor };
}

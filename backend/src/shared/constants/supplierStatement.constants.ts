// shared/constants/supplierStatement.constants.ts
//
// DEV-130 (đợt 2, 2026-12-04) — hằng số của bảng kê công nợ nhà cung cấp (từ DEV-133: bảng
// `SupplierStatement` + `SupplierStatementLine`). Dùng chung cho validator `meta` (đợt 2), đọc Excel (đợt 3),
// API (đợt 4) và giao diện (đợt 5 — FE mirror lại đúng các mã này).

/** 2 phần của 1 bảng kê tháng = 2 sheet trong file Excel của nhà cung cấp. */
export const STATEMENT_SECTIONS = {
  VPP: "Bảng kê VPP và sửa chữa",
  LINH_KIEN: "Bảng kê linh kiện",
} as const;
export type StatementSectionKey = keyof typeof STATEMENT_SECTIONS;
export const STATEMENT_SECTION_KEYS = Object.keys(STATEMENT_SECTIONS) as StatementSectionKey[];

/** Nháp → xác nhận. KHÔNG dùng luồng "Gửi duyệt" của tài liệu (DEV-130 mục 4.3). */
export const STATEMENT_STATUSES = ["DRAFT", "CONFIRMED"] as const;
export type StatementStatus = (typeof STATEMENT_STATUSES)[number];

/** Nhóm mặt hàng (tự phân theo từ khoá Diễn giải ở đợt 3, người dùng sửa được) — DEV-130 mục 3.5. */
export const STATEMENT_ITEM_GROUPS = {
  PRINT_SUPPLIES: "Vật tư in",
  REPAIR: "Sửa chữa",
  NETWORK_ELECTRICAL: "Mạng – điện – thi công",
  CAMERA_PHONE: "Camera – điện thoại",
  PC_COMPONENTS: "Linh kiện máy tính",
  PERIPHERALS: "Thiết bị ngoại vi",
  OTHER: "Khác",
} as const;
export type StatementItemGroup = keyof typeof STATEMENT_ITEM_GROUPS;
export const STATEMENT_ITEM_GROUP_KEYS = Object.keys(STATEMENT_ITEM_GROUPS) as StatementItemGroup[];

/**
 * DEV-130 (đợt 4) — phòng quản lý bảng kê (`SupplierStatement.ownerDepartment`): Phòng KHTH-VTTBYT. So khớp mã khoa sau khi bỏ
 * khoảng trắng, không phân biệt hoa/thường (DB dev ghi "PKHTH - VTTBYT"), cùng cách `isPrintedAsKhth`.
 */
export const STATEMENT_OWNER_DEPARTMENT_CODE = "PKHTH-VTTBYT";

/** Cảnh báo "chưa gán khoa" của 1 dòng (do đợt 3 sinh ra) — bỏ đi khi dòng đã được gán khoa. */
export const STATEMENT_UNASSIGNED_WARNING = /chưa gán khoa/i;

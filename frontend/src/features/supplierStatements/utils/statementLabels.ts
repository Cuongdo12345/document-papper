import type {
  ReconcileGroupStatus,
  ReconcileOrigin,
  ReconciliationStatus,
  StatementItemGroup,
  StatementSectionKey,
  StatementStatus,
  StatementSection,
} from "@/types/supplierStatement.types";

/** FE-52 — nhãn tiếng Việt, mirror `backend/src/shared/constants/supplierStatement.constants.ts`. */
export const SECTION_LABELS: Record<StatementSectionKey, string> = {
  VPP: "VPP và sửa chữa",
  LINH_KIEN: "Linh kiện",
};

export const SECTION_KEYS: StatementSectionKey[] = ["VPP", "LINH_KIEN"];

export const GROUP_LABELS: Record<StatementItemGroup, string> = {
  PRINT_SUPPLIES: "Vật tư in",
  REPAIR: "Sửa chữa",
  NETWORK_ELECTRICAL: "Mạng – điện – thi công",
  CAMERA_PHONE: "Camera – điện thoại",
  PC_COMPONENTS: "Linh kiện máy tính",
  PERIPHERALS: "Thiết bị ngoại vi",
  OTHER: "Khác",
};

export const GROUP_KEYS = Object.keys(GROUP_LABELS) as StatementItemGroup[];

export const STATUS_LABELS: Record<StatementStatus, { label: string; variant: "warning" | "success" }> = {
  DRAFT: { label: "Nháp", variant: "warning" },
  CONFIRMED: { label: "Đã xác nhận", variant: "success" },
};

/** Tiền VNĐ: "1.234.567". */
export const formatMoney = (n: number | null | undefined): string =>
  typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("vi-VN") : "—";

export const formatMonth = (month: number | null, year: number | null): string =>
  month !== null && year !== null ? `${String(month).padStart(2, "0")}/${year}` : "—";

/** Ngày chứng từ: bộ đọc lưu ngày dạng UTC 00:00 → đọc thành phần UTC để không lệch 1 ngày theo múi giờ. */
export const formatStatementDate = (iso: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
};

/** Tên khoa ngắn gọn để hiện trong bảng: tên viết tắt nếu có, không thì tên đầy đủ, không thì mã. */
export const departmentDisplayName = (d: { name?: string | null; shortName?: string | null; code?: string | null } | undefined): string =>
  d?.shortName || d?.name || d?.code || "Khoa không rõ";

/* ===== FE-53 (DEV-133 đợt 6) — đối chiếu ===== */

export const RECONCILE_GROUP_LABELS: Record<ReconcileGroupStatus, { label: string; variant: "success" | "warning" | "destructive" | "info" }> = {
  MATCHED: { label: "Khớp", variant: "success" },
  AMOUNT_MISMATCH: { label: "Khớp lệch tiền", variant: "warning" },
  LINE_ONLY: { label: "Dòng không có giấy", variant: "destructive" },
  DOCUMENT_ONLY: { label: "Giấy không có dòng", variant: "info" },
};

export const RECONCILE_ORIGIN_LABELS: Record<ReconcileOrigin, string> = {
  GENERATED: "Tạo từ bảng kê",
  MANUAL: "Ghép tay",
  AUTO: "Máy ghép (đã chốt)",
  SUGGESTED: "Máy gợi ý",
};

export const RECONCILIATION_STATUS_LABELS: Record<ReconciliationStatus, { label: string; variant: "warning" | "success" }> = {
  OPEN: { label: "Chưa chốt đối chiếu", variant: "warning" },
  LOCKED: { label: "Đã chốt đối chiếu", variant: "success" },
};

/** Loại giấy tham gia đối chiếu (mirror `KIND_EXPECTED_SUBTYPE` ở backend). */
export const RECONCILE_SUBTYPE_LABELS: Record<string, string> = {
  PROPOSE_INK: "Giấy thay mực",
  PROPOSE_REPAIR: "Giấy sửa chữa",
  PROPOSE_PROCUREMENT: "Giấy dự trù",
  CONFIRM_STATUS: "BB xác nhận tình trạng",
  CHECK_DAMAGE: "BB kiểm tra hư hỏng",
};

/** Ngày giấy theo giờ Việt Nam (giấy tạo trên web có giờ thật; backend cũng tính ngày giấy theo giờ VN). */
export const formatDocumentDate = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" })
    : "—";

export const sectionTotal =(sections: StatementSection[], key: StatementSectionKey): number | null =>
  sections.find((s) => s.key === key)?.totalComputed ?? null;

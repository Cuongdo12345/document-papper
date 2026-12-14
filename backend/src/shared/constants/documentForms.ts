// shared/constants/documentForms.ts
//
// [DEV-125] Khai báo các mẫu giấy tờ in ra (PDF) theo đúng 7 mẫu giấy thật của
// bệnh viện mà user gửi (2026-12-02). Quyết định của user ghi ở
// `ghi-chu/mau-giay-to-document.md`. Đổi câu chữ trên giấy thì sửa ở đây.
//
// Hai khuôn:
//   - Khuôn A, giấy đề xuất: PROPOSE_REPAIR, PROPOSE_INK, PROPOSE_PROCUREMENT.
//   - Khuôn B, biên bản: CHECK_DAMAGE, CONFIRM_STATUS.
//
// Frontend có bảng nhãn tương ứng ở
// `frontend/src/features/documents/utils/documentMeta.ts` (`PROPOSAL_FOURTH_COLUMN_LABEL`):
// đổi tên cột ở đây thì đổi cả bên đó.
import { DocumentSubType } from "../../models/documents/document.model";
import type { SignatureSlot } from "./signatureSlots";

/** Tên bệnh viện in góc trên trái (user chốt cố định "BỆNH VIỆN YHCT&PHCNKH"). */
export const ORG_FORM_NAME = process.env.ORG_DISPLAY_NAME || "BỆNH VIỆN YHCT&PHCNKH";

/** Nơi lập in trước ngày tháng trên giấy đề xuất. */
export const ORG_FORM_LOCATION = "Khánh Hoà";

/** Đầu trang của Phòng KHTH-VTTBYT (biên bản luôn do phòng này lập). */
export const KHTH_UNIT_HEADER = "PHÒNG KHTH-VTTBYT";

/**
 * [DEV-135] Đầu trang của BIÊN BẢN: mẫu thật của khoa in "PHÒNG KHTH - VTTBYT" (có khoảng trắng quanh dấu gạch),
 * khác giấy đề xuất ("PHÒNG KHTH-VTTBYT") nên tách hằng riêng, không đổi `KHTH_UNIT_HEADER`.
 */
export const REPORT_UNIT_HEADER = "PHÒNG KHTH - VTTBYT";

/** Tên phòng KHTH-VTTBYT dùng trong câu chữ và khối ký. */
export const KHTH_UNIT_LABEL = "Phòng KHTH-VTTBYT";

/**
 * Mã khoa/phòng mà giấy đề xuất in đầu trang là Phòng KHTH-VTTBYT và chỉ có 2 ô
 * ký (Phòng KHTH-VTTBYT, Người lập). CNTT là bộ phận của KHTH-VTTBYT trên giấy
 * tờ (user chốt 2026-12-02). So khớp sau khi bỏ khoảng trắng, không phân biệt hoa thường.
 */
export const DEPARTMENT_CODES_PRINTED_AS_KHTH = ["PKHTH-VTTBYT", "CNTT"];

export function isPrintedAsKhth(departmentCode?: string | null): boolean {
  if (!departmentCode) return false;
  const normalized = departmentCode.replace(/\s+/g, "").toUpperCase();
  return DEPARTMENT_CODES_PRINTED_AS_KHTH.includes(normalized);
}

export type ProposalFormSubType =
  | DocumentSubType.PROPOSE_REPAIR
  | DocumentSubType.PROPOSE_INK
  | DocumentSubType.PROPOSE_PROCUREMENT;

export type ReportFormSubType = DocumentSubType.CHECK_DAMAGE | DocumentSubType.CONFIRM_STATUS;

export interface ProposalFormSpec {
  title: string;
  /** Câu dẫn trước bảng thiết bị, `unit` là đơn vị báo (VD "Phòng TCKT"). */
  leadSentence: (unit: string) => string;
  /** Tên cột thứ 4 của bảng; dữ liệu lấy từ `meta.items[].note`. */
  fourthColumn: string;
}

export const PROPOSAL_FORMS: Record<ProposalFormSubType, ProposalFormSpec> = {
  [DocumentSubType.PROPOSE_REPAIR]: {
    title: "GIẤY BÁO SỬA CHỮA THIẾT BỊ",
    leadSentence: (unit) => `${unit} báo phòng KHTH-VTTBYT xem xét sửa chữa thiết bị sau:`,
    fourthColumn: "Tình trạng",
  },
  [DocumentSubType.PROPOSE_INK]: {
    title: "GIẤY ĐỀ XUẤT THAY MỰC",
    leadSentence: (unit) => `${unit} báo phòng KHTH-VTTBYT xem xét sạc mực thiết bị sau:`,
    fourthColumn: "Tình trạng",
  },
  [DocumentSubType.PROPOSE_PROCUREMENT]: {
    title: "GIẤY ĐỀ XUẤT DỰ TRÙ",
    leadSentence: (unit) => `${unit} xem xét dự trù mua thêm các thiết bị sau:`,
    fourthColumn: "Ghi chú",
  },
};

/** Nơi nhận cố định trên giấy đề xuất. */
export const PROPOSAL_RECIPIENTS = ["Giám đốc Bệnh viện;", `${KHTH_UNIT_LABEL}.`];

/** Khối ký giấy đề xuất: 3 ô cho khoa/phòng, 2 ô khi đầu trang là KHTH-VTTBYT. */
export function proposalSigners(printedAsKhth: boolean): string[] {
  return printedAsKhth
    ? [KHTH_UNIT_LABEL, "Người lập"]
    : [KHTH_UNIT_LABEL, "P.Trưởng khoa/phòng", "Người lập"];
}

/**
 * [DEV-135] Khối ký của biên bản CỦA KHOA/PHÒNG: luôn đủ 2 ô "Người sử dụng" + "Người kiểm tra" (đúng mẫu khoa gửi), kể cả
 * mẫu "xác nhận tình trạng". Biên bản của Phòng KHTH-VTTBYT giữ `ReportFormSpec.signers` theo từng mẫu.
 */
export const DEPARTMENT_REPORT_SIGNERS = ["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"];

export interface ReportFormSpec {
  subtitle: string;
  /** Từ nối cuối dòng ngày/địa điểm: mẫu "kiểm tra hư hỏng" in "gồm:", mẫu "xác nhận tình trạng" in "bao gồm:" (2 mẫu thật khác nhau). */
  attendeesLead: string;
  /** Câu nối vào cuối dòng người tham gia cuối cùng, giữ nguyên câu chữ của mẫu giấy. */
  inspectionPhrase: string;
  /** Khối ký từ trái sang phải; chuỗi rỗng = ô trống để căn ô kế tiếp sang phải. */
  signers: string[];
}

export const REPORT_FORMS: Record<ReportFormSubType, ReportFormSpec> = {
  [DocumentSubType.CHECK_DAMAGE]: {
    subtitle: "Kiểm tra tình trạng hư hỏng của trang thiết bị",
    attendeesLead: "gồm:",
    inspectionPhrase: "tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
    signers: ["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"],
  },
  [DocumentSubType.CONFIRM_STATUS]: {
    subtitle: "Xác nhận tình trạng của thiết bị",
    attendeesLead: "bao gồm:",
    // Mẫu giấy thật của user dùng cùng câu với biên bản kiểm tra hư hỏng.
    inspectionPhrase: "tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
    signers: ["", "NGƯỜI KIỂM TRA"],
  },
};

/**
 * [DEV-146] Ô ký của biên bản dùng chữ ký trong thư viện (user chốt 2026-12-11): "NGƯỜI SỬ DỤNG" = chữ ký người lập của chính
 * khoa/phòng (vai trò PREPARER, ô `preparer`), "NGƯỜI KIỂM TRA" = chữ ký Phòng KHTH-VTTBYT (vai trò KHTH, ô `khth`).
 * Biên bản không có ô trưởng khoa. Nhãn trống (ô để căn lề) không có chữ ký.
 */
const REPORT_SIGNER_SLOT: Record<string, SignatureSlot> = {
  "NGƯỜI SỬ DỤNG": "preparer",
  "NGƯỜI KIỂM TRA": "khth",
};

/** Song song với `signers` của biên bản: ô ký nào chọn được chữ ký (`null` = ô trống/không có). */
export function reportSignerSlots(signers: string[]): (SignatureSlot | null)[] {
  return signers.map((s) => REPORT_SIGNER_SLOT[s] ?? null);
}

/**
 * Các ô lưu được trong `meta.signatures` của từng loại giấy: giấy đề xuất đủ 3 ô, biên bản chỉ `khth` + `preparer`,
 * loại khác (MANUAL…) không có ô nào.
 */
export function allowedSignatureSlots(subType: string): SignatureSlot[] {
  if (isProposalFormSubType(subType)) return ["khth", "head", "preparer"];
  if (isReportFormSubType(subType)) return ["khth", "preparer"];
  return [];
}

/**
 * Các ô ký THỰC SỰ in trên giấy (theo mẫu giấy của khoa đó): dùng cho gán hàng loạt giấy cũ.
 * - Giấy đề xuất: khoa in kiểu KHTH (CNTT…) có 2 ô khth + preparer, khoa khác thêm ô head.
 * - Biên bản: khoa/phòng luôn "Người sử dụng" + "Người kiểm tra"; biên bản KHTH loại "xác nhận tình trạng" chỉ còn "Người kiểm tra".
 */
export function printedSignatureSlots(subType: string, departmentCode?: string | null): SignatureSlot[] {
  const asKhth = isPrintedAsKhth(departmentCode);
  if (isProposalFormSubType(subType)) return asKhth ? ["khth", "preparer"] : ["khth", "head", "preparer"];
  if (isReportFormSubType(subType)) {
    const signers = asKhth ? REPORT_FORMS[subType].signers : DEPARTMENT_REPORT_SIGNERS;
    return reportSignerSlots(signers).filter((s): s is SignatureSlot => s !== null);
  }
  return [];
}

export const REPORT_COPIES_NOTE =
  "Biên bản này được lập thành 2 bản và lưu 1 bản ở phòng Kế hoạch tổng hợp - Vật tư thiết bị y tế.";

/** Dòng chấm để điền tay khi bản ghi chưa có dữ liệu. */
export const BLANK_FILL = "……………………………";

export function isProposalFormSubType(subType: string): subType is ProposalFormSubType {
  return subType in PROPOSAL_FORMS;
}

export function isReportFormSubType(subType: string): subType is ReportFormSubType {
  return subType in REPORT_FORMS;
}

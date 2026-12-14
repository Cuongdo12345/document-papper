// shared/constants/signatureSlots.ts
//
// DEV-145 (2026-12-11) — thư viện chữ ký khoa/phòng. Mỗi ô ký trên GIẤY ĐỀ XUẤT thuộc đúng một "vai trò" chữ ký:
//   KHTH      — ô "Phòng KHTH-VTTBYT" (chữ ký người của Phòng KHTH-VTTBYT, đứng đầu mọi giấy đề xuất)
//   HEAD      — ô "P.Trưởng khoa/phòng" (trưởng/phụ trách khoa/phòng; trên giấy in "Trưởng khoa", "Trưởng phòng"...)
//   PREPARER  — ô "Người lập"
// DEV-146 (2026-12-11): BIÊN BẢN (CHECK_DAMAGE/CONFIRM_STATUS) dùng lại 2 ô: "Người sử dụng" = ô preparer (chữ ký người lập của khoa),
// "Người kiểm tra" = ô khth (chữ ký Phòng KHTH-VTTBYT); biên bản không có ô head. Xem `reportSignerSlots` ở documentForms.ts.

export enum SignatureRole {
  KHTH = "KHTH",
  HEAD = "HEAD",
  PREPARER = "PREPARER",
}

export const SIGNATURE_ROLES = Object.values(SignatureRole) as SignatureRole[];

/** Tên ô ký lưu trong `meta.signatures` của giấy (khoá đối tượng). */
export type SignatureSlot = "khth" | "head" | "preparer";

export const SIGNATURE_SLOTS: SignatureSlot[] = ["khth", "head", "preparer"];

/** Ô ký → vai trò chữ ký được phép đặt vào ô đó. */
export const SLOT_ROLE: Record<SignatureSlot, SignatureRole> = {
  khth: SignatureRole.KHTH,
  head: SignatureRole.HEAD,
  preparer: SignatureRole.PREPARER,
};

export function isSignatureSlot(value: string): value is SignatureSlot {
  return (SIGNATURE_SLOTS as string[]).includes(value);
}

/** Nhãn mặc định in dưới tên khi bản scan không ghi chức danh. */
export const SIGNATURE_ROLE_LABEL: Record<SignatureRole, string> = {
  [SignatureRole.KHTH]: "Phòng KHTH-VTTBYT",
  [SignatureRole.HEAD]: "Trưởng khoa/phòng",
  [SignatureRole.PREPARER]: "Người lập",
};

/** Ảnh chữ ký: PNG đã cắt gọn từ bản scan, nền trong suốt. Giới hạn chặn upload quá khổ. */
export const SIGNATURE_IMAGE_MAX_BYTES = 400 * 1024;
export const SIGNATURE_IMAGE_MAX_DIMENSION = 1600;
export const SIGNATURE_IMAGE_MIN_DIMENSION = 20;

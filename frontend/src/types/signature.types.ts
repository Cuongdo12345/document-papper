import type { Pagination } from "@/types/shared.types";
import type { SignatureSlot } from "@/types/document.types";

/**
 * [DEV-145/FE-72] Thư viện chữ ký khoa/phòng — khớp backend `signatures.service.ts` / `signatures.dto.ts`.
 * Vai trò chữ ký (KHTH / HEAD / PREPARER) tương ứng ô ký trên giấy đề xuất (khth / head / preparer).
 */
export type SignatureRole = "KHTH" | "HEAD" | "PREPARER";

export const SIGNATURE_ROLE_LABEL: Record<SignatureRole, string> = {
  KHTH: "Phòng KHTH-VTTBYT",
  HEAD: "Trưởng khoa/phòng",
  PREPARER: "Người lập",
};

export const SIGNATURE_SLOT_LABEL: Record<SignatureSlot, string> = {
  khth: "Phòng KHTH-VTTBYT",
  head: "Trưởng khoa/phòng",
  preparer: "Người lập",
};

/** Ô ký trên giấy → vai trò chữ ký được đặt vào ô đó. */
export const SLOT_ROLE: Record<SignatureSlot, SignatureRole> = { khth: "KHTH", head: "HEAD", preparer: "PREPARER" };

export interface SignatureDepartmentRef {
  _id: string;
  name: string;
  code: string;
  shortName?: string;
}

/** Một chữ ký trong thư viện (không kèm ảnh — ảnh lấy qua `GET /signatures/:id/image`). */
export interface SignatureItem {
  _id: string;
  department: SignatureDepartmentRef | string;
  role: SignatureRole;
  roleLabel: string | null;
  signerName: string;
  width: number;
  height: number;
  imageBytes: number;
  sourceFile: string | null;
  sourcePage: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GetSignaturesParams {
  page?: number;
  limit?: number;
  department?: string;
  role?: SignatureRole;
  keyword?: string;
  isActive?: boolean;
}

export interface SignatureListResult {
  data: SignatureItem[];
  pagination: Pagination;
}

export interface CreateSignatureInput {
  image: Blob;
  department: string;
  role: SignatureRole;
  roleLabel?: string;
  signerName: string;
  sourceFile?: string;
  sourcePage?: number;
}

export interface UpdateSignatureInput {
  signerName?: string;
  roleLabel?: string | null;
  role?: SignatureRole;
  department?: string;
  isActive?: boolean;
}

/** Chữ ký chọn được cho một ô ký, kèm ảnh data URI để xem trước. */
export interface SelectableSignature {
  _id: string;
  slot: SignatureSlot;
  role: SignatureRole;
  signerName: string;
  roleLabel: string | null;
  width: number;
  height: number;
  imageDataUri: string;
}

/** Giá trị gửi lên trong `meta.signatures`: id chữ ký, hoặc `null` để gỡ khỏi ô. */
export type SignaturePick = Partial<Record<SignatureSlot, string | null>>;

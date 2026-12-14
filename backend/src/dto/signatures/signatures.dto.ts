// dto/signatures/signatures.dto.ts — DEV-145 (2026-12-11), thư viện chữ ký khoa/phòng.
import { z } from "zod";
import { objectId } from "../common.dto";
import { SIGNATURE_ROLES, SIGNATURE_SLOTS, SignatureRole, type SignatureSlot } from "../../shared/constants/signatureSlots";

const roleEnum = z.enum(SIGNATURE_ROLES as [SignatureRole, ...SignatureRole[]]);
const slotEnum = z.enum(SIGNATURE_SLOTS as [SignatureSlot, ...SignatureSlot[]]);

/** Body của `POST /signatures` (multipart: các trường chữ đi cùng file `image`, nên số/boolean đến dưới dạng chuỗi). */
export const CreateSignatureDTO = z.object({
  department: objectId("Khoa/phòng không hợp lệ"),
  role: roleEnum,
  roleLabel: z.string().trim().max(80).optional(),
  signerName: z.string().trim().min(2, "Nhập tên người ký").max(120),
  sourceFile: z.string().trim().max(200).optional(),
  sourcePage: z.coerce.number().int().min(1).max(10000).optional(),
});

export const UpdateSignatureDTO = z
  .object({
    signerName: z.string().trim().min(2).max(120).optional(),
    roleLabel: z.string().trim().max(80).nullable().optional(),
    role: roleEnum.optional(),
    department: objectId("Khoa/phòng không hợp lệ").optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Không có gì để cập nhật" });

export const QuerySignatureDTO = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  department: objectId("Khoa/phòng không hợp lệ").optional(),
  role: roleEnum.optional(),
  keyword: z.string().trim().max(120).optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
});

export const SelectableSignatureQueryDTO = z.object({
  /** Khoa/phòng của GIẤY đang lập. */
  department: objectId("Khoa/phòng không hợp lệ"),
  slot: slotEnum,
});

// dto/documents/supplierStatement.dto.ts
//
// DEV-130 (đợt 4) — validate cho `/api/supplier-statements`. Body nhập/xem trước là multipart (file + trường chữ)
// nên mọi trường là chuỗi.
import { z } from "zod";
import { objectId } from "../common.dto";
import { STATEMENT_ITEM_GROUP_KEYS, STATEMENT_SECTION_KEYS } from "../../shared/constants/supplierStatement.constants";

const sectionKey = z.enum(STATEMENT_SECTION_KEYS as [string, ...string[]]);
const groupKey = z.enum(STATEMENT_ITEM_GROUP_KEYS as [string, ...string[]]);

export const PreviewStatementDTO = z.object({
  vendorId: objectId("Nhà cung cấp không hợp lệ").optional(),
});

export const ImportStatementDTO = z.object({
  vendorId: objectId("Nhà cung cấp không hợp lệ"),
});

export const QueryStatementsDTO = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  vendor: objectId("Nhà cung cấp không hợp lệ").optional(),
});

export const QueryStatementDetailDTO = z.object({
  section: sectionKey.optional(),
  department: objectId("Khoa/phòng không hợp lệ").optional(),
  group: groupKey.optional(),
});

/** `rowKey` = `<phần>-<số hàng Excel>`, VD `VPP-12`, `LINH_KIEN-30`. */
export const StatementLineParamDTO = z.object({
  id: objectId("ID không hợp lệ"),
  rowKey: z.string().regex(new RegExp(`^(${STATEMENT_SECTION_KEYS.join("|")})-\\d{1,6}$`), "Dòng không hợp lệ"),
});

/* ---------- DEV-133 đợt 6: đối chiếu ---------- */

const rowKey = z.string().regex(new RegExp(`^(${STATEMENT_SECTION_KEYS.join("|")})-\\d{1,6}$`), "Dòng không hợp lệ");
/** Cửa sổ ngày khi ghép tự động (mặc định 3 ở service). */
const windowDays = z.coerce.number().int().min(0, "Số ngày lệch tối thiểu 0").max(15, "Số ngày lệch tối đa 15");

export const QueryReconciliationDTO = z.object({ windowDays: windowDays.optional() });

export const UpdateReconciliationMatchesDTO = z
  .object({
    matches: z
      .array(
        z
          .object({
            rowKey,
            department: objectId("Khoa/phòng không hợp lệ"),
            // null = bỏ liên kết đã lưu (để máy gợi ý lại); [] = xác nhận dòng không có giấy; [id…] = ghép tay.
            documents: z.array(objectId("Giấy không hợp lệ")).max(20, "Tối đa 20 giấy cho 1 phần dòng").nullable(),
          })
          .strict(),
      )
      .min(1, "Chưa có cặp nào để lưu")
      .max(200, "Tối đa 200 cặp mỗi lần"),
    windowDays: windowDays.optional(),
  })
  .strict();

/** Body có thể bỏ trống (Express 5 để `req.body` undefined khi không gửi body). */
export const LockReconciliationDTO = z.object({ windowDays: windowDays.optional() }).strict().optional();

export const UpdateStatementLineDTO = z
  .object({
    departmentIds: z.array(objectId("Khoa/phòng không hợp lệ")).max(20, "Tối đa 20 khoa").optional(),
    group: groupKey.optional(),
    note: z.string().max(500, "Ghi chú tối đa 500 ký tự").optional(),
    rememberAlias: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.departmentIds !== undefined || v.group !== undefined || v.note !== undefined, {
    message: "Không có gì để sửa",
  });

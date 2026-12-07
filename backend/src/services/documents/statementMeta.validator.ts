// services/documents/statementMeta.validator.ts
//
// DEV-130 (đợt 2, 2026-12-04) — kiểm khuôn bảng kê công nợ (đầu + dòng). Ban đầu bảng kê nằm trong
// `Document.meta` (Mixed, DB không kiểm gì); từ DEV-133 lưu ở `SupplierStatement`/`SupplierStatementLine`
// nhưng service vẫn dựng lại khuôn này để kiểm. MỌI lần ghi bảng kê (nhập, sửa
// dòng, xác nhận — đợt 4) phải đi qua `parseStatementMeta` để dữ liệu đã lưu luôn đúng khuôn và
// luôn khớp tổng. Khuôn: DEV-130 mục 4.1. Quy tắc tiền: DEV-130 mục 3.2 (chia đến đồng, tổng các
// phần = thành tiền gốc).
//
// Lỗi "mềm" lúc nhập (SL × ĐG ≠ thành tiền, ngày ngoài tháng, đơn giá lệch lần trước...) là CẢNH
// BÁO, nằm trong `lines[].warnings` — validator không chặn. Validator chỉ chặn dữ liệu sai khuôn
// hoặc sai số học không thể chấp nhận khi đã lưu.

import { Types } from "mongoose";
import { z } from "zod";
import ApiError from "../../shared/errors/ApiError";
import {
  STATEMENT_ITEM_GROUP_KEYS,
  STATEMENT_SECTION_KEYS,
  STATEMENT_STATUSES,
} from "../../shared/constants/supplierStatement.constants";

const objectId = z
  .union([z.string(), z.instanceof(Types.ObjectId)])
  .refine((v) => Types.ObjectId.isValid(String(v)), "ObjectId không hợp lệ")
  .transform((v) => new Types.ObjectId(String(v)));

/** Tiền VNĐ: số nguyên đồng, không âm. */
const money = z.number().int("Số tiền phải là số nguyên đồng").min(0, "Số tiền không được âm");
const nonNegative = z.number().finite().min(0, "Không được âm");

const sectionKey = z.enum(STATEMENT_SECTION_KEYS as [string, ...string[]]);

const LineSchema = z.object({
  section: sectionKey,
  rowNumber: z.number().int().min(1),
  date: z.coerce.date().refine((d) => !Number.isNaN(d.getTime()), "Ngày không hợp lệ"),
  rawDepartment: z.string().trim(),
  // 1 phần tử = 1 khoa; nhiều = chia đều; rỗng = chưa gán khoa (chỉ hợp lệ khi còn nháp).
  allocations: z.array(z.object({ department: objectId, amount: money })),
  description: z.string().trim().min(1, "Thiếu diễn giải"),
  unit: z.string().trim().default(""),
  quantity: nonNegative.nullable(),
  unitPrice: nonNegative.nullable(),
  amount: money,
  note: z.string().default(""),
  group: z.enum(STATEMENT_ITEM_GROUP_KEYS as [string, ...string[]]),
  warnings: z.array(z.string()).default([]),
});

const SectionSchema = z.object({
  key: sectionKey,
  sheetName: z.string().trim().min(1),
  lineCount: z.number().int().min(0),
  totalComputed: money,
  totalOriginal: money, // "Tổng cộng ghi trên PDF"
});

const StatementMetaSchema = z.object({
  vendor: objectId,
  vendorName: z.string().trim().min(1),
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  status: z.enum(STATEMENT_STATUSES),
  confirmedBy: objectId.nullable().optional(),
  confirmedAt: z.coerce.date().nullable().optional(),
  sourceFileName: z.string().trim().min(1),
  // [đợt 4] File Excel gốc (bản ghi `Upload`) — nay là `SupplierStatement.sourceFile`.
  sourceFile: objectId.nullable().optional(),
  sections: z.array(SectionSchema).min(1),
  totalAmount: money,
  lines: z.array(LineSchema),
});

export type StatementMeta = z.infer<typeof StatementMetaSchema>;
export type StatementLine = z.infer<typeof LineSchema>;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * Kiểm khuôn + số học, trả `meta` đã chuẩn hoá (ObjectId thật, Date thật, mặc định đã điền).
 * Sai → `ApiError.badRequest` với thông điệp tiếng Việt chỉ đúng chỗ sai.
 */
export const parseStatementMeta = (input: unknown): StatementMeta => {
  const parsed = StatementMetaSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.length ? ` (${issue.path.join(".")})` : "";
    throw ApiError.badRequest(`Dữ liệu bảng kê không hợp lệ${where}: ${issue.message}`);
  }
  const meta = parsed.data;

  // Mỗi phần chỉ xuất hiện 1 lần; dòng phải thuộc 1 phần có khai báo.
  const sectionKeys = meta.sections.map((s) => s.key);
  if (new Set(sectionKeys).size !== sectionKeys.length) {
    throw ApiError.badRequest("Dữ liệu bảng kê không hợp lệ: một phần bị khai báo 2 lần");
  }

  meta.lines.forEach((line, i) => {
    const at = `dòng ${i + 1} (${line.section}, hàng ${line.rowNumber})`;
    if (!sectionKeys.includes(line.section)) {
      throw ApiError.badRequest(`Dữ liệu bảng kê không hợp lệ: ${at} thuộc phần không có trong bảng kê`);
    }
    if (line.allocations.length) {
      const depts = line.allocations.map((a) => String(a.department));
      if (new Set(depts).size !== depts.length) {
        throw ApiError.badRequest(`Dữ liệu bảng kê không hợp lệ: ${at} chia 2 lần cho cùng một khoa`);
      }
      if (sum(line.allocations.map((a) => a.amount)) !== line.amount) {
        throw ApiError.badRequest(`Dữ liệu bảng kê không hợp lệ: ${at} tổng tiền chia cho các khoa khác thành tiền`);
      }
    }
  });

  for (const section of meta.sections) {
    const lines = meta.lines.filter((l) => l.section === section.key);
    if (section.lineCount !== lines.length) {
      throw ApiError.badRequest(`Dữ liệu bảng kê không hợp lệ: phần ${section.key} khai ${section.lineCount} dòng nhưng có ${lines.length}`);
    }
    if (section.totalComputed !== sum(lines.map((l) => l.amount))) {
      throw ApiError.badRequest(`Dữ liệu bảng kê không hợp lệ: tổng tính của phần ${section.key} khác tổng các dòng`);
    }
    // DEV-130 mục 3.3: tổng các dòng ≠ "Tổng cộng ghi trên PDF" là LỖI chặn lưu.
    if (section.totalComputed !== section.totalOriginal) {
      throw ApiError.badRequest(
        `Bảng kê lệch tổng ở phần ${section.key}: tổng các dòng ${section.totalComputed} ≠ tổng ghi trên PDF ${section.totalOriginal}`,
      );
    }
  }

  if (meta.totalAmount !== sum(meta.lines.map((l) => l.amount))) {
    throw ApiError.badRequest("Dữ liệu bảng kê không hợp lệ: tổng cộng khác tổng các dòng");
  }

  if (meta.status === "CONFIRMED") {
    if (!meta.confirmedBy || !meta.confirmedAt) {
      throw ApiError.badRequest("Bảng kê đã xác nhận phải có người và thời điểm xác nhận");
    }
    // DEV-130 mục 3.3: dòng chưa gán khoa chặn XÁC NHẬN (không chặn lưu nháp).
    const unassigned = meta.lines.findIndex((l) => l.allocations.length === 0);
    if (unassigned >= 0) {
      throw ApiError.badRequest(`Chưa thể xác nhận: dòng ${unassigned + 1} chưa gán khoa`);
    }
  }

  return meta;
};

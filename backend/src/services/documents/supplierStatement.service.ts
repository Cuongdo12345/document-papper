// services/documents/supplierStatement.service.ts
//
// DEV-130 (đợt 4, 2026-12-04) — nghiệp vụ của API `/api/supplier-statements` (bảng kê công nợ nhà cung cấp).
// [DEV-133 đợt 3, 2026-12-05] Lưu trữ chuyển từ `Document` (category STATEMENT, dữ liệu trong `meta`) sang 2 bảng riêng
// `SupplierStatement` (đầu bảng kê) + `SupplierStatementLine` (từng dòng) — `models/supplierStatements/`. Hợp đồng API
// (đường dẫn + JSON trả về) GIỮ NGUYÊN; quy tắc nghiệp vụ giữ nguyên. Khác duy nhất: nhập đè bản nháp KHÔNG còn lưu bản
// cũ vào lịch sử phiên bản (DEV-133 mục 3.4, user duyệt kế hoạch).
//
// Nguyên tắc:
// - Mọi lần ghi đều dựng lại khuôn `meta` (đầu + dòng) và cho qua `parseStatementMeta` (khuôn + số học + khớp tổng PDF).
// - Lưu = đọc lại file ở máy chủ, KHÔNG nhận dòng dữ liệu do trình duyệt gửi lên.
// - Ghi có điều kiện `updatedAt` của ĐẦU bảng kê (khoá lạc quan): mọi thay đổi (kể cả sửa 1 dòng) đều chạm vào đầu bảng
//   kê, nên 2 người sửa cùng lúc thì người sau nhận 409, không ghi đè mất dữ liệu.
// - Đã xác nhận thì khoá: không sửa dòng, không xoá, không nhập đè; chỉ ADMIN huỷ xác nhận (DEV-130 mục 12.3).

import fs from "fs/promises";
import path from "path";
import { Buffer } from "buffer";
import { Types, type ClientSession } from "mongoose";
import Department from "../../models/departments/department.model";
import { Vendor } from "../../models/vendors/vendor.model";
import { Upload } from "../../models/uploadFiles/upload.model";
import { User } from "../../models/users/user.model";
import UserAudit from "../../models/users/userAudit.model";
import type {
  ISupplierStatement,
  ISupplierStatementLine,
} from "../../interfaces/supplierStatements/supplierStatement.interface";
import { SupplierStatement } from "../../models/supplierStatements/supplierStatement.model";
import { SupplierStatementLine } from "../../models/supplierStatements/supplierStatementLine.model";
import { SupplierStatementMatch } from "../../models/supplierStatements/supplierStatementMatch.model";
import ApiError from "../../shared/errors/ApiError";
import { withTransaction } from "../../shared/utils/withTransaction";
import { generateSupplierStatementCode } from "../../shared/utils/generateDocumentCode";
import { resolveUploadedFilePath } from "../../shared/utils/uploadStorage.util";
import { aliasKey } from "../../shared/utils/departmentAlias.util";
import {
  STATEMENT_ITEM_GROUP_KEYS,
  STATEMENT_OWNER_DEPARTMENT_CODE,
  STATEMENT_SECTION_KEYS,
  STATEMENT_UNASSIGNED_WARNING,
  type StatementItemGroup,
  type StatementSectionKey,
} from "../../shared/constants/supplierStatement.constants";
import { assertAliasesAvailable } from "../departments/departments.service";
import { parseStatementMeta, type StatementLine, type StatementMeta } from "./statementMeta.validator";
import { readSupplierStatementWorkbook } from "./supplierStatementReader";
import {
  buildStatementMetaInput,
  buildStatementPreview,
  collectLatestUnitPrices,
  loadDepartmentAliasIndex,
  type StatementPreview,
} from "./supplierStatementPreview";
import { resolveDepartments, splitAmountEvenly, splitRawDepartments } from "./supplierStatementRules";
import { logger } from "../../shared/logger/logger";

const monthLabel = (month: number, year: number) => `${String(month).padStart(2, "0")}/${year}`;

/**
 * DEV-151 (L4-03, user chốt 2026-12-13): nhật ký các thao tác bảng kê + đối chiếu. Ghi cùng transaction với thao tác khi có
 * (lỗi ghi nhật ký thì thao tác cũng huỷ, không có thao tác "mất dấu"); thao tác không có transaction thì ghi ngay sau khi lưu.
 * Huỷ xác nhận / huỷ chốt xoá tên người xác nhận / chốt cũ ở đầu bảng kê → ghi tên + thời điểm cũ vào `note`.
 */
export type StatementAuditAction =
  | "STATEMENT_IMPORT"
  | "STATEMENT_CONFIRM"
  | "STATEMENT_UNCONFIRM"
  | "STATEMENT_DELETE"
  | "STATEMENT_LINE_UPDATE"
  | "STATEMENT_RECONCILE_UPDATE"
  | "STATEMENT_RECONCILE_LOCK"
  | "STATEMENT_RECONCILE_UNLOCK";

export const auditStatement = async (action: StatementAuditAction, userId: Types.ObjectId | string, note: string, session?: ClientSession) => {
  await UserAudit.create([{ user: userId, action, performedBy: userId, note }], session ? { session } : {});
};

/** "Họ tên (lúc dd/mm/yyyy)" của người + thời điểm đã ghi ở đầu bảng kê — dùng cho nhật ký huỷ xác nhận / huỷ chốt. */
export const describeActor = async (userId: unknown, at: Date | null | undefined): Promise<string> => {
  if (!userId) return "không rõ người làm";
  const user = await User.findById(userId).select("fullName username").lean();
  const name = user?.fullName || user?.username || String(userId);
  if (!at) return name;
  const d = new Date(new Date(at).getTime() + 7 * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${name} (lúc ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()})`;
};

export const statementLabel = (head: { documentCode?: string | null; vendorName?: string | null; month?: number; year?: number }) =>
  `bảng kê ${head.documentCode ?? ""}${head.month && head.year ? ` tháng ${monthLabel(head.month, head.year)}` : ""}${head.vendorName ? ` của ${head.vendorName}` : ""}`.trim();
export const lineRowKey = (line: { section: string; rowNumber: number }) => `${line.section}-${line.rowNumber}`;
const statementTitle = (vendorName: string, month: number, year: number) => `Bảng kê công nợ ${vendorName} – Tháng ${monthLabel(month, year)}`;

/** Đầu bảng kê đã nạp (lean). */
export type StatementHead = {
  _id: Types.ObjectId;
  documentCode: string;
  vendor: Types.ObjectId;
  vendorName: string;
  year: number;
  month: number;
  status: "DRAFT" | "CONFIRMED";
  confirmedBy?: Types.ObjectId | null;
  confirmedAt?: Date | null;
  sourceFileName: string;
  sourceFile?: Types.ObjectId | null;
  sections: StatementMeta["sections"];
  totalAmount: number;
  ownerDepartment: Types.ObjectId;
  /** Đối chiếu tháng (DEV-133 đợt 6). Bản ghi cũ chưa có trường này = OPEN. */
  reconciliation?: { status?: "OPEN" | "LOCKED"; lockedBy?: Types.ObjectId | null; lockedAt?: Date | null };
  isActive: boolean;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

/* =========================================================================
   NẠP DỮ LIỆU
========================================================================= */

const SECTION_ORDER = new Map<string, number>(STATEMENT_SECTION_KEYS.map((key, i) => [key, i]));
/** Thứ tự dòng = thứ tự trong file (phần VPP trước, rồi linh kiện; trong mỗi phần theo hàng Excel) — như `meta.lines` cũ. */
const byFileOrder = (a: { section: string; rowNumber: number }, b: { section: string; rowNumber: number }) =>
  (SECTION_ORDER.get(a.section) ?? 99) - (SECTION_ORDER.get(b.section) ?? 99) || a.rowNumber - b.rowNumber;

export const getStatementOrFail = async (id: string, session?: ClientSession): Promise<StatementHead> => {
  const head = await SupplierStatement.findOne({ _id: id, isActive: true }).session(session ?? null).lean();
  if (!head) throw ApiError.notFound("Không tìm thấy bảng kê công nợ");
  return head as unknown as StatementHead;
};

/** Dòng của 1 bảng kê, đúng khuôn `StatementLine` (bỏ trường riêng của bảng dòng), theo thứ tự file. */
const loadLines = async (statementId: Types.ObjectId, session?: ClientSession): Promise<StatementLine[]> => {
  const rows = await SupplierStatementLine.find({ statement: statementId }).session(session ?? null).lean();
  return rows.sort(byFileOrder).map((l: any) => ({
    section: l.section,
    rowNumber: l.rowNumber,
    date: l.date,
    rawDepartment: l.rawDepartment ?? "",
    allocations: (l.allocations ?? []).map((a: any) => ({ department: a.department, amount: a.amount })),
    description: l.description,
    unit: l.unit ?? "",
    quantity: l.quantity ?? null,
    unitPrice: l.unitPrice ?? null,
    amount: l.amount,
    note: l.note ?? "",
    group: l.group,
    warnings: l.warnings ?? [],
  }));
};

/** Dựng lại khuôn `meta` cũ từ đầu + dòng — để dùng chung `parseStatementMeta` cho mọi lần ghi. */
const toMetaInput = (head: StatementHead, lines: StatementLine[]) => ({
  vendor: head.vendor,
  vendorName: head.vendorName,
  year: head.year,
  month: head.month,
  status: head.status,
  confirmedBy: head.confirmedBy ?? null,
  confirmedAt: head.confirmedAt ?? null,
  sourceFileName: head.sourceFileName,
  sourceFile: head.sourceFile ?? null,
  sections: head.sections,
  totalAmount: head.totalAmount,
  lines,
});

// `parseStatementMeta` đã kiểm `section`/`key` ∈ STATEMENT_SECTION_KEYS và `group` ∈ STATEMENT_ITEM_GROUP_KEYS, nhưng zod
// trả kiểu `string` (z.enum dựng từ mảng) → ép lại đúng kiểu model ở các hàm dựng dữ liệu ghi dưới đây.

/** Trường của đầu bảng kê lấy từ `meta` đã qua validator. */
const headFields = (meta: StatementMeta): Partial<ISupplierStatement> => ({
  vendor: meta.vendor,
  vendorName: meta.vendorName,
  year: meta.year,
  month: meta.month,
  status: meta.status,
  confirmedBy: meta.confirmedBy ?? null,
  confirmedAt: meta.confirmedAt ?? null,
  sourceFileName: meta.sourceFileName,
  sourceFile: meta.sourceFile ?? null,
  sections: meta.sections as ISupplierStatement["sections"],
  totalAmount: meta.totalAmount,
});

const lineDocs = (statementId: Types.ObjectId, meta: StatementMeta): Partial<ISupplierStatementLine>[] =>
  meta.lines.map((l) => ({
    statement: statementId,
    vendor: meta.vendor,
    year: meta.year,
    month: meta.month,
    ...l,
    section: l.section as StatementSectionKey,
    group: l.group as StatementItemGroup,
  }));

const statusOf = (head: StatementHead): string => head.status ?? "DRAFT";

const assertDraft = (head: StatementHead, action: string) => {
  if (statusOf(head) !== "DRAFT") {
    throw ApiError.conflict(`Bảng kê đã xác nhận, không thể ${action}. Cần quản trị viên huỷ xác nhận trước.`);
  }
};

const getActiveVendorOrFail = async (vendorId: string) => {
  const vendor = await Vendor.findOne({ _id: vendorId, isActive: true }).select("name").lean();
  if (!vendor) throw ApiError.notFound("Không tìm thấy nhà cung cấp (hoặc nhà cung cấp đã ngừng hoạt động)");
  return { id: String(vendor._id), name: vendor.name };
};

/** Phòng quản lý bảng kê (KHTH-VTTBYT) — `SupplierStatement.ownerDepartment` bắt buộc có. */
const getOwnerDepartmentId = async (): Promise<Types.ObjectId> => {
  const departments = await Department.find({ isActive: true }).select("code").lean();
  const owner = departments.find((d) => d.code.replace(/\s+/g, "").toUpperCase() === STATEMENT_OWNER_DEPARTMENT_CODE);
  if (!owner) {
    throw ApiError.badRequest(`Chưa có khoa/phòng mã ${STATEMENT_OWNER_DEPARTMENT_CODE} đang hoạt động để quản lý bảng kê`);
  }
  return owner._id as Types.ObjectId;
};

const findActiveStatement = async (vendorId: string, year: number, month: number, session?: ClientSession) =>
  (await SupplierStatement.findOne({ vendor: new Types.ObjectId(vendorId), year, month, isActive: true })
    .session(session ?? null)
    .lean()) as unknown as StatementHead | null;

/** Đơn giá gần nhất của từng mặt hàng ở các bảng kê TRƯỚC tháng này của cùng nhà cung cấp (cho cảnh báo lệch giá). */
const loadPreviousUnitPrices = async (vendorId: string, year: number, month: number) => {
  const heads = await SupplierStatement.find({
    vendor: new Types.ObjectId(vendorId),
    isActive: true,
    $or: [{ year: { $lt: year } }, { year, month: { $lt: month } }],
  })
    .select("year month")
    .lean();
  if (!heads.length) return collectLatestUnitPrices([]);
  const order = new Map(heads.map((h) => [String(h._id), h.year * 100 + h.month]));
  const lines = await SupplierStatementLine.find({ statement: { $in: heads.map((h) => h._id) } })
    .select("statement section rowNumber description unitPrice")
    .lean();
  lines.sort((a, b) => order.get(String(a.statement))! - order.get(String(b.statement))! || byFileOrder(a, b));
  return collectLatestUnitPrices(lines as any);
};

const buildPreview = async (buffer: Buffer, fileName: string, vendorId?: string): Promise<StatementPreview> => {
  const [raw, aliasIndex] = await Promise.all([readSupplierStatementWorkbook(buffer, fileName), loadDepartmentAliasIndex()]);
  const previousUnitPrices =
    vendorId && raw.year !== null && raw.month !== null ? await loadPreviousUnitPrices(vendorId, raw.year, raw.month) : undefined;
  return buildStatementPreview(raw, fileName, aliasIndex, { previousUnitPrices });
};

// DEV-154 (L7-02): hàm đã chuyển sang `shared/utils/uploadFileName.util.ts`; giữ re-export cho import cũ.
export { decodeUploadFileName } from "../../shared/utils/uploadFileName.util";

/* =========================================================================
   GHI CÓ ĐIỀU KIỆN (khoá lạc quan theo updatedAt của đầu bảng kê)
========================================================================= */

export const saveHeadIfUnchanged = async (head: StatementHead, set: Record<string, unknown>, session?: ClientSession) => {
  // `timestamps` của model tự đặt lại `updatedAt` → lần ghi sau với `updatedAt` cũ sẽ không khớp.
  const result = await SupplierStatement.updateOne(
    { _id: head._id, isActive: true, updatedAt: head.updatedAt },
    { $set: set },
    { session },
  );
  if (result.matchedCount === 0) {
    throw ApiError.conflict("Bảng kê vừa được người khác thay đổi. Hãy tải lại rồi thử lại.");
  }
};

/* =========================================================================
   TÓM TẮT / CHI TIẾT
========================================================================= */

interface LineStats {
  lineCount: number;
  warningCount: number;
  unassignedCount: number;
}

const statsOf = (lines: { warnings?: string[]; allocations?: unknown[] }[]): LineStats => ({
  lineCount: lines.length,
  warningCount: lines.reduce((a, l) => a + (l.warnings?.length ?? 0), 0),
  unassignedCount: lines.filter((l) => !l.allocations?.length).length,
});

const toSummary = (head: StatementHead, stats: LineStats) => ({
  id: String(head._id),
  documentCode: head.documentCode,
  title: statementTitle(head.vendorName, head.month, head.year),
  vendor: head.vendor ? String(head.vendor) : null,
  vendorName: head.vendorName,
  year: head.year,
  month: head.month,
  status: head.status,
  confirmedBy: head.confirmedBy ? String(head.confirmedBy) : null,
  confirmedAt: head.confirmedAt ?? null,
  sourceFileName: head.sourceFileName,
  hasSourceFile: Boolean(head.sourceFile),
  sections: (head.sections ?? []).map((s) => ({
    key: s.key,
    sheetName: s.sheetName,
    lineCount: s.lineCount,
    totalComputed: s.totalComputed,
    totalOriginal: s.totalOriginal,
  })),
  totalAmount: head.totalAmount,
  // DEV-133 đợt 6 (thêm trường, không đổi trường cũ): trạng thái đối chiếu tháng.
  reconciliationStatus: head.reconciliation?.status ?? "OPEN",
  ...stats,
  createdBy: head.createdBy ? String(head.createdBy) : null,
  createdAt: head.createdAt,
  updatedAt: head.updatedAt,
});

/** Tóm tắt mới nhất của 1 bảng kê (đọc lại sau khi ghi). */
const summaryById = async (id: Types.ObjectId | string) => {
  const head = (await SupplierStatement.findById(id).lean()) as unknown as StatementHead;
  return toSummary(head, statsOf(await loadLines(head._id)));
};

export interface ListStatementsQuery {
  year?: number;
  vendor?: string;
}

export const listSupplierStatementsService = async (query: ListStatementsQuery) => {
  const filter: Record<string, unknown> = { isActive: true };
  if (query.year !== undefined) filter.year = query.year;
  if (query.vendor) filter.vendor = new Types.ObjectId(query.vendor);
  const heads = (await SupplierStatement.find(filter).sort({ year: -1, month: -1 }).lean()) as unknown as StatementHead[];
  if (!heads.length) return [];

  // Đếm dòng / cảnh báo / chưa gán khoa ngay trong DB (danh sách không trả dòng chi tiết).
  const counts = await SupplierStatementLine.aggregate<{ _id: Types.ObjectId } & LineStats>([
    { $match: { statement: { $in: heads.map((h) => h._id) } } },
    {
      $group: {
        _id: "$statement",
        lineCount: { $sum: 1 },
        warningCount: { $sum: { $size: { $ifNull: ["$warnings", []] } } },
        unassignedCount: { $sum: { $cond: [{ $eq: [{ $size: { $ifNull: ["$allocations", []] } }, 0] }, 1, 0] } },
      },
    },
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c]));
  return heads.map((h) => {
    const c = byId.get(String(h._id));
    return toSummary(h, { lineCount: c?.lineCount ?? 0, warningCount: c?.warningCount ?? 0, unassignedCount: c?.unassignedCount ?? 0 });
  });
};

export interface StatementDetailQuery {
  section?: StatementSectionKey;
  department?: string;
  group?: StatementItemGroup;
}

export const getSupplierStatementDetailService = async (id: string, query: StatementDetailQuery) => {
  const head = await getStatementOrFail(id);
  const allLines = await loadLines(head._id);

  // Tổng theo khoa / nhóm tính trên TOÀN bảng kê (không theo bộ lọc dòng) — số đầu trang luôn là số cả tháng.
  const departmentTotals = new Map<string, number>();
  const groupTotals = new Map<string, number>();
  let unassignedAmount = 0;
  for (const line of allLines) {
    groupTotals.set(line.group, (groupTotals.get(line.group) ?? 0) + line.amount);
    if (!line.allocations.length) unassignedAmount += line.amount;
    for (const a of line.allocations) {
      const key = String(a.department);
      departmentTotals.set(key, (departmentTotals.get(key) ?? 0) + a.amount);
    }
  }

  const departments = await Department.find({ _id: { $in: [...departmentTotals.keys()] } })
    .select("code name shortName isActive")
    .lean();
  const userIds = [head.createdBy, head.updatedBy, head.confirmedBy].filter(Boolean);
  const users = await User.find({ _id: { $in: userIds } }).select("fullName username").lean();

  const lines = allLines
    .filter((l) => !query.section || l.section === query.section)
    .filter((l) => !query.group || l.group === query.group)
    .filter((l) => !query.department || l.allocations.some((a) => String(a.department) === query.department))
    .map((l) => ({ ...l, rowKey: lineRowKey(l) }));

  return {
    ...toSummary(head, statsOf(allLines)),
    updatedBy: head.updatedBy ? String(head.updatedBy) : null,
    lines,
    departmentTotals: [...departmentTotals.entries()]
      .map(([department, amount]) => ({ department, amount }))
      .sort((a, b) => b.amount - a.amount),
    groupTotals: [...groupTotals.entries()].map(([group, amount]) => ({ group, amount })).sort((a, b) => b.amount - a.amount),
    unassignedAmount,
    departments: Object.fromEntries(
      departments.map((d: any) => [String(d._id), { code: d.code, name: d.name, shortName: d.shortName ?? null, isActive: d.isActive !== false }]),
    ),
    users: Object.fromEntries(users.map((u: any) => [String(u._id), { fullName: u.fullName ?? null, username: u.username }])),
  };
};

/* =========================================================================
   XEM TRƯỚC / NHẬP
========================================================================= */

export interface StatementUploadInput {
  buffer: Buffer;
  fileName: string;
  vendorId?: string;
}

/** Xem trước: KHÔNG ghi DB. Báo thêm bảng kê cùng tháng đang có (nháp → sẽ ghi đè; đã xác nhận → sẽ bị chặn). */
export const previewSupplierStatementService = async ({ buffer, fileName, vendorId }: StatementUploadInput) => {
  const vendor = vendorId ? await getActiveVendorOrFail(vendorId) : null;
  const preview = await buildPreview(buffer, fileName, vendor?.id);
  // `linkCount` (DEV-151, L4-04): số liên kết đối chiếu đang có — > 0 thì nhập đè bị chặn (409), giao diện báo trước.
  let existing: { id: string; documentCode: string; status: string; linkCount: number } | null = null;
  if (vendor && preview.year !== null && preview.month !== null) {
    const head = await findActiveStatement(vendor.id, preview.year, preview.month);
    if (head) {
      existing = {
        id: String(head._id),
        documentCode: head.documentCode ?? "",
        status: statusOf(head),
        linkCount: await SupplierStatementMatch.countDocuments({ statement: head._id }),
      };
    }
  }
  return { ...preview, vendor, existing };
};

/** Danh sách lỗi gọn để trả kèm 400 (tối đa 20). */
const previewErrors = (preview: StatementPreview): string[] => [
  ...preview.issues.filter((i) => i.level === "error").map((i) => i.message),
  ...preview.lines.flatMap((l) => l.errors.map((e) => `${l.section} hàng ${l.rowNumber}: ${e}`)),
].slice(0, 20);

const conflictBecauseOfLinks = (documentCode: string, month: number, year: number, vendorName: string, linkCount: number) =>
  ApiError.conflict(
    `Bảng kê tháng ${monthLabel(month, year)} của ${vendorName} (${documentCode}) đang có ${linkCount} liên kết đối chiếu với giấy tờ. ` +
      "Nhập đè sẽ xoá hết các liên kết này và mọi chỉnh sửa khoa/nhóm/ghi chú đã làm tay trên bản nháp. " +
      "Nếu thật sự muốn làm lại từ đầu, hãy xoá bản nháp này rồi nhập lại.",
  );

export interface ImportStatementInput extends StatementUploadInput {
  vendorId: string;
  mimeType: string;
  fileSize: number;
  userId: Types.ObjectId | string;
}

/**
 * Xoá bản ghi `Upload` + file trên đĩa của file gốc bị thay (mỗi lần nhập tạo `Upload` riêng nên không bảng kê nào khác dùng chung).
 * Chạy SAU khi transaction đã commit; lỗi chỉ log — bảng kê đã lưu đúng, file thừa không được làm hỏng việc nhập.
 */
const removeSupersededSourceFile = async (uploadId: Types.ObjectId | string) => {
  try {
    const upload = await Upload.findByIdAndDelete(uploadId);
    if (upload?.fileUrl) await fs.unlink(resolveUploadedFilePath(upload.fileUrl)).catch(() => undefined);
  } catch (err) {
    logger.error(`[Bảng kê] Không dọn được file gốc cũ "${uploadId}":`, err);
  }
};

/**
 * Lưu NHÁP (DEV-130 mục 3.4): chưa có tháng này → tạo mới; đang là nháp → ghi đè (thay toàn bộ dòng); đã xác nhận → 409.
 * File gốc lưu vào thư mục uploads + bản ghi `Upload`, trỏ từ `sourceFile`.
 */
export const importSupplierStatementService = async (input: ImportStatementInput) => {
  const vendor = await getActiveVendorOrFail(input.vendorId);
  const preview = await buildPreview(input.buffer, input.fileName, vendor.id);
  if (!preview.canSave) {
    throw ApiError.badRequest("Bảng kê còn lỗi, chưa thể lưu", previewErrors(preview));
  }
  const ownerDepartment = await getOwnerDepartmentId();
  const metaInput = buildStatementMetaInput(preview, vendor);

  // Ghi file trước (ngoài transaction); transaction lỗi thì xoá file vừa ghi.
  const fileUrl = `/uploads/${Date.now()}-${path.basename(input.fileName)}`;
  const filePath = resolveUploadedFilePath(fileUrl);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, input.buffer);

  try {
    const { id, replaced, previousSourceFile } = await withTransaction(async (session) => {
      const [upload] = await Upload.create(
        [{ fileName: input.fileName, fileUrl, fileSize: input.fileSize, mimeType: input.mimeType, uploadedBy: input.userId, isUsed: true }],
        { session },
      );
      const meta = parseStatementMeta({ ...metaInput, sourceFile: upload._id });

      const existing = await findActiveStatement(vendor.id, meta.year, meta.month, session);
      if (existing) {
        if (statusOf(existing) !== "DRAFT") {
          throw ApiError.conflict(
            `Bảng kê tháng ${monthLabel(meta.month, meta.year)} của ${vendor.name} đã xác nhận (${existing.documentCode}). Cần quản trị viên huỷ xác nhận trước khi nhập lại.`,
          );
        }
        // DEV-151 (L4-04, user chốt 2026-12-13): nhập đè tạo lại toàn bộ dòng (id mới) nên liên kết đối chiếu của dòng cũ
        // (kể cả loại GENERATED chỉ script mới tạo lại được) sẽ mất — chặn thay vì xoá âm thầm.
        const linkCount = await SupplierStatementMatch.countDocuments({ statement: existing._id }, { session });
        if (linkCount > 0) throw conflictBecauseOfLinks(existing.documentCode ?? "", meta.month, meta.year, vendor.name, linkCount);
        const previousSourceFile = existing.sourceFile ?? null; // đọc TRƯỚC khi ghi đè (DEV-144 B4)
        await saveHeadIfUnchanged(existing, { ...headFields(meta), updatedBy: input.userId }, session);
        await SupplierStatementLine.deleteMany({ statement: existing._id }, { session });
        await SupplierStatementLine.insertMany(lineDocs(existing._id, meta), { session });
        await auditStatement(
          "STATEMENT_IMPORT",
          input.userId,
          `Nhập đè bản nháp ${existing.documentCode} (${vendor.name}, tháng ${monthLabel(meta.month, meta.year)}) từ file "${input.fileName}"`,
          session,
        );
        return { id: existing._id, replaced: true, previousSourceFile };
      }

      const createdAt = new Date();
      // Mã `BK-…` giữ dãy số cũ: Counter `STATEMENT-<khoa>-<năm>` (DEV-133 đợt 2).
      const documentCode = await generateSupplierStatementCode(ownerDepartment, createdAt);
      const [created] = await SupplierStatement.create(
        [{ documentCode, ...headFields(meta), ownerDepartment, createdBy: input.userId, updatedBy: input.userId }],
        { session },
      );
      await SupplierStatementLine.insertMany(lineDocs(created._id as Types.ObjectId, meta), { session });
      await auditStatement(
        "STATEMENT_IMPORT",
        input.userId,
        `Nhập bảng kê ${documentCode} (${vendor.name}, tháng ${monthLabel(meta.month, meta.year)}) từ file "${input.fileName}"`,
        session,
      );
      return { id: created._id as Types.ObjectId, replaced: false, previousSourceFile: null };
    });
    // DEV-144 (B4): bản nháp bị ghi đè đã trỏ sang file mới → file gốc cũ không còn ai dùng; dọn sau khi transaction commit.
    if (previousSourceFile) await removeSupersededSourceFile(previousSourceFile);
    return { ...(await summaryById(id)), replaced };
  } catch (err: any) {
    await fs.unlink(filePath).catch(() => undefined);
    if (err?.code === 11000) {
      throw ApiError.conflict("Bảng kê tháng này vừa được người khác nhập. Hãy tải lại danh sách.");
    }
    throw err;
  }
};

/* =========================================================================
   XÁC NHẬN / HUỶ XÁC NHẬN / XOÁ NHÁP
========================================================================= */

export const confirmSupplierStatementService = async (id: string, userId: Types.ObjectId | string) => {
  const head = await getStatementOrFail(id);
  assertDraft(head, "xác nhận lại");
  // parseStatementMeta chặn khi còn dòng chưa gán khoa (DEV-130 mục 3.3).
  const meta = parseStatementMeta({ ...toMetaInput(head, await loadLines(head._id)), status: "CONFIRMED", confirmedBy: userId, confirmedAt: new Date() });
  await withTransaction(async (session) => {
    await saveHeadIfUnchanged(head, { status: meta.status, confirmedBy: meta.confirmedBy, confirmedAt: meta.confirmedAt, updatedBy: userId }, session);
    await auditStatement("STATEMENT_CONFIRM", userId, `Xác nhận ${statementLabel(head)}`, session);
  });
  return summaryById(head._id);
};

export const unconfirmSupplierStatementService = async (id: string, userId: Types.ObjectId | string, isAdmin: boolean) => {
  // DEV-130 mục 12.3: chỉ ADMIN. Kiểm trước khi nạp để người không có quyền không dò được bảng kê nào tồn tại.
  if (!isAdmin) throw ApiError.forbidden("Chỉ quản trị viên được huỷ xác nhận bảng kê");
  const head = await getStatementOrFail(id);
  if (statusOf(head) !== "CONFIRMED") throw ApiError.conflict("Bảng kê chưa xác nhận");
  if (head.reconciliation?.status === "LOCKED") {
    throw ApiError.conflict("Đối chiếu tháng này đã chốt. Cần huỷ chốt đối chiếu trước khi huỷ xác nhận bảng kê.");
  }
  parseStatementMeta({ ...toMetaInput(head, await loadLines(head._id)), status: "DRAFT", confirmedBy: null, confirmedAt: null });
  // Tên + giờ người xác nhận cũ sẽ bị xoá ở đầu bảng kê → giữ lại trong nhật ký.
  const previous = await describeActor(head.confirmedBy, head.confirmedAt);
  await withTransaction(async (session) => {
    await saveHeadIfUnchanged(head, { status: "DRAFT", confirmedBy: null, confirmedAt: null, updatedBy: userId }, session);
    await auditStatement("STATEMENT_UNCONFIRM", userId, `Huỷ xác nhận ${statementLabel(head)} (đã xác nhận bởi ${previous})`, session);
  });
  return summaryById(head._id);
};

/** Xoá mềm bản NHÁP (đã xác nhận thì phải huỷ xác nhận trước). File gốc + dòng giữ lại (lịch sử). */
export const deleteSupplierStatementService = async (id: string, userId: Types.ObjectId | string) => {
  const head = await getStatementOrFail(id);
  assertDraft(head, "xoá");
  await withTransaction(async (session) => {
    await saveHeadIfUnchanged(head, { isActive: false, deletedBy: userId, deletedAt: new Date() }, session);
    await auditStatement("STATEMENT_DELETE", userId, `Xoá bản nháp ${statementLabel(head)}`, session);
  });
  return { id: String(head._id), documentCode: head.documentCode };
};

/* =========================================================================
   SỬA 1 DÒNG (+ "Nhớ cho lần sau")
========================================================================= */

export interface UpdateStatementLineInput {
  departmentIds?: string[];
  group?: StatementItemGroup;
  note?: string;
  /** Thêm tên phòng (các phần chưa có trong tên gọi khác của khoa nào) vào tên gọi khác của khoa đã chọn. */
  rememberAlias?: boolean;
}

const allocate = (line: StatementLine, departmentIds: string[]) => {
  const shares = splitAmountEvenly(line.amount, departmentIds.length);
  return departmentIds.map((department, i) => ({ department: new Types.ObjectId(department), amount: shares[i] }));
};

const withoutUnassignedWarning = (warnings: string[]) => warnings.filter((w) => !STATEMENT_UNASSIGNED_WARNING.test(w));

/**
 * Sửa khoa / nhóm / ghi chú của 1 dòng khi bảng kê còn nháp. `departmentIds` thay toàn bộ phần chia (chia đều theo
 * thứ tự, phần lẻ vào khoa đầu); `[]` = bỏ gán. `rememberAlias` (user chốt 2026-12-04: làm ngay ở API bảng kê, quyền
 * SUPPLIER_STATEMENT_UPDATE) chỉ THÊM tên gọi khác, vẫn chặn tên đã thuộc khoa khác; các dòng chưa gán khác trong
 * bảng kê này có tên phòng nay nhận ra được thì được gán luôn.
 */
export const updateSupplierStatementLineService = async (
  id: string,
  rowKey: string,
  input: UpdateStatementLineInput,
  userId: Types.ObjectId | string,
) => {
  const head = await getStatementOrFail(id);
  assertDraft(head, "sửa");
  const current = parseStatementMeta(toMetaInput(head, await loadLines(head._id)));
  const lines = current.lines.map((l) => ({ ...l, allocations: [...l.allocations], warnings: [...l.warnings] }));
  const line = lines.find((l) => lineRowKey(l) === rowKey);
  if (!line) throw ApiError.notFound(`Không có dòng ${rowKey} trong bảng kê`);

  let rememberTarget: string | null = null;
  if (input.departmentIds !== undefined) {
    const ids = [...new Set(input.departmentIds)];
    if (ids.length) {
      const found = await Department.countDocuments({ _id: { $in: ids }, isActive: true });
      if (found !== ids.length) throw ApiError.badRequest("Có khoa/phòng không tồn tại hoặc đã bị xoá");
    }
    line.allocations = allocate(line, ids);
    line.warnings = ids.length
      ? withoutUnassignedWarning(line.warnings)
      : line.warnings.some((w) => STATEMENT_UNASSIGNED_WARNING.test(w))
        ? line.warnings
        : [...line.warnings, "Chưa gán khoa (đã bỏ gán)"];
    if (input.rememberAlias) {
      if (ids.length !== 1) throw ApiError.badRequest("\"Nhớ cho lần sau\" chỉ dùng khi chọn đúng 1 khoa");
      if (!line.rawDepartment) throw ApiError.badRequest("Dòng không có tên phòng để nhớ");
      rememberTarget = ids[0];
    }
  } else if (input.rememberAlias) {
    throw ApiError.badRequest("\"Nhớ cho lần sau\" cần chọn khoa cho dòng");
  }
  if (input.group !== undefined) {
    if (!STATEMENT_ITEM_GROUP_KEYS.includes(input.group)) throw ApiError.badRequest("Nhóm mặt hàng không hợp lệ");
    line.group = input.group;
  }
  if (input.note !== undefined) line.note = input.note;

  // Nhớ tên: chỉ các phần tên phòng CHƯA thuộc khoa nào (phần đã nhận ra / đang trùng nhiều khoa thì không động tới).
  let rememberedAliases: string[] = [];
  const autoAssignedRowKeys: string[] = [];
  if (rememberTarget) {
    const index = await loadDepartmentAliasIndex();
    rememberedAliases = splitRawDepartments(line.rawDepartment).filter((part) => !index.has(aliasKey(part)));
    if (rememberedAliases.length) {
      await assertAliasesAvailable(rememberedAliases, rememberTarget);
      for (const alias of rememberedAliases) {
        index.set(aliasKey(alias), [{ id: rememberTarget, code: "", aliases: [] }]);
      }
      for (const other of lines) {
        if (other === line || other.allocations.length || !other.rawDepartment) continue;
        const resolution = resolveDepartments(other.rawDepartment, index);
        if (resolution.unmatched.length || resolution.ambiguous.length || !resolution.departmentIds.length) continue;
        other.allocations = allocate(other, resolution.departmentIds);
        other.warnings = withoutUnassignedWarning(other.warnings);
        autoAssignedRowKeys.push(lineRowKey(other));
      }
    }
  }

  const meta = parseStatementMeta({ ...current, lines });
  const changed = new Set([rowKey, ...autoAssignedRowKeys]);
  await withTransaction(async (session) => {
    if (rememberTarget && rememberedAliases.length) {
      await Department.updateOne({ _id: rememberTarget, isActive: true }, { $push: { aliases: { $each: rememberedAliases } } }, { session });
    }
    // Chạm đầu bảng kê = khoá lạc quan cho cả bảng kê (người khác đang sửa dòng khác sẽ nhận 409).
    await saveHeadIfUnchanged(head, { updatedBy: userId }, session);
    await auditStatement(
      "STATEMENT_LINE_UPDATE",
      userId,
      `Sửa dòng ${rowKey} của ${statementLabel(head)}` +
        (input.departmentIds !== undefined ? ` — khoa: ${input.departmentIds.length ? `${input.departmentIds.length} khoa` : "bỏ gán"}` : "") +
        (input.group !== undefined ? ` — nhóm: ${input.group}` : "") +
        (input.note !== undefined ? " — ghi chú" : "") +
        (rememberedAliases.length ? ` — nhớ tên phòng: ${rememberedAliases.join(", ")}` : "") +
        (autoAssignedRowKeys.length ? ` — tự gán thêm ${autoAssignedRowKeys.length} dòng` : ""),
      session,
    );
    for (const l of meta.lines.filter((x) => changed.has(lineRowKey(x)))) {
      const saved = await SupplierStatementLine.findOneAndUpdate(
        { statement: head._id, section: l.section as StatementSectionKey, rowNumber: l.rowNumber },
        { $set: { allocations: l.allocations, warnings: l.warnings, group: l.group, note: l.note } },
        { session, returnDocument: "after", projection: { _id: 1 } },
      );
      // DEV-133 đợt 6: bỏ liên kết đối chiếu của khoa không còn trong phần chia của dòng.
      if (saved) {
        await SupplierStatementMatch.deleteMany(
          { statement: head._id, line: saved._id as Types.ObjectId, department: { $nin: l.allocations.map((a) => new Types.ObjectId(String(a.department))) } },
          { session },
        );
      }
    }
  });

  const updated = meta.lines.find((l) => lineRowKey(l) === rowKey)!;
  return { line: { ...updated, rowKey }, rememberedAliases, autoAssignedRowKeys, summary: await summaryById(head._id) };
};

/* =========================================================================
   FILE GỐC
========================================================================= */

export const getSupplierStatementSourceFileService = async (id: string) => {
  const head = await getStatementOrFail(id);
  if (!head.sourceFile) throw ApiError.notFound("Bảng kê này không có file gốc");
  const upload = await Upload.findOne({ _id: head.sourceFile, isDeleted: { $ne: true } }).lean();
  if (!upload?.fileUrl || !upload.fileName) throw ApiError.notFound("File gốc không còn trên hệ thống");
  const filePath = resolveUploadedFilePath(upload.fileUrl);
  try {
    await fs.access(filePath);
  } catch {
    throw ApiError.notFound("File gốc không còn trên hệ thống");
  }
  return { filePath, fileName: upload.fileName };
};

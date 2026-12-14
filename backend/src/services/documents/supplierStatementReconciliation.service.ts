// services/documents/supplierStatementReconciliation.service.ts
//
// DEV-133 đợt 6 (2026-12-05) — ĐỐI CHIẾU CUỐI THÁNG bảng kê công nợ ↔ giấy tờ (giấy đề xuất + biên bản).
// API: `/api/supplier-statements/:id/reconciliation…`, quyền `SUPPLIER_STATEMENT_RECONCILE` (huỷ chốt: phải là ADMIN).
// Phần ghép thuần ở `supplierStatementReconcile.ts`.
//
// Lưu trữ (`SupplierStatementMatch`, mỗi phần = dòng × khoa tối đa 1 bản):
//   GENERATED  liên kết của giấy tạo từ chính dòng đó (script đợt 4)
//   MANUAL     người dùng ghép tay; `documents: []` = xác nhận "dòng này không có giấy" (không gợi ý nữa)
//   AUTO       gợi ý của máy được lưu lại khi CHỐT
// Khi chưa chốt, phần chưa có liên kết lưu được máy gợi ý mỗi lần xem (SUGGESTED, không ghi DB). Chốt = lưu gợi ý +
// khoá sửa; chỉ ADMIN huỷ chốt.
//
// Quyền xem: người có RECONCILE thấy TÓM TẮT giấy mọi khoa (mã, ngày, khoa, nội dung, tiền) ngay trong trang này;
// KHÔNG mở rộng quyền ở module Tài liệu (user chốt 2026-12-05).

import { Types } from "mongoose";
import ExcelJS from "exceljs";
import { Buffer } from "buffer";
import Department from "../../models/departments/department.model";
import { Document, DocumentCategory } from "../../models/documents/document.model";
import { SupplierStatement } from "../../models/supplierStatements/supplierStatement.model";
import { SupplierStatementLine } from "../../models/supplierStatements/supplierStatementLine.model";
import { SupplierStatementMatch } from "../../models/supplierStatements/supplierStatementMatch.model";
import { User } from "../../models/users/user.model";
import type { StatementMatchOrigin } from "../../interfaces/supplierStatements/supplierStatement.interface";
import ApiError from "../../shared/errors/ApiError";
import { withTransaction } from "../../shared/utils/withTransaction";
import {
  auditStatement,
  describeActor,
  getStatementOrFail,
  lineRowKey,
  saveHeadIfUnchanged,
  statementLabel,
  type StatementHead,
} from "./supplierStatement.service";
import {
  KIND_EXPECTED_SUBTYPE,
  RECONCILE_SUBTYPES,
  RECONCILE_WORKFLOW_STATUSES,
  documentDayNumber,
  lineDayNumber,
  lineKindOf,
  reconcileStatement,
  type ReconcileDocument,
  type ReconcileKind,
  type ReconcilePart,
} from "./supplierStatementReconcile";

export const DEFAULT_WINDOW_DAYS = 3;
export const MAX_WINDOW_DAYS = 15;
const DAY_MS = 86_400_000;

const monthLabel = (month: number, year: number) => `${String(month).padStart(2, "0")}/${year}`;
const partKey = (lineId: string, department: string) => `${lineId}|${department}`;
const statusOfReconciliation = (head: StatementHead) => head.reconciliation?.status ?? "OPEN";

/* =========================================================================
   NẠP DỮ LIỆU + TÍNH
========================================================================= */

interface LoadedLine {
  _id: Types.ObjectId;
  section: string;
  rowNumber: number;
  date: Date;
  rawDepartment: string;
  description: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  group: string;
  allocations: { department: Types.ObjectId; amount: number }[];
}

interface PartInfo extends ReconcilePart {
  line: LoadedLine;
}

const num = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};

/** Tiền của giấy: `meta.totalAmount`, không có thì cộng `totalPrice` các hạng mục, không có nữa thì 0. */
const documentAmount = (meta: any): number => {
  const total = num(meta?.totalAmount);
  if (total !== null) return total;
  if (Array.isArray(meta?.items)) return meta.items.reduce((a: number, it: any) => a + (num(it?.totalPrice) ?? 0), 0);
  return 0;
};

const itemNames = (meta: any): string[] =>
  Array.isArray(meta?.items) ? meta.items.map((it: any) => String(it?.deviceName ?? it?.description ?? "").trim()).filter(Boolean) : [];

const effectiveDate = (doc: any): Date => new Date(doc.serviceDate ?? doc.createdAt);

/** Id giấy đang được liên kết ở bảng kê KHÁC còn hoạt động — không đem ra gợi ý / ghép tay ở bảng kê này. */
const documentsTakenElsewhere = async (statementId: Types.ObjectId, documentIds: Types.ObjectId[]): Promise<Set<string>> => {
  if (!documentIds.length) return new Set();
  const others = await SupplierStatementMatch.find({ statement: { $ne: statementId }, documents: { $in: documentIds } })
    .select("statement documents")
    .lean();
  if (!others.length) return new Set();
  const active = new Set(
    (await SupplierStatement.find({ _id: { $in: [...new Set(others.map((m) => String(m.statement)))] }, isActive: true }).select("_id").lean()).map(
      (s) => String(s._id),
    ),
  );
  const wanted = new Set(documentIds.map(String));
  const taken = new Set<string>();
  for (const m of others) {
    if (!active.has(String(m.statement))) continue;
    for (const d of m.documents) if (wanted.has(String(d))) taken.add(String(d));
  }
  return taken;
};

const computeReconciliation = async (head: StatementHead, windowDays: number) => {
  const lines = (await SupplierStatementLine.find({ statement: head._id }).lean()) as unknown as LoadedLine[];
  const persisted = await SupplierStatementMatch.find({ statement: head._id }).lean();
  const persistedByKey = new Map(persisted.map((m) => [partKey(String(m.line), String(m.department)), m]));

  const parts: PartInfo[] = [];
  for (const line of lines) {
    const kind = lineKindOf(line.section, line.group, line.description);
    for (const a of line.allocations ?? []) {
      const key = partKey(String(line._id), String(a.department));
      const saved = persistedByKey.get(key);
      parts.push({
        key,
        lineId: String(line._id),
        department: String(a.department),
        day: lineDayNumber(new Date(line.date)),
        description: line.description,
        quantity: line.quantity ?? null,
        amount: a.amount,
        kind,
        persisted: saved ? { origin: saved.origin as StatementMatchOrigin, documents: saved.documents.map(String) } : undefined,
        line,
      });
    }
  }

  // Giấy trong khoảng [đầu tháng − cửa sổ, cuối tháng + cửa sổ] (nới thêm 1 ngày vì giờ Việt Nam), + giấy mà liên kết đã lưu trỏ tới.
  const monthStartDay = Date.UTC(head.year, head.month - 1, 1) / DAY_MS;
  const monthEndDay = Date.UTC(head.year, head.month, 1) / DAY_MS; // ngày đầu tháng sau
  const from = new Date((monthStartDay - windowDays - 1) * DAY_MS);
  const to = new Date((monthEndDay + windowDays + 1) * DAY_MS);
  const persistedDocIds = [...new Set(persisted.flatMap((m) => m.documents.map(String)))];
  const rawDocs = await Document.find({
    isActive: true,
    category: { $in: [DocumentCategory.PROPOSAL, DocumentCategory.REPORT] },
    subType: { $in: RECONCILE_SUBTYPES },
    workflowStatus: { $in: RECONCILE_WORKFLOW_STATUSES }, // DEV-151 (L4-01)
    $or: [
      { serviceDate: { $gte: from, $lt: to } },
      { createdAt: { $gte: from, $lt: to } },
      { _id: { $in: persistedDocIds.map((id) => new Types.ObjectId(id)) } },
    ],
  })
    .select("documentCode category subType title department serviceDate createdAt workflowStatus referenceTo meta")
    .lean();

  const persistedSet = new Set(persistedDocIds);
  const taken = await documentsTakenElsewhere(
    head._id,
    rawDocs.filter((d) => !persistedSet.has(String(d._id))).map((d) => d._id as Types.ObjectId),
  );
  const firstDay = monthStartDay - windowDays;
  const lastDay = monthEndDay - 1 + windowDays;
  const docs = rawDocs.filter((d) => {
    const id = String(d._id);
    if (persistedSet.has(id)) return true;
    if (taken.has(id)) return false;
    const day = documentDayNumber(effectiveDate(d));
    return day >= firstDay && day <= lastDay;
  });

  const reconcileDocs: ReconcileDocument[] = docs.map((d: any) => ({
    id: String(d._id),
    department: String(d.department),
    subType: d.subType,
    day: documentDayNumber(effectiveDate(d)),
    amount: documentAmount(d.meta),
    names: [...itemNames(d.meta), ...(Array.isArray(d.meta?.items) ? d.meta.items.map((it: any) => String(it?.note ?? "")) : []), d.title ?? ""],
    quantities: Array.isArray(d.meta?.items) ? d.meta.items.map((it: any) => num(it?.quantity)).filter((q: number | null): q is number => q !== null) : [],
    referenceTo: (d.referenceTo ?? []).map(String),
  }));
  const monthDocumentIds = new Set(
    reconcileDocs.filter((d) => d.day >= monthStartDay && d.day < monthEndDay).map((d) => d.id),
  );

  const locked = statusOfReconciliation(head) === "LOCKED";
  const result = reconcileStatement({ parts, documents: reconcileDocs, monthDocumentIds, windowDays, suggest: !locked });
  return { parts, docs, reconcileDocs, result, locked };
};

/* =========================================================================
   DỰNG KẾT QUẢ TRẢ VỀ
========================================================================= */

const KIND_LABEL: Record<ReconcileKind, string> = {
  INK_REFILL: "Sạc mực",
  INK_PART: "Linh kiện máy in",
  REPAIR_SERVICE: "Sửa chữa",
  REPAIR_PART: "Linh kiện máy tính",
  PROCUREMENT: "Dự trù",
};

export const reconciliationView = async (head: StatementHead, windowDays: number) => {
  const { parts, docs, reconcileDocs, result, locked } = await computeReconciliation(head, windowDays);
  const amountById = new Map(reconcileDocs.map((d) => [d.id, d.amount]));
  const partByKey = new Map(parts.map((p) => [p.key, p]));

  const toPart = (p: PartInfo) => {
    const assignment = result.assignments.get(p.key)!;
    return {
      key: p.key,
      lineId: p.lineId,
      rowKey: lineRowKey(p.line),
      department: p.department,
      date: p.line.date,
      rawDepartment: p.line.rawDepartment ?? "",
      description: p.line.description,
      unit: p.line.unit ?? "",
      quantity: p.line.quantity ?? null,
      unitPrice: p.line.unitPrice ?? null,
      lineAmount: p.line.amount,
      amount: p.amount,
      splitCount: p.line.allocations.length,
      group: p.line.group,
      kind: p.kind,
      kindLabel: KIND_LABEL[p.kind],
      expectedSubType: KIND_EXPECTED_SUBTYPE[p.kind],
      documents: assignment.documents,
      origin: assignment.origin,
    };
  };

  const groups = result.groups.map((g, i) => ({
    id: `G${i + 1}`,
    department: g.department,
    status: g.status,
    statementAmount: g.statementAmount,
    documentAmount: g.documentAmount,
    difference: g.difference,
    parts: g.partKeys.map((k) => toPart(partByKey.get(k)!)),
    documents: g.documentIds,
  }));

  // Tổng theo khoa: bảng kê = các phần của khoa; giấy = các giấy có mặt trong nhóm của khoa (ghép được hoặc "không có dòng").
  const byDept = new Map<
    string,
    { statementAmount: number; documentAmount: number; partCount: number; unmatchedPartCount: number; mismatchedGroupCount: number; unmatchedDocumentCount: number }
  >();
  const dept = (id: string) => {
    let row = byDept.get(id);
    if (!row) byDept.set(id, (row = { statementAmount: 0, documentAmount: 0, partCount: 0, unmatchedPartCount: 0, mismatchedGroupCount: 0, unmatchedDocumentCount: 0 }));
    return row;
  };
  for (const g of groups) {
    const row = dept(g.department);
    row.statementAmount += g.statementAmount;
    row.documentAmount += g.documentAmount;
    row.partCount += g.parts.length;
    if (g.status === "LINE_ONLY") row.unmatchedPartCount += g.parts.length;
    if (g.status === "AMOUNT_MISMATCH") row.mismatchedGroupCount += 1;
    if (g.status === "DOCUMENT_ONLY") row.unmatchedDocumentCount += g.documents.length;
  }
  const departments = [...byDept.entries()]
    .map(([department, r]) => ({ department, ...r, difference: r.statementAmount - r.documentAmount }))
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || b.statementAmount - a.statementAmount);

  const count = (status: string) => groups.filter((g) => g.status === status);
  const summary = {
    statementAmount: groups.reduce((a, g) => a + g.statementAmount, 0),
    documentAmount: groups.reduce((a, g) => a + g.documentAmount, 0),
    difference: groups.reduce((a, g) => a + g.difference, 0),
    partCount: parts.length,
    matchedPartCount: count("MATCHED").reduce((a, g) => a + g.parts.length, 0),
    mismatchedPartCount: count("AMOUNT_MISMATCH").reduce((a, g) => a + g.parts.length, 0),
    unmatchedPartCount: count("LINE_ONLY").reduce((a, g) => a + g.parts.length, 0),
    unmatchedDocumentCount: count("DOCUMENT_ONLY").reduce((a, g) => a + g.documents.length, 0),
    suggestedPartCount: parts.filter((p) => result.assignments.get(p.key)!.origin === "SUGGESTED").length,
  };

  const deptIds = new Set<string>([...departments.map((d) => d.department), ...docs.map((d: any) => String(d.department))]);
  const deptRows = await Department.find({ _id: { $in: [...deptIds] } }).select("code name shortName").lean();
  const lockedBy = head.reconciliation?.lockedBy ?? null;
  const users = lockedBy ? await User.find({ _id: lockedBy }).select("fullName username").lean() : [];

  return {
    statement: {
      id: String(head._id),
      documentCode: head.documentCode,
      vendorName: head.vendorName,
      year: head.year,
      month: head.month,
      status: head.status,
      totalAmount: head.totalAmount,
    },
    reconciliation: {
      status: statusOfReconciliation(head),
      lockedBy: lockedBy ? String(lockedBy) : null,
      lockedAt: head.reconciliation?.lockedAt ?? null,
      // Sửa/chốt chỉ khi bảng kê đã xác nhận (nháp còn đổi dòng) và chưa chốt.
      canEdit: head.status === "CONFIRMED" && !locked,
    },
    windowDays,
    summary,
    departments,
    groups,
    // Tóm tắt giấy (mọi giấy được xét, kể cả giấy chưa ghép — để chọn khi ghép tay).
    documents: Object.fromEntries(
      docs.map((d: any) => [
        String(d._id),
        {
          id: String(d._id),
          documentCode: d.documentCode ?? "",
          category: d.category,
          subType: d.subType,
          title: d.title ?? "",
          department: String(d.department),
          date: effectiveDate(d),
          content: itemNames(d.meta).join(", ").slice(0, 200),
          amount: amountById.get(String(d._id)) ?? 0,
          workflowStatus: d.workflowStatus ?? null,
          referenceTo: (d.referenceTo ?? []).map(String),
        },
      ]),
    ),
    departmentsInfo: Object.fromEntries(
      deptRows.map((d: any) => [String(d._id), { code: d.code, name: d.name, shortName: d.shortName ?? null }]),
    ),
    users: Object.fromEntries(users.map((u: any) => [String(u._id), { fullName: u.fullName ?? null, username: u.username }])),
  };
};

export type ReconciliationView = Awaited<ReturnType<typeof reconciliationView>>;

/* =========================================================================
   API
========================================================================= */

const assertEditable = (head: StatementHead) => {
  if (head.status !== "CONFIRMED") throw ApiError.conflict("Bảng kê chưa xác nhận — xác nhận bảng kê trước khi đối chiếu.");
  if (statusOfReconciliation(head) === "LOCKED") {
    throw ApiError.conflict("Đối chiếu tháng này đã chốt. Cần quản trị viên huỷ chốt trước khi sửa.");
  }
};

export const getReconciliationService = async (id: string, windowDays = DEFAULT_WINDOW_DAYS) =>
  reconciliationView(await getStatementOrFail(id), windowDays);

export interface MatchInput {
  rowKey: string;
  department: string;
  /** `null` = bỏ liên kết đã lưu (trở về để máy gợi ý); `[]` = xác nhận không có giấy; `[id…]` = ghép tay. */
  documents: string[] | null;
}

/** Sửa tay các cặp ghép (1 lần gửi nhiều phần), trong 1 transaction; chạm đầu bảng kê để 2 người sửa cùng lúc → 409. */
export const updateReconciliationMatchesService = async (
  id: string,
  matches: MatchInput[],
  userId: Types.ObjectId | string,
  windowDays = DEFAULT_WINDOW_DAYS,
) => {
  const head = await getStatementOrFail(id);
  assertEditable(head);

  const lines = await SupplierStatementLine.find({ statement: head._id }).select("section rowNumber allocations").lean();
  const lineByRowKey = new Map(lines.map((l) => [lineRowKey(l), l]));

  const seen = new Set<string>();
  const resolved = matches.map((m) => {
    const line = lineByRowKey.get(m.rowKey);
    if (!line) throw ApiError.notFound(`Không có dòng ${m.rowKey} trong bảng kê`);
    if (!(line.allocations ?? []).some((a) => String(a.department) === m.department)) {
      throw ApiError.badRequest(`Dòng ${m.rowKey} không có phần chia cho khoa đã chọn`);
    }
    const key = partKey(String(line._id), m.department);
    if (seen.has(key)) throw ApiError.badRequest(`Dòng ${m.rowKey} bị gửi trùng cho cùng 1 khoa`);
    seen.add(key);
    return { line: line._id as Types.ObjectId, department: new Types.ObjectId(m.department), documents: m.documents ? [...new Set(m.documents)] : null, rowKey: m.rowKey };
  });

  const docIds = [...new Set(resolved.flatMap((r) => r.documents ?? []))];
  if (docIds.length) {
    const found = await Document.find({
      _id: { $in: docIds },
      isActive: true,
      category: { $in: [DocumentCategory.PROPOSAL, DocumentCategory.REPORT] },
      subType: { $in: RECONCILE_SUBTYPES },
      workflowStatus: { $in: RECONCILE_WORKFLOW_STATUSES }, // DEV-151 (L4-01)
    })
      .select("department documentCode")
      .lean();
    const byId = new Map(found.map((d) => [String(d._id), d]));
    const missing = docIds.filter((d) => !byId.has(d));
    if (missing.length) {
      throw ApiError.badRequest("Có giấy không tồn tại, đã xoá, chưa được duyệt / đã bị từ chối hoặc huỷ, hoặc không phải giấy đề xuất / biên bản thuộc đối chiếu");
    }
    for (const r of resolved) {
      for (const docId of r.documents ?? []) {
        if (String(byId.get(docId)!.department) !== String(r.department)) {
          throw ApiError.badRequest(`Giấy ${byId.get(docId)!.documentCode ?? docId} không cùng khoa với phần dòng ${r.rowKey}`);
        }
      }
    }
    const taken = await documentsTakenElsewhere(head._id, docIds.map((d) => new Types.ObjectId(d)));
    if (taken.size) {
      const codes = [...taken].map((d) => byId.get(d)!.documentCode ?? d).join(", ");
      throw ApiError.conflict(`Giấy đã được ghép ở bảng kê khác: ${codes}`);
    }
  }

  await withTransaction(async (session) => {
    await saveHeadIfUnchanged(head, { updatedBy: userId }, session);
    const unlinked = resolved.filter((r) => r.documents === null).length;
    const noDocument = resolved.filter((r) => r.documents?.length === 0).length;
    const linked = resolved.length - unlinked - noDocument;
    await auditStatement(
      "STATEMENT_RECONCILE_UPDATE",
      userId,
      `Sửa ghép đối chiếu ${statementLabel(head)}: ${linked} phần ghép tay, ${noDocument} phần xác nhận không có giấy, ${unlinked} phần bỏ liên kết`,
      session,
    );
    for (const r of resolved) {
      if (r.documents === null) {
        await SupplierStatementMatch.deleteOne({ statement: head._id, line: r.line, department: r.department }, { session });
      } else {
        await SupplierStatementMatch.updateOne(
          { statement: head._id, line: r.line, department: r.department },
          { $set: { documents: r.documents, origin: "MANUAL", createdBy: userId } },
          { upsert: true, session },
        );
      }
    }
  });
  return reconciliationView(await getStatementOrFail(id), windowDays);
};

/** Chốt: lưu các gợi ý đang hiện (origin AUTO) + khoá sửa. */
export const lockReconciliationService = async (id: string, userId: Types.ObjectId | string, windowDays = DEFAULT_WINDOW_DAYS) => {
  const head = await getStatementOrFail(id);
  assertEditable(head);
  const { result } = await computeReconciliation(head, windowDays);
  const toSave = [...result.assignments.entries()]
    .filter(([, a]) => a.origin === "SUGGESTED")
    .map(([key, a]) => {
      const [line, department] = key.split("|");
      return { statement: head._id, line: new Types.ObjectId(line), department: new Types.ObjectId(department), documents: a.documents.map((d) => new Types.ObjectId(d)), origin: "AUTO" as const, createdBy: userId };
    });

  await withTransaction(async (session) => {
    await saveHeadIfUnchanged(
      head,
      { "reconciliation.status": "LOCKED", "reconciliation.lockedBy": userId, "reconciliation.lockedAt": new Date(), updatedBy: userId },
      session,
    );
    if (toSave.length) await SupplierStatementMatch.insertMany(toSave, { session });
    await auditStatement(
      "STATEMENT_RECONCILE_LOCK",
      userId,
      `Chốt đối chiếu ${statementLabel(head)} (ngày lệch ±${windowDays}, lưu thêm ${toSave.length} liên kết máy gợi ý)`,
      session,
    );
  });
  return reconciliationView(await getStatementOrFail(id), windowDays);
};

/** Huỷ chốt: chỉ ADMIN (giống huỷ xác nhận bảng kê). Liên kết đã lưu giữ nguyên. */
export const unlockReconciliationService = async (id: string, userId: Types.ObjectId | string, isAdmin: boolean) => {
  // Kiểm trước khi nạp để người không có quyền không dò được bảng kê nào tồn tại.
  if (!isAdmin) throw ApiError.forbidden("Chỉ quản trị viên được huỷ chốt đối chiếu");
  const head = await getStatementOrFail(id);
  if (statusOfReconciliation(head) !== "LOCKED") throw ApiError.conflict("Đối chiếu tháng này chưa chốt");
  // Tên + giờ người chốt cũ sẽ bị xoá ở đầu bảng kê → giữ lại trong nhật ký.
  const previous = await describeActor(head.reconciliation?.lockedBy, head.reconciliation?.lockedAt);
  await withTransaction(async (session) => {
    await saveHeadIfUnchanged(
      head,
      { "reconciliation.status": "OPEN", "reconciliation.lockedBy": null, "reconciliation.lockedAt": null, updatedBy: userId },
      session,
    );
    await auditStatement("STATEMENT_RECONCILE_UNLOCK", userId, `Huỷ chốt đối chiếu ${statementLabel(head)} (đã chốt bởi ${previous})`, session);
  });
  return reconciliationView(await getStatementOrFail(id), DEFAULT_WINDOW_DAYS);
};


/* =========================================================================
   XUẤT EXCEL
   Giữ NGUYÊN thứ tự cột của 2 sheet đầu (e2e `supplier-statement-reconciliation` đọc theo vị trí).
   DEV-138 (2026-12-07): định dạng (tiêu đề xanh, viền, số có dấu phân cách nghìn, ngày thật thay vì chuỗi, tô màu
   trạng thái, thiết lập in), sửa dòng tổng thiếu "Nhóm lệch tiền", dòng tổng dùng công thức, thêm sheet "Ghi chú".
========================================================================= */

const STATUS_LABEL: Record<string, string> = {
  MATCHED: "Khớp",
  AMOUNT_MISMATCH: "Khớp lệch tiền",
  LINE_ONLY: "Dòng không có giấy",
  DOCUMENT_ONLY: "Giấy không có dòng",
};
const STATUS_MEANING: Record<string, string> = {
  MATCHED: "Dòng bảng kê đã ghép với giấy / biên bản và tổng tiền bằng nhau.",
  AMOUNT_MISMATCH: "Đã ghép nhưng tổng tiền bảng kê khác tổng tiền giấy — cần xem lại số liệu hoặc cách ghép.",
  LINE_ONLY: "Dòng bảng kê chưa có giấy tờ nào (chưa lập giấy, hoặc đã xác nhận \"không có giấy\").",
  DOCUMENT_ONLY: "Giấy / biên bản lập trong tháng nhưng không có dòng bảng kê nào ứng với.",
};
const STATUS_FILL: Record<string, string> = {
  MATCHED: "FFE2EFDA",
  AMOUNT_MISMATCH: "FFF8CBAD",
  LINE_ONLY: "FFFFE699",
  DOCUMENT_ONLY: "FFDDEBF7",
};
const ORIGIN_LABEL: Record<string, string> = {
  GENERATED: "Tạo từ bảng kê",
  MANUAL: "Ghép tay",
  AUTO: "Máy ghép (đã chốt)",
  SUGGESTED: "Máy gợi ý",
};
const MONEY = "#,##0";
const COUNT = "#,##0";
const DATE_FORMAT = "dd/mm/yyyy";
const FONT = { name: "Calibri", size: 11 };
const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const HEADER_FILL = solid("FF1F4E78");
const TOTAL_FILL = solid("FFFFE699");
const GREY = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const BORDER = { top: GREY, left: GREY, bottom: GREY, right: GREY };
const GROUP_TOP = { ...BORDER, top: { style: "medium" as const, color: { argb: "FF1F4E78" } } };

/**
 * Ngày theo giờ Việt Nam → ngày thật của Excel. ExcelJS đổi `Date` thành số ngày theo UTC nên dựng lại 00:00 UTC
 * từ năm/tháng/ngày giờ VN (dòng bảng kê lưu 00:00 UTC → +7h vẫn đúng ngày đó; giấy lập sáng sớm giờ VN không
 * bị lùi 1 ngày).
 */
const toExcelDay = (d: Date | string): Date => {
  const vn = new Date(new Date(d).getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
};
const dayText = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

const styleHeader = (ws: ExcelJS.Worksheet) => {
  const row = ws.getRow(1);
  row.height = 34;
  row.eachCell((cell) => {
    cell.font = { ...FONT, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = BORDER;
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
};

const landscapeFit = (landscape: boolean): Partial<ExcelJS.PageSetup> => ({
  orientation: landscape ? "landscape" : "portrait",
  paperSize: 9,
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
  printTitlesRow: "1:1",
});

export const buildReconciliationWorkbook = async (view: ReconciliationView, windowDays = DEFAULT_WINDOW_DAYS): Promise<Buffer> => {
  const wb = new ExcelJS.Workbook();
  const deptLabel = (id: string) => {
    const d = view.departmentsInfo[id];
    return d ? `${d.code} – ${d.name}` : id;
  };

  /* ---------- Sheet 1: Tổng theo khoa ---------- */
  const sum = wb.addWorksheet("Tổng theo khoa", { pageSetup: landscapeFit(true), properties: { tabColor: { argb: "FF1F4E78" } } });
  sum.columns = [
    { header: "Khoa/phòng", key: "dept", width: 52 },
    { header: "Bảng kê", key: "stmt", width: 16, style: { numFmt: MONEY } },
    { header: "Giấy tờ", key: "doc", width: 16, style: { numFmt: MONEY } },
    { header: "Chênh (bảng kê − giấy)", key: "diff", width: 18, style: { numFmt: MONEY } },
    { header: "Số phần dòng", key: "parts", width: 12, style: { numFmt: COUNT } },
    { header: "Dòng chưa có giấy", key: "unmatched", width: 14, style: { numFmt: COUNT } },
    { header: "Nhóm lệch tiền", key: "mismatch", width: 12, style: { numFmt: COUNT } },
    { header: "Giấy không có dòng", key: "docOnly", width: 14, style: { numFmt: COUNT } },
  ];
  for (const d of view.departments) {
    sum.addRow({
      dept: deptLabel(d.department),
      stmt: d.statementAmount,
      doc: d.documentAmount,
      diff: d.difference,
      parts: d.partCount,
      unmatched: d.unmatchedPartCount,
      mismatch: d.mismatchedGroupCount,
      docOnly: d.unmatchedDocumentCount,
    });
  }
  const first = 2;
  const last = view.departments.length + 1;
  const mismatchTotal = view.departments.reduce((a, d) => a + d.mismatchedGroupCount, 0);
  // Dòng tổng bằng công thức trên chính các dòng khoa (kèm giá trị tính sẵn cho trình xem không tự tính).
  const total = sum.addRow({ dept: "Tổng cộng" });
  const totals: [string, number][] = [
    ["B", view.summary.statementAmount],
    ["C", view.summary.documentAmount],
    ["D", view.summary.difference],
    ["E", view.summary.partCount],
    ["F", view.summary.unmatchedPartCount],
    ["G", mismatchTotal],
    ["H", view.summary.unmatchedDocumentCount],
  ];
  for (const [col, value] of totals) {
    total.getCell(col).value = last >= first ? { formula: `SUM(${col}${first}:${col}${last})`, result: value } : value;
  }
  for (let r = first; r <= total.number; r++) {
    const row = sum.getRow(r);
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { ...FONT, bold: r === total.number };
      cell.border = BORDER;
      cell.alignment = { vertical: "middle", wrapText: col === 1, horizontal: col === 1 ? "left" : "right" };
      if (r === total.number) cell.fill = TOTAL_FILL;
    });
  }
  styleHeader(sum);
  // Chênh khác 0 → chữ đỏ (cột D, trừ dòng tổng cũng được tô để thấy ngay).
  sum.addConditionalFormatting({
    ref: `D${first}:D${total.number}`,
    rules: [{ type: "expression", priority: 1, formulae: [`D${first}<>0`], style: { font: { color: { argb: "FFC00000" }, bold: true } } }],
  });

  /* ---------- Sheet 2: Chi tiết ---------- */
  const det = wb.addWorksheet("Chi tiết", { pageSetup: landscapeFit(true), properties: { tabColor: { argb: "FF70AD47" } } });
  det.columns = [
    { header: "Nhóm", key: "group", width: 7 },
    { header: "Trạng thái", key: "status", width: 19 },
    { header: "Khoa/phòng", key: "dept", width: 34 },
    { header: "Ngày (bảng kê)", key: "date", width: 13, style: { numFmt: DATE_FORMAT } },
    { header: "Dòng", key: "row", width: 13 },
    { header: "Tên phòng", key: "raw", width: 18 },
    { header: "Diễn giải", key: "desc", width: 38 },
    { header: "Loại", key: "kind", width: 17 },
    { header: "SL", key: "qty", width: 7, style: { numFmt: "General" } },
    { header: "Tiền phần dòng", key: "amount", width: 15, style: { numFmt: MONEY } },
    { header: "Giấy / biên bản", key: "docs", width: 36 },
    { header: "Ngày giấy", key: "docDate", width: 13, style: { numFmt: DATE_FORMAT } },
    { header: "Tiền giấy", key: "docAmount", width: 15, style: { numFmt: MONEY } },
    { header: "Chênh nhóm", key: "diff", width: 15, style: { numFmt: MONEY } },
    { header: "Cách ghép", key: "origin", width: 19 },
  ];
  const firstRowOfGroup = new Set<number>();
  const rowStatus = new Map<number, string>();
  for (const g of view.groups) {
    const docs = g.documents.map((id) => view.documents[id]).filter(Boolean);
    const docCodes = docs.map((d) => d.documentCode).join(", ");
    // 1 ngày duy nhất → ngày thật (sắp xếp/lọc được); nhiều ngày khác nhau → chuỗi liệt kê.
    const days = [...new Map(docs.map((d) => [toExcelDay(d.date).getTime(), toExcelDay(d.date)])).values()];
    const docDate: Date | string = days.length === 1 ? days[0] : days.map(dayText).join(", ");
    const add = (values: Record<string, unknown>) => {
      const row = det.addRow(values);
      rowStatus.set(row.number, g.status);
      return row;
    };
    if (!g.parts.length) {
      firstRowOfGroup.add(add({ group: g.id, status: STATUS_LABEL[g.status], dept: deptLabel(g.department), docs: docCodes, docDate, docAmount: g.documentAmount, diff: g.difference }).number);
      continue;
    }
    g.parts.forEach((p, i) => {
      const row = add({
        group: g.id,
        status: STATUS_LABEL[g.status],
        dept: deptLabel(g.department),
        date: toExcelDay(p.date),
        row: p.rowKey,
        raw: p.rawDepartment,
        desc: p.description,
        kind: p.kindLabel,
        qty: p.quantity,
        amount: p.amount,
        docs: i === 0 ? docCodes : "",
        docDate: i === 0 ? docDate : null,
        docAmount: i === 0 && docs.length ? g.documentAmount : null,
        diff: i === 0 ? g.difference : null,
        origin: p.origin ? ORIGIN_LABEL[p.origin] : "",
      });
      if (i === 0) firstRowOfGroup.add(row.number);
    });
  }
  const centered = new Set([1, 4, 5, 9, 12]);
  const rightAligned = new Set([10, 13, 14]);
  const wrapped = new Set([3, 6, 7, 11, 15]);
  for (let r = 2; r <= det.rowCount; r++) {
    det.getRow(r).eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = FONT;
      cell.border = firstRowOfGroup.has(r) ? GROUP_TOP : BORDER; // đường kẻ đậm ngăn các nhóm
      cell.alignment = {
        vertical: "top",
        horizontal: rightAligned.has(col) ? "right" : centered.has(col) ? "center" : "left",
        wrapText: wrapped.has(col),
      };
    });
    const status = rowStatus.get(r);
    if (status) det.getCell(r, 2).fill = solid(STATUS_FILL[status]);
  }
  styleHeader(det);
  det.autoFilter = { from: "A1", to: { row: Math.max(det.rowCount, 2), column: 15 } };

  /* ---------- Sheet 3: Ghi chú (file tự mô tả — tháng nào, của ai, ngưỡng nào) ---------- */
  const info = wb.addWorksheet("Ghi chú", {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    properties: { tabColor: { argb: "FFA5A5A5" } },
  });
  info.getColumn(1).width = 30;
  info.getColumn(2).width = 100;
  const lockedAt = view.reconciliation.lockedAt ? dayText(toExcelDay(view.reconciliation.lockedAt)) : "";
  const meta: [string, string][] = [
    ["Nhà cung cấp", view.statement.vendorName],
    ["Bảng kê", `${view.statement.documentCode} — tháng ${monthLabel(view.statement.month, view.statement.year)}`],
    ["Trạng thái bảng kê", view.statement.status === "CONFIRMED" ? "Đã xác nhận" : "Nháp"],
    ["Trạng thái đối chiếu", view.reconciliation.status === "LOCKED" ? `Đã chốt${lockedAt ? ` ngày ${lockedAt}` : ""}` : "Đang mở (chưa chốt)"],
    ["Ngày lệch cho phép", `${windowDays} ngày giữa ngày dòng bảng kê và ngày giấy`],
    ["Ngày xuất file", dayText(toExcelDay(new Date()))],
  ];
  const writeInfoRow = (label: string, text: string, bold = false) => {
    const row = info.addRow([label, text]);
    row.eachCell((cell, col) => {
      cell.font = { ...FONT, bold: bold || col === 1 };
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = BORDER;
    });
    return row;
  };
  const title = info.addRow(["ĐỐI CHIẾU BẢNG KÊ CÔNG NỢ ↔ GIẤY TỜ"]);
  title.getCell(1).font = { ...FONT, bold: true, size: 14, color: { argb: "FF1F4E78" } };
  title.height = 26;
  info.addRow([]);
  meta.forEach(([k, v]) => writeInfoRow(k, v));
  info.addRow([]);
  const legendTitle = info.addRow(["Ý nghĩa cột \"Trạng thái\" (sheet Chi tiết)"]);
  legendTitle.getCell(1).font = { ...FONT, bold: true, color: { argb: "FF1F4E78" } };
  for (const key of Object.keys(STATUS_LABEL)) {
    const row = writeInfoRow(STATUS_LABEL[key], STATUS_MEANING[key]);
    row.getCell(1).fill = solid(STATUS_FILL[key]);
  }
  info.addRow([]);
  const ruleTitle = info.addRow(["Cách đọc số"]);
  ruleTitle.getCell(1).font = { ...FONT, bold: true, color: { argb: "FF1F4E78" } };
  writeInfoRow("Chênh", "Chênh = tiền bảng kê − tiền giấy. Dương: bảng kê nhiều hơn giấy; âm: giấy nhiều hơn bảng kê.");
  writeInfoRow("Tiền giấy / Chênh nhóm", "Ghi MỘT lần ở dòng đầu của mỗi nhóm (nhóm = các dòng bảng kê và giấy nối với nhau). Cộng cả cột sẽ ra đúng tổng giấy, không bị đếm lặp.");
  writeInfoRow("Cách ghép", "Tạo từ bảng kê / Ghép tay: đã lưu. Máy gợi ý: chỉ là gợi ý chưa lưu. Máy ghép (đã chốt): gợi ý được lưu khi chốt.");

  return Buffer.from(await wb.xlsx.writeBuffer());
};

export const exportReconciliationService = async (id: string, windowDays = DEFAULT_WINDOW_DAYS) => {
  const view = await getReconciliationService(id, windowDays);
  const buffer = await buildReconciliationWorkbook(view, windowDays);
  const fileName = `Doi chieu bang ke ${monthLabel(view.statement.month, view.statement.year).replace("/", "-")}.xlsx`;
  return { buffer, fileName };
};

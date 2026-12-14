// services/documents/supplierStatementReconcile.ts
//
// DEV-133 đợt 6 (2026-12-05) — ĐỐI CHIẾU bảng kê công nợ ↔ giấy tờ, phần THUẦN (không đọc/ghi DB) để test riêng.
// Service gọi nó: `supplierStatementReconciliation.service.ts`.
//
// Đơn vị đối chiếu là "phần" = 1 dòng bảng kê × 1 khoa (dòng chia nhiều khoa có nhiều phần). Mỗi phần cần 1 loại giấy
// theo quy tắc user chốt (DEV-133 mục 4.2bis — cùng quy tắc đã dùng để tạo 600 giấy + 251 biên bản ở đợt 4):
//   sạc/nạp mực                         → giấy đề xuất thay mực          (PROPOSE_INK)
//   linh kiện máy in, hộp mực mới       → biên bản xác nhận tình trạng   (CONFIRM_STATUS)
//   "Sửa…" (nhóm Sửa chữa)              → giấy đề xuất sửa chữa          (PROPOSE_REPAIR)
//   sheet Linh kiện (máy tính, ngoại vi)→ biên bản kiểm tra hư hỏng      (CHECK_DAMAGE)
//   nhóm còn lại                        → giấy đề xuất dự trù            (PROPOSE_PROCUREMENT)
// Ghép tự động bắt buộc cùng khoa + đúng loại + ngày lệch ≤ windowDays; chấm điểm theo ngày gần, tiền còn lại của giấy,
// tên giống, số lượng bằng. Phần ghép vào biên bản kéo theo giấy đề xuất mà biên bản tham chiếu (như liên kết đợt 4).
// Phần + giấy nối với nhau được gom thành NHÓM (nhiều ↔ nhiều) rồi so tổng tiền của nhóm.

import { DocumentSubType } from "../../models/documents/document.model";
import { foldVietnamese } from "../../shared/utils/vietnameseText.util";
import type { StatementMatchOrigin } from "../../interfaces/supplierStatements/supplierStatement.interface";

export type ReconcileKind = "INK_REFILL" | "INK_PART" | "REPAIR_SERVICE" | "REPAIR_PART" | "PROCUREMENT";

export const KIND_EXPECTED_SUBTYPE: Record<ReconcileKind, DocumentSubType> = {
  INK_REFILL: DocumentSubType.PROPOSE_INK,
  INK_PART: DocumentSubType.CONFIRM_STATUS,
  REPAIR_SERVICE: DocumentSubType.PROPOSE_REPAIR,
  REPAIR_PART: DocumentSubType.CHECK_DAMAGE,
  PROCUREMENT: DocumentSubType.PROPOSE_PROCUREMENT,
};

/** Các loại giấy tham gia đối chiếu. */
export const RECONCILE_SUBTYPES: DocumentSubType[] = Object.values(KIND_EXPECTED_SUBTYPE);

/**
 * DEV-151 (L4-01, user chốt 2026-12-13): chỉ giấy ĐÃ DUYỆT hoặc HOÀN TẤT mới tính vào đối chiếu (giống bản PDF ở DEV-150).
 * Giấy đang chờ duyệt / bị từ chối / đã huỷ không được gợi ý, không ghép tay được và không cộng vào "Giấy tờ".
 */
export const RECONCILE_WORKFLOW_STATUSES = ["approved", "completed"] as const;

const REFILL = /\b(muc sac|sac muc|nap muc|do muc)\b/;

/** Loại của 1 dòng — giống `kindOf` trong `scripts/generate-documents-from-statements.ts` (đợt 4). */
export const lineKindOf = (section: string, group: string, description: string): ReconcileKind => {
  if (group === "PRINT_SUPPLIES") return REFILL.test(foldVietnamese(description)) ? "INK_REFILL" : "INK_PART";
  if (section === "LINH_KIEN") return "REPAIR_PART";
  if (group === "REPAIR") return "REPAIR_SERVICE";
  return "PROCUREMENT";
};

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
/** Số ngày của dòng bảng kê (ngày lưu dạng 00:00 UTC). */
export const lineDayNumber = (date: Date): number => Math.floor(date.getTime() / DAY_MS);
/** Số ngày của giấy theo giờ Việt Nam (giấy tạo trên web có giờ thật). Cùng thang với `lineDayNumber`. */
export const documentDayNumber = (date: Date): number => Math.floor((date.getTime() + VN_OFFSET_MS) / DAY_MS);

export type MatchOrigin = StatementMatchOrigin | "SUGGESTED";

export interface ReconcilePart {
  /** `<lineId>|<departmentId>` */
  key: string;
  lineId: string;
  department: string;
  day: number;
  description: string;
  quantity: number | null;
  amount: number;
  kind: ReconcileKind;
  /** Liên kết đã lưu (`SupplierStatementMatch`). `documents: []` + MANUAL = người dùng xác nhận "không có giấy". */
  persisted?: { origin: StatementMatchOrigin; documents: string[] };
}

export interface ReconcileDocument {
  id: string;
  department: string;
  subType: string;
  day: number;
  amount: number;
  /** Tên hạng mục + ghi chú + tiêu đề, dùng so tên. */
  names: string[];
  quantities: number[];
  /** Giấy đề xuất mà biên bản tham chiếu. */
  referenceTo: string[];
}

export interface ReconcileInput {
  parts: ReconcilePart[];
  /** Giấy được xét: trong khoảng ngày + giấy mà liên kết đã lưu trỏ tới (đã bỏ giấy đã xoá, giấy thuộc bảng kê khác). */
  documents: ReconcileDocument[];
  /** Id giấy thuộc đúng tháng của bảng kê — giấy trong số này không ghép với dòng nào thì báo "Giấy không có dòng". */
  monthDocumentIds: Set<string>;
  windowDays: number;
  /** false khi đã chốt: chỉ dùng liên kết đã lưu, không gợi ý thêm. */
  suggest: boolean;
}

export type GroupStatus = "MATCHED" | "AMOUNT_MISMATCH" | "LINE_ONLY" | "DOCUMENT_ONLY";

export interface ReconcileAssignment {
  documents: string[];
  origin: MatchOrigin | null;
}

export interface ReconcileGroup {
  department: string;
  status: GroupStatus;
  partKeys: string[];
  documentIds: string[];
  statementAmount: number;
  documentAmount: number;
  difference: number;
}

export interface ReconcileResult {
  assignments: Map<string, ReconcileAssignment>;
  groups: ReconcileGroup[];
}

const tokens = (values: string[]): Set<string> =>
  new Set(values.flatMap((v) => foldVietnamese(v ?? "").split(" ")).filter((t) => t.length >= 2));

/** Tỷ lệ từ của diễn giải dòng có trong tên/ghi chú của giấy (0..1). */
export const nameSimilarity = (description: string, names: string[]): number => {
  const a = tokens([description]);
  if (!a.size) return 0;
  const b = tokens(names);
  let hit = 0;
  for (const t of a) if (b.has(t)) hit++;
  return hit / a.size;
};

/**
 * Điểm ghép 1 phần ↔ 1 giấy; `null` = không được ghép (khác khoa, sai loại, quá xa ngày, giấy đã đủ tiền).
 * `remaining` = tiền của giấy chưa bị phần nào khác dùng.
 */
export const scoreCandidate = (part: ReconcilePart, doc: ReconcileDocument, remaining: number, windowDays: number): number | null => {
  if (doc.department !== part.department) return null;
  if (doc.subType !== KIND_EXPECTED_SUBTYPE[part.kind]) return null;
  const dayGap = Math.abs(doc.day - part.day);
  if (dayGap > windowDays) return null;
  let score = 100 - 15 * dayGap;
  if (doc.amount > 0) {
    // Giấy đã đủ tiền → để phần này "không có giấy" thay vì nhồi thêm. Dòng 0 đồng (giá gộp) không tốn tiền nên vẫn ghép.
    if (remaining <= 0 && part.amount > 0) return null;
    if (remaining === part.amount) score += 60;
    else if (remaining > part.amount) score += 20;
    else score -= 20;
  }
  score += Math.round(40 * nameSimilarity(part.description, doc.names));
  if (part.quantity !== null && doc.quantities.includes(part.quantity)) score += 10;
  return score > 0 ? score : null;
};

/** Giấy sửa chữa giá 0: chỉ xét có/không, không báo lệch tiền (DEV-133 mục 6). */
const isZeroRepairOnly = (docs: ReconcileDocument[]) =>
  docs.length > 0 && docs.every((d) => d.subType === "PROPOSE_REPAIR" && d.amount === 0);

export function reconcileStatement(input: ReconcileInput): ReconcileResult {
  const docById = new Map(input.documents.map((d) => [d.id, d]));
  const assignments = new Map<string, ReconcileAssignment>();
  const used = new Map<string, number>(); // tiền của giấy đã bị các phần dùng

  const use = (docId: string, amount: number) => used.set(docId, (used.get(docId) ?? 0) + amount);
  const remainingOf = (doc: ReconcileDocument) => doc.amount - (used.get(doc.id) ?? 0);

  // 1. Liên kết đã lưu giữ nguyên (bỏ giấy không còn — đã xoá mềm / không tìm thấy).
  for (const part of input.parts) {
    if (!part.persisted) continue;
    const documents = part.persisted.documents.filter((id) => docById.has(id));
    assignments.set(part.key, { documents, origin: part.persisted.origin });
    // Tiền chỉ trừ vào giấy ĐÚNG loại của phần (phần linh kiện trừ vào biên bản, không trừ giấy đề xuất đi kèm).
    const main = documents.find((id) => docById.get(id)!.subType === KIND_EXPECTED_SUBTYPE[part.kind]);
    if (main) use(main, part.amount);
  }

  // 2. Gợi ý tự động: mỗi vòng chọn cặp (phần, giấy) điểm cao nhất với tiền còn lại hiện tại.
  if (input.suggest) {
    const open = input.parts.filter((p) => !p.persisted);
    const docsByDept = new Map<string, ReconcileDocument[]>();
    for (const d of input.documents) docsByDept.set(d.department, [...(docsByDept.get(d.department) ?? []), d]);
    for (const docs of docsByDept.values()) docs.sort((a, b) => a.day - b.day || a.id.localeCompare(b.id));

    const pending = new Set(open.map((p) => p.key));
    while (pending.size) {
      let best: { part: ReconcilePart; doc: ReconcileDocument; score: number } | null = null;
      for (const part of open) {
        if (!pending.has(part.key)) continue;
        for (const doc of docsByDept.get(part.department) ?? []) {
          const score = scoreCandidate(part, doc, remainingOf(doc), input.windowDays);
          if (score !== null && (!best || score > best.score)) best = { part, doc, score };
        }
      }
      if (!best) break;
      const linked = [best.doc.id];
      // Phần ghép vào biên bản kéo theo giấy đề xuất mà biên bản tham chiếu (nếu giấy đó đang được xét, cùng khoa).
      for (const ref of best.doc.referenceTo) {
        const proposal = docById.get(ref);
        if (proposal && proposal.department === best.part.department && !linked.includes(ref)) linked.push(ref);
      }
      assignments.set(best.part.key, { documents: linked, origin: "SUGGESTED" });
      use(best.doc.id, best.part.amount);
      pending.delete(best.part.key);
    }
  }
  for (const part of input.parts) if (!assignments.has(part.key)) assignments.set(part.key, { documents: [], origin: null });

  // 3. Gom nhóm: phần và giấy nối nhau (union-find).
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => parent.set(find(a), find(b));
  for (const part of input.parts) parent.set(`P:${part.key}`, `P:${part.key}`);
  const linkedDocs = new Set<string>();
  for (const part of input.parts) {
    for (const id of assignments.get(part.key)!.documents) {
      if (!parent.has(`D:${id}`)) parent.set(`D:${id}`, `D:${id}`);
      union(`P:${part.key}`, `D:${id}`);
      linkedDocs.add(id);
    }
  }
  for (const id of input.monthDocumentIds) {
    if (!linkedDocs.has(id) && docById.has(id)) parent.set(`D:${id}`, `D:${id}`);
  }

  const buckets = new Map<string, { parts: ReconcilePart[]; docs: ReconcileDocument[] }>();
  const bucket = (node: string) => {
    const root = find(node);
    let b = buckets.get(root);
    if (!b) buckets.set(root, (b = { parts: [], docs: [] }));
    return b;
  };
  for (const part of input.parts) bucket(`P:${part.key}`).parts.push(part);
  for (const node of parent.keys()) if (node.startsWith("D:")) bucket(node).docs.push(docById.get(node.slice(2))!);

  const groups: ReconcileGroup[] = [];
  for (const { parts, docs } of buckets.values()) {
    const statementAmount = parts.reduce((a, p) => a + p.amount, 0);
    const documentAmount = docs.reduce((a, d) => a + d.amount, 0);
    let status: GroupStatus;
    if (!parts.length) status = "DOCUMENT_ONLY";
    else if (!docs.length) status = "LINE_ONLY";
    else status = statementAmount === documentAmount || isZeroRepairOnly(docs) ? "MATCHED" : "AMOUNT_MISMATCH";
    groups.push({
      department: parts[0]?.department ?? docs[0].department,
      status,
      partKeys: parts.map((p) => p.key),
      documentIds: docs.map((d) => d.id),
      statementAmount,
      documentAmount,
      difference: statementAmount - documentAmount,
    });
  }
  const partByKey = new Map(input.parts.map((p) => [p.key, p]));
  const firstDay = (g: ReconcileGroup) =>
    Math.min(
      ...g.partKeys.map((k) => partByKey.get(k)!.day),
      ...g.documentIds.map((id) => docById.get(id)!.day),
    );
  groups.sort((a, b) => a.department.localeCompare(b.department) || firstDay(a) - firstDay(b));
  return { assignments, groups };
}

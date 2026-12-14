// services/signatures/signatureBackfill.service.ts
//
// DEV-145 (2026-12-11): gán chữ ký trong thư viện vào CÁC GIẤY ĐỀ XUẤT ĐÃ CÓ (user: "tự thêm chữ ký đối với giấy đề xuất đã có
// tương ứng với khoa"). Giấy mới thì người lập chọn trên giao diện; đây là đợt gán một lần cho giấy cũ.
// DEV-146 (2026-12-11): mở rộng cho BIÊN BẢN (user: người sử dụng = chữ ký người lập của khoa, người kiểm tra = chữ ký phòng KHTH).
//
// Luật (an toàn, chỉ làm khi chắc):
//  - Chỉ giấy đề xuất/biên bản có mẫu giấy, đang hoạt động, có khoa/phòng. Mỗi giấy xét các ô ký in trên mẫu giấy đó
//    (`printedSignatureSlots`): giấy đề xuất khoa in kiểu KHTH: khth + preparer, khoa khác: khth + head + preparer;
//    biên bản: preparer ("Người sử dụng") + khth ("Người kiểm tra"), không có ô trưởng khoa.
//  - Chỉ gán khi khoa/phòng có ĐÚNG MỘT chữ ký đang hiện đúng vai trò cho ô đó (giống "tự chọn khi chỉ có 1" trên giao diện).
//    Nhiều chữ ký (VD 2 trưởng khoa) → BỎ QUA và báo lại: không biết giấy cũ do ai ký thì không được đoán.
//    Ô khth: chữ ký vai trò KHTH của phòng in kiểu KHTH-VTTBYT (cùng luật với `listSelectableSignaturesService`).
//  - KHÔNG BAO GIỜ ghi đè ô đã có chữ ký (kể cả người dùng đã chọn tay). Chạy lại nhiều lần an toàn (lần sau không đổi gì).
//  - Ô gán hàng loạt mang cờ `source: "backfill"` → `undoSignatureBackfill` gỡ đúng những ô này, không đụng ô người dùng chọn.
//  - Không đổi `updatedAt` của giấy (đây không phải chỉnh sửa nội dung), mỗi ô gán/gỡ ghi 1 dòng nhật ký `SIGNATURE_ATTACH`.
//  - Mặc định chỉ XEM TRƯỚC (`apply: false`).

import { Types } from "mongoose";
import Department from "../../models/departments/department.model";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { Signature } from "../../models/signatures/signature.model";
import { isPrintedAsKhth, printedSignatureSlots, PROPOSAL_FORMS, REPORT_FORMS } from "../../shared/constants/documentForms";
import { SIGNATURE_SLOTS, SLOT_ROLE, type SignatureSlot } from "../../shared/constants/signatureSlots";
import { recordSignatureChanges, type SignatureChange } from "./signatures.service";

/** Giấy được gán hàng loạt: giấy đề xuất + biên bản có mẫu giấy (DEV-146 thêm biên bản). */
const BACKFILL_SCOPE = {
  $or: [
    { category: DocumentCategory.PROPOSAL, subType: { $in: Object.keys(PROPOSAL_FORMS) as DocumentSubType[] } },
    { category: DocumentCategory.REPORT, subType: { $in: Object.keys(REPORT_FORMS) as DocumentSubType[] } },
  ],
};
const NOTE_SUFFIX = " (gán hàng loạt cho giấy cũ)";
const UNDO_NOTE_SUFFIX = " (gỡ đợt gán hàng loạt)";

export interface BackfillOptions {
  apply: boolean;
  /** Người thực hiện (ghi vào `attachedBy` và nhật ký). */
  actorUserId: string | Types.ObjectId;
  /** Chỉ gán các ô này (mặc định cả 3). */
  slots?: SignatureSlot[];
}

export interface BackfillDepartmentRow {
  departmentCode: string;
  departmentName: string;
  documents: number;
  /** Số ô sẽ gán / đã gán theo ô ký. */
  attached: Partial<Record<SignatureSlot, number>>;
  /** Số giấy bị bỏ qua vì khoa có nhiều chữ ký cho ô đó (kèm tên để người dùng biết cần chọn tay). */
  ambiguous: Partial<Record<SignatureSlot, { documents: number; signers: string[] }>>;
  /** Số giấy bị bỏ qua vì khoa chưa có chữ ký nào cho ô đó. */
  noSignature: Partial<Record<SignatureSlot, number>>;
}

export interface BackfillReport {
  apply: boolean;
  scannedDocuments: number;
  /** Số giấy được (sẽ) thêm ít nhất một chữ ký. */
  changedDocuments: number;
  attachedBySlot: Partial<Record<SignatureSlot, number>>;
  /** Ô đã có chữ ký từ trước (giữ nguyên). */
  alreadyHadSignature: number;
  departments: BackfillDepartmentRow[];
}

export async function backfillDocumentSignatures(options: BackfillOptions): Promise<BackfillReport> {
  const wantedSlots = options.slots?.length ? options.slots : SIGNATURE_SLOTS;

  const [departments, signatures] = await Promise.all([
    Department.find({}).select("code name").lean(),
    Signature.find({ isActive: true }).select("-image").lean(), // lean an toàn vì KHÔNG đọc ảnh
  ]);
  const deptById = new Map(departments.map((d) => [String(d._id), d]));
  const khthDeptIds = new Set(departments.filter((d) => isPrintedAsKhth(d.code)).map((d) => String(d._id)));

  const candidatesFor = (slot: SignatureSlot, departmentId: string) =>
    signatures.filter(
      (s) => s.role === SLOT_ROLE[slot] && (slot === "khth" ? khthDeptIds.has(String(s.department)) : String(s.department) === departmentId),
    );

  const report: BackfillReport = { apply: options.apply, scannedDocuments: 0, changedDocuments: 0, attachedBySlot: {}, alreadyHadSignature: 0, departments: [] };
  const rows = new Map<string, BackfillDepartmentRow>();
  const rowFor = (departmentId: string): BackfillDepartmentRow => {
    let row = rows.get(departmentId);
    if (!row) {
      const d = deptById.get(departmentId);
      row = { departmentCode: d?.code ?? "?", departmentName: d?.name ?? "?", documents: 0, attached: {}, ambiguous: {}, noSignature: {} };
      rows.set(departmentId, row);
    }
    return row;
  };
  const bump = <T extends Partial<Record<SignatureSlot, number>>>(obj: T, slot: SignatureSlot) => {
    (obj as Record<string, number>)[slot] = ((obj as Record<string, number>)[slot] ?? 0) + 1;
  };

  const now = new Date().toISOString();
  const actor = String(options.actorUserId);

  const cursor = Document.find({ ...BACKFILL_SCOPE, isActive: true, deletedAt: null, department: { $ne: null } })
    .select("documentCode title subType department meta.signatures")
    .lean()
    .cursor();

  for await (const doc of cursor) {
    report.scannedDocuments++;
    const departmentId = String(doc.department);
    const dept = deptById.get(departmentId);
    if (!dept) continue;
    const row = rowFor(departmentId);
    row.documents++;

    const existing = ((doc.meta as any)?.signatures ?? {}) as Record<string, unknown>;
    // Ô ký thực sự in trên mẫu giấy đó (giấy đề xuất: khth/head/preparer; biên bản: preparer = người sử dụng, khth = người kiểm tra).
    const slots = printedSignatureSlots(doc.subType, dept.code).filter((s) => wantedSlots.includes(s));

    const set: Record<string, unknown> = {};
    const filter: Record<string, unknown> = { _id: doc._id };
    const changes: SignatureChange[] = [];

    for (const slot of slots) {
      if (existing[slot]) {
        report.alreadyHadSignature++;
        continue;
      }
      const candidates = candidatesFor(slot, departmentId);
      if (candidates.length === 0) {
        bump(row.noSignature, slot);
        continue;
      }
      if (candidates.length > 1) {
        const entry = (row.ambiguous[slot] ??= { documents: 0, signers: candidates.map((c) => c.signerName) });
        entry.documents++;
        continue;
      }
      const sig = candidates[0];
      set[`meta.signatures.${slot}`] = { signatureId: String(sig._id), attachedBy: actor, attachedAt: now, source: "backfill" };
      filter[`meta.signatures.${slot}`] = { $exists: false }; // không ghi đè nếu có người vừa chọn tay
      changes.push({ slot, to: String(sig._id), signerName: sig.signerName, departmentName: deptById.get(String(sig.department))?.name ?? "" });
    }
    if (changes.length === 0) continue;

    if (options.apply) {
      const result = await Document.updateOne(filter, { $set: set }, { timestamps: false });
      if (result.modifiedCount !== 1) continue; // bị đổi giữa chừng: bỏ qua giấy này
      await recordSignatureChanges({ changes, userId: options.actorUserId, documentCode: doc.documentCode, documentTitle: doc.title, noteSuffix: NOTE_SUFFIX });
    }
    report.changedDocuments++;
    for (const c of changes) {
      bump(report.attachedBySlot, c.slot);
      bump(row.attached, c.slot);
    }
  }

  report.departments = [...rows.values()].sort((a, b) => b.documents - a.documents);
  return report;
}

export interface UndoReport {
  apply: boolean;
  documents: number;
  removedBySlot: Partial<Record<SignatureSlot, number>>;
}

/** Gỡ các ô do đợt gán hàng loạt đặt (cờ `source: "backfill"`). Ô người dùng chọn tay không bị đụng. */
export async function undoSignatureBackfill(options: { apply: boolean; actorUserId: string | Types.ObjectId }): Promise<UndoReport> {
  const report: UndoReport = { apply: options.apply, documents: 0, removedBySlot: {} };
  const signatures = await Signature.find({}).select("signerName department").populate("department", "name").lean();
  const sigById = new Map(signatures.map((s) => [String(s._id), s]));

  const cursor = Document.find({
    $or: SIGNATURE_SLOTS.map((slot) => ({ [`meta.signatures.${slot}.source`]: "backfill" })),
  })
    .select("documentCode title meta.signatures")
    .lean()
    .cursor();

  for await (const doc of cursor) {
    const stored = ((doc.meta as any)?.signatures ?? {}) as Record<string, any>;
    const unset: Record<string, ""> = {};
    const filter: Record<string, unknown> = { _id: doc._id };
    const changes: SignatureChange[] = [];
    for (const slot of SIGNATURE_SLOTS) {
      if (stored[slot]?.source !== "backfill") continue;
      unset[`meta.signatures.${slot}`] = "";
      filter[`meta.signatures.${slot}.source`] = "backfill";
      const sig: any = sigById.get(String(stored[slot].signatureId));
      changes.push({ slot, from: String(stored[slot].signatureId), signerName: sig?.signerName ?? "", departmentName: sig?.department?.name ?? "" });
    }
    if (changes.length === 0) continue;
    if (options.apply) {
      const result = await Document.updateOne(filter, { $unset: unset }, { timestamps: false });
      if (result.modifiedCount !== 1) continue;
      await recordSignatureChanges({ changes, userId: options.actorUserId, documentCode: doc.documentCode, documentTitle: doc.title, noteSuffix: UNDO_NOTE_SUFFIX });
    }
    report.documents++;
    for (const c of changes) report.removedBySlot[c.slot] = (report.removedBySlot[c.slot] ?? 0) + 1;
  }
  return report;
}

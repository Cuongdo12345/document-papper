// services/signatures/signatures.service.ts
//
// DEV-145 (2026-12-11) — thư viện chữ ký khoa/phòng + gán chữ ký vào GIẤY ĐỀ XUẤT.
//
// Quy tắc gán chữ ký vào giấy (user chốt 2026-12-11):
//   1. Chỉ chọn chữ ký của khoa/phòng MÌNH (trừ khi có `SIGNATURE_ATTACH_ANY_DEPARTMENT` hoặc là ADMIN).
//   2. Ô "Trưởng khoa/phòng" (HEAD): người lập giấy KHÔNG tự gán, trừ khi có `SIGNATURE_ATTACH_HEAD` (hoặc ADMIN).
//   3. Mọi lần gán/gỡ ghi một dòng nhật ký `SIGNATURE_ATTACH` (ai, chữ ký nào, giấy nào).
// Ảnh chữ ký không có URL tĩnh: chỉ trả qua API có xác thực (`GET /signatures/:id/image`, `GET /signatures/selectable`)
// và nhúng vào bản giấy/PDF của giấy đã gắn chữ ký.
import crypto from "crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import { Signature } from "../../models/signatures/signature.model";
import Department from "../../models/departments/department.model";
import { Document } from "../../models/documents/document.model";
import UserAudit from "../../models/users/userAudit.model";
import ApiError from "../../shared/errors/ApiError";
import { isPrintedAsKhth } from "../../shared/constants/documentForms";
import {
  SIGNATURE_IMAGE_MAX_BYTES,
  SIGNATURE_IMAGE_MAX_DIMENSION,
  SIGNATURE_IMAGE_MIN_DIMENSION,
  SIGNATURE_ROLE_LABEL,
  SIGNATURE_SLOTS,
  SLOT_ROLE,
  SignatureRole,
  isSignatureSlot,
  type SignatureSlot,
} from "../../shared/constants/signatureSlots";

/* ===============================
   ẢNH PNG
=============================== */

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Đọc kích thước từ chunk IHDR; từ chối mọi thứ không phải PNG thật (không tin `mimetype` client gửi). */
export function readPngSize(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_MAGIC) || buffer.toString("ascii", 12, 16) !== "IHDR") {
    throw ApiError.badRequest("Ảnh chữ ký phải là file PNG hợp lệ");
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (
    width < SIGNATURE_IMAGE_MIN_DIMENSION ||
    height < SIGNATURE_IMAGE_MIN_DIMENSION ||
    width > SIGNATURE_IMAGE_MAX_DIMENSION ||
    height > SIGNATURE_IMAGE_MAX_DIMENSION
  ) {
    throw ApiError.badRequest(
      `Kích thước ảnh chữ ký phải từ ${SIGNATURE_IMAGE_MIN_DIMENSION} đến ${SIGNATURE_IMAGE_MAX_DIMENSION} điểm ảnh mỗi chiều`,
    );
  }
  return { width, height };
}

const toDataUri = (data: Buffer, contentType = "image/png") => `data:${contentType};base64,${data.toString("base64")}`;

/* ===============================
   NGƯỜI GỌI + QUY TẮC GÁN
=============================== */

export interface SignatureCaller {
  userId: any;
  isAdmin: boolean;
  /** Khoa/phòng của người gọi (từ `req.user`, không từ body). */
  department?: any;
  canAttachHead: boolean;
  canAttachAnyDepartment: boolean;
}

const sameId = (a: any, b: any) => !!a && !!b && String(a?._id ?? a) === String(b?._id ?? b);

async function callerIsInKhth(caller: SignatureCaller): Promise<boolean> {
  if (!caller.department) return false;
  const dept = await Department.findById(caller.department).select("code").lean();
  return isPrintedAsKhth(dept?.code);
}

/**
 * Người gọi có được ĐẶT/GỠ chữ ký ở ô `slot` của giấy thuộc khoa `documentDepartmentId` không?
 * Trả về lý do từ chối (tiếng Việt) hoặc `null` nếu được phép.
 */
export async function slotAccessDenied(
  caller: SignatureCaller,
  slot: SignatureSlot,
  documentDepartmentId: any,
): Promise<string | null> {
  if (caller.isAdmin) return null;
  if (slot === "head" && !caller.canAttachHead) {
    return "Bạn không có quyền gán chữ ký trưởng khoa/phụ trách vào giấy";
  }
  if (caller.canAttachAnyDepartment) return null;
  if (slot === "khth") {
    return (await callerIsInKhth(caller)) ? null : "Chữ ký Phòng KHTH-VTTBYT chỉ người của phòng KHTH-VTTBYT được gán";
  }
  return sameId(caller.department, documentDepartmentId) ? null : "Chỉ được chọn chữ ký của khoa/phòng mình";
}

/** Chữ ký (đã nạp kèm khoa) có hợp lệ để đặt vào ô `slot` của giấy thuộc `documentDepartmentId` không. */
function signatureFitsSlot(sig: any, slot: SignatureSlot, documentDepartmentId: any): string | null {
  if (sig.isActive === false) return "Chữ ký này đã bị ẩn";
  if (sig.role !== SLOT_ROLE[slot]) return "Chữ ký không đúng vai trò của ô ký này";
  if (slot === "khth") {
    return isPrintedAsKhth(sig.department?.code) ? null : "Chữ ký này không thuộc Phòng KHTH-VTTBYT";
  }
  return sameId(sig.department, documentDepartmentId) ? null : "Chữ ký không thuộc khoa/phòng của giấy";
}

/* ===============================
   THƯ VIỆN: TẠO / DANH SÁCH / SỬA / XOÁ
=============================== */

export interface CreateSignatureInput {
  file: Buffer;
  department: string;
  role: SignatureRole;
  roleLabel?: string;
  signerName: string;
  sourceFile?: string;
  sourcePage?: number;
  userId: any;
}

const toItem = (doc: any) => ({
  _id: doc._id,
  department: doc.department,
  role: doc.role,
  roleLabel: doc.roleLabel ?? null,
  signerName: doc.signerName,
  width: doc.width,
  height: doc.height,
  imageBytes: doc.imageBytes,
  sourceFile: doc.sourceFile ?? null,
  sourcePage: doc.sourcePage ?? null,
  isActive: doc.isActive,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

type SignatureAuditAction = "SIGNATURE_UPLOAD" | "SIGNATURE_UPDATE" | "SIGNATURE_DELETE" | "SIGNATURE_ATTACH";

async function audit(action: SignatureAuditAction, userId: any, note: string, session?: ClientSession) {
  await UserAudit.create([{ user: userId, action, performedBy: userId, note }], session ? { session } : {});
}

export const createSignatureService = async (input: CreateSignatureInput) => {
  if (input.file.length > SIGNATURE_IMAGE_MAX_BYTES) {
    throw ApiError.badRequest(`Ảnh chữ ký tối đa ${Math.round(SIGNATURE_IMAGE_MAX_BYTES / 1024)} KB`);
  }
  const { width, height } = readPngSize(input.file);

  const dept = await Department.findById(input.department).select("name code isActive deletedAt").lean();
  if (!dept) throw ApiError.notFound("Không tìm thấy khoa/phòng");
  if (dept.isActive === false || dept.deletedAt) throw ApiError.badRequest("Khoa/phòng đã ngừng hoạt động");

  const imageSha256 = crypto.createHash("sha256").update(input.file).digest("hex");
  const duplicate = await Signature.findOne({ department: dept._id, imageSha256 }).select("signerName").lean();
  if (duplicate) throw ApiError.conflict(`Ảnh chữ ký này đã có trong thư viện (người ký: ${duplicate.signerName})`);

  const created = await Signature.create({
    department: dept._id,
    role: input.role,
    roleLabel: input.roleLabel || undefined,
    signerName: input.signerName,
    image: { data: input.file, contentType: "image/png" },
    imageSha256,
    width,
    height,
    imageBytes: input.file.length,
    sourceFile: input.sourceFile || undefined,
    sourcePage: input.sourcePage,
    createdBy: input.userId,
  });

  await audit("SIGNATURE_UPLOAD", input.userId, `Nhập chữ ký ${SIGNATURE_ROLE_LABEL[input.role]} "${input.signerName}" của ${dept.name}`);
  return toItem(created);
};

export interface ListSignaturesQuery {
  department?: string;
  role?: SignatureRole;
  /** Không truyền = chỉ chữ ký đang hiện. */
  isActive?: boolean;
  keyword?: string;
  page: number;
  limit: number;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const listSignaturesService = async (query: ListSignaturesQuery) => {
  const filter: Record<string, any> = { isActive: query.isActive ?? true };
  if (query.department) filter.department = new Types.ObjectId(query.department);
  if (query.role) filter.role = query.role;
  if (query.keyword) filter.signerName = { $regex: escapeRegex(query.keyword.trim()), $options: "i" };

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    Signature.find(filter)
      .sort({ department: 1, role: 1, signerName: 1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .populate("department", "name code shortName")
      .lean(),
    Signature.countDocuments(filter),
  ]);

  return {
    data: rows.map(toItem),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
};

export const getSignatureImageService = async (id: string) => {
  // KHÔNG dùng `.lean()` cho truy vấn lấy ảnh: lean trả Buffer dưới dạng `Binary` của driver (không phải Node Buffer), `Buffer.from(binary)`
  // sẽ cho sai byte. Tài liệu đã hydrate trả đúng Buffer.
  const sig = await Signature.findById(id).select("+image");
  if (!sig?.image?.data) throw ApiError.notFound("Không tìm thấy chữ ký");
  return { data: Buffer.from(sig.image.data), contentType: sig.image.contentType || "image/png" };
};

export interface UpdateSignatureInput {
  signerName?: string;
  roleLabel?: string | null;
  role?: SignatureRole;
  department?: string;
  isActive?: boolean;
}

export const updateSignatureService = async (id: string, patch: UpdateSignatureInput, userId: any) => {
  const sig = await Signature.findById(id);
  if (!sig) throw ApiError.notFound("Không tìm thấy chữ ký");

  // DEV-150 (L3-01, user chốt 2026-12-13): chữ ký đã gắn vào giấy thì KHÔNG đổi vai trò/khoa — giấy cũ sẽ in chữ ký sai ô
  // hoặc sai khoa (xoá cũng bị chặn vì lý do tương tự). Vẫn cho đổi tên, chức danh hiển thị, ẩn/hiện.
  const changesRole = !!patch.role && patch.role !== sig.role;
  const changesDepartment = !!patch.department && !sameId(patch.department, sig.department);
  if (changesRole || changesDepartment) {
    const used = await countDocumentsUsing(id);
    if (used > 0) {
      throw ApiError.conflict(
        `Chữ ký đang được dùng ở ${used} giấy nên không đổi được vai trò hoặc khoa/phòng. Hãy ẩn chữ ký này và nhập chữ ký mới`,
      );
    }
  }

  if (patch.department && !sameId(patch.department, sig.department)) {
    const dept = await Department.findById(patch.department).select("isActive deletedAt").lean();
    if (!dept) throw ApiError.notFound("Không tìm thấy khoa/phòng");
    if (dept.isActive === false || dept.deletedAt) throw ApiError.badRequest("Khoa/phòng đã ngừng hoạt động");
    const clash = await Signature.exists({ department: dept._id, imageSha256: sig.imageSha256, _id: { $ne: sig._id } });
    if (clash) throw ApiError.conflict("Khoa/phòng đích đã có ảnh chữ ký này");
    sig.department = dept._id as any;
  }
  if (patch.signerName !== undefined) sig.signerName = patch.signerName;
  if (patch.roleLabel !== undefined) sig.roleLabel = patch.roleLabel ?? undefined;
  if (patch.role) sig.role = patch.role;
  if (patch.isActive !== undefined) sig.isActive = patch.isActive;
  sig.updatedBy = new Types.ObjectId(userId);
  await sig.save();

  await audit("SIGNATURE_UPDATE", userId, `Sửa chữ ký "${sig.signerName}" (${patch.isActive === false ? "ẩn" : patch.isActive === true ? "hiện" : "thông tin"})`);
  return toItem(sig);
};

/** Giấy nào đang dùng chữ ký này (ở bất kỳ ô nào). */
const countDocumentsUsing = (signatureId: string) =>
  Document.countDocuments({
    $or: SIGNATURE_SLOTS.map((slot) => ({ [`meta.signatures.${slot}.signatureId`]: signatureId })),
  });

export const deleteSignatureService = async (id: string, userId: any) => {
  const sig = await Signature.findById(id).select("signerName department");
  if (!sig) throw ApiError.notFound("Không tìm thấy chữ ký");
  const used = await countDocumentsUsing(id);
  if (used > 0) {
    throw ApiError.conflict(`Chữ ký đang được dùng ở ${used} giấy. Hãy ẩn chữ ký thay vì xoá để giấy cũ vẫn in đúng`);
  }
  await sig.deleteOne();
  await audit("SIGNATURE_DELETE", userId, `Xoá chữ ký "${sig.signerName}"`);
};

/* ===============================
   DANH SÁCH CHỌN KHI LẬP GIẤY
=============================== */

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

/**
 * Chữ ký người gọi ĐƯỢC PHÉP chọn cho ô `slot` của giấy thuộc khoa `departmentId` (kèm ảnh để hiện xem trước).
 * Trả `[]` (không phải lỗi) khi người gọi không có quyền với ô đó: ô chọn trên giao diện tự ẩn.
 */
export const listSelectableSignaturesService = async (
  caller: SignatureCaller,
  departmentId: string,
  slot: SignatureSlot,
): Promise<SelectableSignature[]> => {
  if (await slotAccessDenied(caller, slot, departmentId)) return [];

  const filter: Record<string, any> = { role: SLOT_ROLE[slot], isActive: true };
  if (slot === "khth") {
    const khthDepts = await Department.find({ isActive: true }).select("code").lean();
    const ids = khthDepts.filter((d) => isPrintedAsKhth(d.code)).map((d) => d._id);
    filter.department = { $in: ids };
  } else {
    filter.department = new Types.ObjectId(departmentId);
  }

  const rows = await Signature.find(filter).select("+image").sort({ signerName: 1, createdAt: -1 }).limit(100); // không lean: xem getSignatureImageService
  return rows.map((r) => ({
    _id: String(r._id),
    slot,
    role: r.role,
    signerName: r.signerName,
    roleLabel: r.roleLabel ?? null,
    width: r.width,
    height: r.height,
    imageDataUri: toDataUri(Buffer.from(r.image!.data), r.image!.contentType),
  }));
};

/* ===============================
   GẮN VÀO GIẤY (`meta.signatures`)
=============================== */

/** Giá trị lưu trong `meta.signatures[slot]`. */
export interface AttachedSignature {
  signatureId: string;
  attachedBy: string;
  attachedAt: string;
  /** `"backfill"` = gán hàng loạt cho giấy cũ (signatureBackfill.service) — để gỡ lại đúng những ô này. Người dùng gán/đổi thì mất cờ. */
  source?: "backfill";
}
export type AttachedSignatures = Partial<Record<SignatureSlot, AttachedSignature>>;

export interface SignatureChange {
  slot: SignatureSlot;
  from?: string;
  to?: string;
  /** Tên người ký của chữ ký mới (hoặc cũ khi gỡ), để ghi nhật ký. */
  signerName: string;
  departmentName: string;
}

const SLOT_LABEL: Record<SignatureSlot, string> = {
  khth: "Phòng KHTH-VTTBYT",
  head: "Trưởng khoa/phòng",
  preparer: "Người lập",
};

/**
 * Chuẩn hoá `incoming` (từ client: `{ head: "<id>", preparer: null }`) thành `meta.signatures` lưu DB, kiểm quyền từng ô
 * bị đổi. Ô client không nhắc tới giữ nguyên; ô không đổi (cùng id) giữ nguyên người/giờ gắn cũ.
 * Trả về `signatures` mới và danh sách thay đổi để ghi nhật ký.
 */
export async function applySignaturesToMeta(params: {
  incoming: unknown;
  previous?: AttachedSignatures | null;
  caller: SignatureCaller;
  documentDepartmentId: any;
  /** Ô ký mà loại giấy này có (biên bản không có ô trưởng khoa). Không truyền = mọi ô. */
  allowedSlots?: SignatureSlot[];
}): Promise<{ signatures: AttachedSignatures; changes: SignatureChange[] }> {
  const { incoming, caller, documentDepartmentId, allowedSlots } = params;
  const previous: AttachedSignatures = { ...(params.previous ?? {}) };
  if (incoming === undefined) return { signatures: previous, changes: [] };
  if (incoming === null || typeof incoming !== "object" || Array.isArray(incoming)) {
    throw ApiError.badRequest("meta.signatures phải là đối tượng { khth?, head?, preparer? }");
  }

  const next: AttachedSignatures = { ...previous };
  const changes: SignatureChange[] = [];

  for (const [key, raw] of Object.entries(incoming as Record<string, unknown>)) {
    if (!isSignatureSlot(key)) throw ApiError.badRequest(`Ô ký không hợp lệ: ${key}`);
    const slot: SignatureSlot = key;
    if (allowedSlots && !allowedSlots.includes(slot)) throw ApiError.badRequest(`Loại giấy này không có ô ký "${SLOT_LABEL[slot]}"`);
    // Chấp nhận id thuần, `{ signatureId }` (client gửi lại nguyên giá trị đã lưu) hoặc null/"" = gỡ.
    const wantedId =
      raw === null || raw === "" ? null : typeof raw === "string" ? raw : (raw as any)?.signatureId ? String((raw as any).signatureId) : null;
    if (wantedId !== null && !mongoose.isValidObjectId(wantedId)) throw ApiError.badRequest("ID chữ ký không hợp lệ");

    const currentId = previous[slot]?.signatureId ? String(previous[slot]!.signatureId) : null;
    if (wantedId === currentId) continue; // không đổi

    const denied = await slotAccessDenied(caller, slot, documentDepartmentId);
    if (denied) throw ApiError.forbidden(denied);

    if (wantedId === null) {
      const old = currentId ? await Signature.findById(currentId).populate("department", "name").select("signerName department").lean() : null;
      delete next[slot];
      changes.push({ slot, from: currentId ?? undefined, signerName: old?.signerName ?? "", departmentName: (old?.department as any)?.name ?? "" });
      continue;
    }

    const sig: any = await Signature.findById(wantedId).populate("department", "name code").select("-image").lean();
    if (!sig) throw ApiError.badRequest("Không tìm thấy chữ ký đã chọn");
    const misfit = signatureFitsSlot(sig, slot, documentDepartmentId);
    if (misfit) throw ApiError.badRequest(misfit);

    next[slot] = { signatureId: wantedId, attachedBy: String(caller.userId), attachedAt: new Date().toISOString() };
    changes.push({ slot, from: currentId ?? undefined, to: wantedId, signerName: sig.signerName, departmentName: sig.department?.name ?? "" });
  }

  return { signatures: next, changes };
}

/** Ghi nhật ký "ai gán/gỡ chữ ký nào vào giấy nào" — gọi trong cùng transaction với ghi giấy. */
export async function recordSignatureChanges(params: {
  changes: SignatureChange[];
  userId: any;
  documentCode?: string;
  documentTitle?: string;
  /** Ghi chú thêm cuối mỗi dòng nhật ký (VD "(gán hàng loạt cho giấy cũ)"). */
  noteSuffix?: string;
  session?: ClientSession;
}) {
  const { changes, userId, documentCode, documentTitle, session, noteSuffix = "" } = params;
  if (changes.length === 0) return;
  const docLabel = documentCode ? `giấy ${documentCode}` : `giấy "${documentTitle ?? ""}"`;
  await UserAudit.create(
    changes.map((c) => ({
      user: userId,
      action: "SIGNATURE_ATTACH",
      performedBy: userId,
      note: c.to
        ? `Gán chữ ký ${SLOT_LABEL[c.slot]} "${c.signerName}" (${c.departmentName}) vào ${docLabel}${noteSuffix}`
        : `Gỡ chữ ký ${SLOT_LABEL[c.slot]} "${c.signerName}" khỏi ${docLabel}${noteSuffix}`,
    })),
    session ? { session, ordered: true } : { ordered: true },
  );
}

/* ===============================
   NẠP ẢNH ĐỂ IN (bản giấy + PDF)
=============================== */

export interface PaperSignatureImage {
  signatureId: string;
  signerName: string;
  width: number;
  height: number;
  dataUri: string;
}
export type PaperSignatureImages = Partial<Record<SignatureSlot, PaperSignatureImage>>;

/**
 * Nạp ảnh các chữ ký đã gắn trong `meta.signatures` để nhúng vào bản giấy/PDF. KHÔNG kiểm quyền: ai xem được giấy thì
 * thấy chữ ký đã gắn trên giấy (đúng như giấy in). Chữ ký đã ẩn vẫn in cho giấy cũ.
 */
export async function loadPaperSignatureImages(meta: unknown): Promise<PaperSignatureImages> {
  const attached = (meta as any)?.signatures as AttachedSignatures | undefined;
  if (!attached || typeof attached !== "object") return {};

  const entries = SIGNATURE_SLOTS.flatMap((slot) => {
    const id = attached[slot]?.signatureId;
    return id && mongoose.isValidObjectId(id) ? [{ slot, id: String(id) }] : [];
  });
  if (entries.length === 0) return {};

  const rows = await Signature.find({ _id: { $in: entries.map((e) => e.id) } }).select("+image"); // không lean: xem getSignatureImageService
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  const out: PaperSignatureImages = {};
  for (const { slot, id } of entries) {
    const r = byId.get(id);
    if (!r?.image?.data) continue;
    out[slot] = {
      signatureId: id,
      signerName: r.signerName,
      width: r.width,
      height: r.height,
      dataUri: toDataUri(Buffer.from(r.image.data), r.image.contentType),
    };
  }
  return out;
}

// services/documents/paperDraft.service.ts
//
// DEV-139 — "bản giấy nháp": dựng bản giấy của một giấy đề xuất/biên bản CHƯA LƯU để người dùng gõ thẳng lên tờ giấy
// (màn tạo mới), kèm các nhắc giúp phân biệt loại giấy. KHÔNG ghi DB. Bản giấy dựng bằng đúng `buildPaperModel` nên
// giống hệt bản giấy lúc xem/in sau khi lưu (cùng nguồn với `GET /documents/:id/paper` và PDF).
import { Types } from "mongoose";
import ApiError from "../../shared/errors/ApiError";
import Department from "../../models/departments/department.model";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { foldVietnamese } from "../../shared/utils/vietnameseText.util";
import { resolvePaperDate, toVnDateKey, vnDayRange } from "../../shared/utils/paperDate.util";
import { validateDocumentRule, validateReference } from "./documents.validator";
import { canCreateInDepartment } from "./documents.scope";
import { findActiveReportForProposal, findProposalIdsWithActiveReports } from "./documents.query";
import { buildPaperModel, getProposalRows, type PaperModel } from "./documentForm.template";
import { hasPrinterPartRow, suggestProposalHints, type ProposalHint } from "./proposalTypeHints";
import { allowedSignatureSlots } from "../../shared/constants/documentForms";
import { applySignaturesToMeta, loadPaperSignatureImages, type PaperSignatureImages } from "../signatures/signatures.service";

export interface PaperDraftInput {
  category: DocumentCategory;
  subType: DocumentSubType;
  department: any;
  /** `YYYY-MM-DD` (giờ VN); không có = hôm nay. */
  createdAt?: string;
  referenceTo?: string;
  /** DEV-140: `meta` của giấy đề xuất CHƯA LƯU (biên bản lập cùng lúc). Chỉ dùng khi không có `referenceTo`. */
  referenceMeta?: Record<string, any>;
  meta?: Record<string, any>;
  /** Quyền theo khoa — giống `createDocumentService`. */
  callerDepartment?: any;
  isAdmin: boolean;
  canCreateAllDepartments: boolean;
  /** DEV-145 — người gọi + quyền gán chữ ký, để kiểm `meta.signatures` đúng luật như lúc lưu thật. */
  userId?: any;
  canAttachHeadSignature?: boolean;
  canAttachAnyDepartmentSignature?: boolean;
}

export interface DraftDocumentRef {
  id: string;
  documentCode: string;
  title: string;
}

export interface PaperDraftResult {
  paper: PaperModel;
  /** Nhắc chọn loại giấy (chỉ nhắc, người dùng tự quyết). Rỗng với biên bản. */
  hints: ProposalHint[];
  /** Giấy ĐÃ LƯU cùng khoa + cùng loại + cùng ngày + trùng tên thiết bị (cùng khoá dò trùng với import Excel). */
  duplicates: DraftDocumentRef[];
  /**
   * Giấy thay mực cùng khoa + cùng ngày — chỉ trả khi đang lập giấy thay mực có linh kiện máy in: quy tắc DEV-133
   * 4.2bis là linh kiện máy in gắn vào giấy thay mực cùng ngày + lập biên bản, chứ không tạo giấy mới.
   */
  sameDayInkProposals: Array<DraftDocumentRef & { hasReport: boolean }>;
  /** Biên bản: giấy đề xuất được tham chiếu đã có biên bản đang hoạt động (lưu sẽ bị 409). */
  existingReport: DraftDocumentRef | null;
  /** DEV-140: khoa/phòng của giấy — để frontend điền sẵn địa điểm + người đại diện cho biên bản lập cùng lúc (USER không đọc được `GET /departments`). */
  department: DraftDepartmentInfo;
}

export interface DraftDepartmentInfo {
  name: string;
  code: string;
  shortName: string | null;
  representativeSalutation: string | null;
  representativeName: string | null;
}

const MAX_LISTED = 5;

const fold = (s: unknown) => foldVietnamese(typeof s === "string" ? s : "").trim();

const toRef = (d: { _id: any; documentCode?: string; title?: string }): DraftDocumentRef => ({
  id: String(d._id),
  documentCode: d.documentCode ?? "",
  title: d.title ?? "",
});

export const buildPaperDraftService = async (input: PaperDraftInput): Promise<PaperDraftResult> => {
  const { category, subType, department, referenceTo } = input;

  // Quyền theo khoa: cùng luật với tạo thật (không để người khoa này xem trước giấy của khoa khác).
  if (!canCreateInDepartment(input, department)) {
    throw ApiError.forbidden(
      input.callerDepartment
        ? "Không có quyền tạo tài liệu cho phòng ban khác"
        : "Tài khoản chưa thuộc khoa/phòng nào, không thể tạo tài liệu",
    );
  }

  const rule = validateDocumentRule(category, subType);
  if (category === DocumentCategory.REFERENCE) throw ApiError.badRequest("Loại tài liệu này không có bản giấy");

  const createdAt = resolvePaperDate(input.createdAt);

  const dept = await Department.findById(department)
    .select("name code shortName representativeSalutation representativeName isActive deletedAt")
    .lean();
  if (!dept) throw ApiError.notFound("Không tìm thấy khoa/phòng");
  if (dept.isActive === false || dept.deletedAt) throw ApiError.badRequest("Khoa/phòng đã ngừng hoạt động");

  // DEV-140: biên bản lập cùng lúc với giấy đề xuất chưa lưu → chưa có `referenceTo`, dựng theo meta giấy đang gõ.
  // Không tra DB giấy đề xuất (chưa tồn tại); lúc lưu thật `createDocumentService` vẫn kiểm đủ ràng buộc.
  const inlineProposal = rule.requireReference && !referenceTo && !!input.referenceMeta;

  // Biên bản: đúng các ràng buộc lúc tạo (có giấy đề xuất, cùng loại, cùng khoa, chưa bị xoá).
  if (!inlineProposal) await validateReference({ rule, referenceTo, department });

  let referencedProposalMeta: Record<string, any> | null = inlineProposal ? (input.referenceMeta as Record<string, any>) : null;
  let existingReport: DraftDocumentRef | null = null;
  if (rule.requireReference && referenceTo) {
    const proposal = await Document.findById(referenceTo).select("meta").lean();
    referencedProposalMeta = (proposal?.meta as Record<string, any>) ?? null;
    const found = await findActiveReportForProposal(referenceTo, subType);
    existingReport = found ? toRef(found) : null;
  }

  const meta = (input.meta ?? {}) as Record<string, any>;

  // DEV-145: giấy đề xuất đang gõ có thể đã chọn chữ ký — kiểm quyền đúng như lúc lưu rồi nạp ảnh để xem trước. Không kiểm
  // thì xem trước thành đường vòng đọc ảnh chữ ký của khoa khác.
  let signatureImages: PaperSignatureImages = {};
  const allowedSlots = allowedSignatureSlots(subType);
  if ("signatures" in meta && allowedSlots.length > 0) {
    const { signatures } = await applySignaturesToMeta({
      allowedSlots,
      incoming: meta.signatures,
      caller: {
        userId: input.userId,
        isAdmin: input.isAdmin,
        department: input.callerDepartment,
        canAttachHead: input.canAttachHeadSignature === true,
        canAttachAnyDepartment: input.canAttachAnyDepartmentSignature === true,
      },
      documentDepartmentId: department,
    });
    signatureImages = await loadPaperSignatureImages({ signatures });
  }

  const paper = buildPaperModel({
    subType,
    createdAt,
    meta,
    department: dept as any,
    referencedProposalMeta,
    signatureImages,
  });
  if (!paper) throw ApiError.badRequest("Loại tài liệu này không có bản giấy");

  const departmentInfo: DraftDepartmentInfo = {
    name: dept.name,
    code: dept.code,
    shortName: (dept as any).shortName ?? null,
    representativeSalutation: (dept as any).representativeSalutation ?? null,
    representativeName: (dept as any).representativeName ?? null,
  };

  if (category !== DocumentCategory.PROPOSAL) {
    return { paper, hints: [], duplicates: [], sameDayInkProposals: [], existingReport, department: departmentInfo };
  }

  const rows = getProposalRows(meta).map((r) => ({ name: r.name, note: r.note }));
  const hints = suggestProposalHints(subType, rows);

  const day = vnDayRange(toVnDateKey(createdAt));
  const sameDay = {
    category: DocumentCategory.PROPOSAL,
    department: new Types.ObjectId(String(department)),
    isActive: true,
    createdAt: { $gte: day.start, $lt: day.end },
  };

  // Dò trùng: cùng khoa + loại + ngày và có ít nhất 1 tên thiết bị trùng (so không dấu, không phân biệt hoa/thường).
  const names = new Set(rows.map((r) => fold(r.name)).filter(Boolean));
  let duplicates: DraftDocumentRef[] = [];
  if (names.size > 0) {
    const candidates = await Document.find({ ...sameDay, subType }).select("documentCode title meta.items.deviceName").limit(50).lean();
    duplicates = candidates
      .filter((d) => ((d.meta as any)?.items ?? []).some((it: any) => names.has(fold(it?.deviceName))))
      .slice(0, MAX_LISTED)
      .map(toRef);
  }

  let sameDayInkProposals: PaperDraftResult["sameDayInkProposals"] = [];
  if (subType === DocumentSubType.PROPOSE_INK && hasPrinterPartRow(rows)) {
    const inks = await Document.find({ ...sameDay, subType: DocumentSubType.PROPOSE_INK })
      .select("documentCode title")
      .sort({ createdAt: 1 })
      .limit(MAX_LISTED)
      .lean();
    const withReport = new Set((await findProposalIdsWithActiveReports(inks.map((d) => d._id))).map(String));
    sameDayInkProposals = inks.map((d) => ({ ...toRef(d), hasReport: withReport.has(String(d._id)) }));
  }

  return { paper, hints, duplicates, sameDayInkProposals, existingReport, department: departmentInfo };
};

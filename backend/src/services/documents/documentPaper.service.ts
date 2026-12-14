// services/documents/documentPaper.service.ts
//
// DEV-126 (2026-12-03) — nạp dữ liệu cần để dựng "bản giấy" của một Document và
// trả mô hình bản giấy (`PaperModel`) cho trang web xem trước. PDF
// (`documentPdf.service.ts`) dùng CHUNG hàm nạp này, nên bản xem trước trên web
// và bản PDF luôn khớp nhau (cùng `buildPaperModel`).
import mongoose from "mongoose";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import ApiError from "../../shared/errors/ApiError";
import { allowedSignatureSlots, isReportFormSubType, REPORT_FORMS } from "../../shared/constants/documentForms";
import { buildPaperModel, type FormDocumentInput, type PaperModel } from "./documentForm.template";
import { loadPaperSignatureImages, type PaperSignatureImages } from "../signatures/signatures.service";

/** Nạp document (đã populate khoa/người tạo/tài sản) + `meta` của giấy đề xuất được biên bản tham chiếu. */
export async function loadDocumentForPaper(documentId: any) {
  if (!mongoose.Types.ObjectId.isValid(documentId)) {
    throw ApiError.badRequest("Document ID không hợp lệ");
  }

  const doc = await Document.findOne({ _id: documentId, isActive: true })
    .populate("department", "name code shortName")
    .populate("createdBy", "fullName username")
    .populate("relatedAsset", "name");
  if (!doc) throw ApiError.notFound("Không tìm thấy document");

  // Biên bản chưa ghi tên thiết bị thì lấy từ giấy đề xuất được tham chiếu.
  let referencedProposalMeta: Record<string, any> | null = null;
  const firstReference = Array.isArray(doc.referenceTo) ? doc.referenceTo[0] : undefined;
  if (isReportFormSubType(doc.subType) && firstReference) {
    const proposal = await Document.findOne({ _id: firstReference }).select("meta").lean();
    referencedProposalMeta = (proposal?.meta as Record<string, any>) ?? null;
  }

  // [DEV-145/146] Ảnh chữ ký đã gắn vào giấy đề xuất và biên bản (không kiểm quyền: ai xem được giấy thì thấy chữ ký in trên giấy).
  const signatureImages = allowedSignatureSlots(doc.subType).length > 0 ? await loadPaperSignatureImages(doc.meta) : {};

  return { doc, referencedProposalMeta, signatureImages };
}

/**
 * [DEV-143] Biên bản (CHECK_DAMAGE / CONFIRM_STATUS) đang hoạt động của một giấy đề xuất, cùng khoa với giấy, cũ trước mới sau.
 * PDF giấy đề xuất in kèm các biên bản này ngay sau tờ giấy. Chỉ lấy biên bản CÙNG khoa để người xem được giấy
 * (đã qua guard theo khoa của route) không đọc nhầm biên bản của khoa khác. Giấy không phải giấy đề xuất → `[]`.
 * [DEV-150, L3-06, user chốt 2026-12-13] CHỈ biên bản đã duyệt (approved/completed): biên bản nháp, đang chờ duyệt, bị từ chối
 * hoặc đã huỷ không in kèm vào bản PDF chính thức.
 */
export async function loadReportsForProposal(proposal: { _id: any; category?: string; department?: any }) {
  if (proposal.category !== DocumentCategory.PROPOSAL) return [];
  const departmentId = proposal.department?._id ?? proposal.department;
  return Document.find({
    category: DocumentCategory.REPORT,
    subType: { $in: Object.keys(REPORT_FORMS) as DocumentSubType[] },
    referenceTo: proposal._id,
    department: departmentId,
    isActive: true,
    workflowStatus: { $in: ["approved", "completed"] },
  })
    .sort({ createdAt: 1 })
    .populate("department", "name code shortName")
    .populate("relatedAsset", "name");
}

export function toFormInput(
  doc: { subType: string; createdAt?: any; meta?: any; department?: any; relatedAsset?: any },
  referencedProposalMeta: Record<string, any> | null,
  signatureImages?: PaperSignatureImages | null,
): FormDocumentInput {
  return {
    subType: doc.subType,
    createdAt: doc.createdAt,
    meta: (doc.meta ?? {}) as Record<string, any>,
    department: doc.department,
    relatedAssetName: (doc.relatedAsset as any)?.name ?? null,
    referencedProposalMeta,
    signatureImages: signatureImages ?? null,
  };
}

export interface DocumentPaperResult {
  /** `null` khi loại tài liệu không có mẫu giấy (MANUAL). */
  paper: PaperModel | null;
}

export const getDocumentPaperService = async (documentId: any): Promise<DocumentPaperResult> => {
  const { doc, referencedProposalMeta, signatureImages } = await loadDocumentForPaper(documentId);
  return { paper: buildPaperModel(toFormInput(doc, referencedProposalMeta, signatureImages)) };
};

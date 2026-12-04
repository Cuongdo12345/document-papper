// services/documents/documentPaper.service.ts
//
// DEV-126 (2026-12-03) — nạp dữ liệu cần để dựng "bản giấy" của một Document và
// trả mô hình bản giấy (`PaperModel`) cho trang web xem trước. PDF
// (`documentPdf.service.ts`) dùng CHUNG hàm nạp này, nên bản xem trước trên web
// và bản PDF luôn khớp nhau (cùng `buildPaperModel`).
import mongoose from "mongoose";
import { Document } from "../../models/documents/document.model";
import ApiError from "../../shared/errors/ApiError";
import { isReportFormSubType } from "../../shared/constants/documentForms";
import { assertNotStatementDocument } from "./documents.validator";
import { buildPaperModel, type FormDocumentInput, type PaperModel } from "./documentForm.template";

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
  assertNotStatementDocument(doc); // DEV-130: bảng kê không có bản giấy / PDF

  // Biên bản chưa ghi tên thiết bị thì lấy từ giấy đề xuất được tham chiếu.
  let referencedProposalMeta: Record<string, any> | null = null;
  const firstReference = Array.isArray(doc.referenceTo) ? doc.referenceTo[0] : undefined;
  if (isReportFormSubType(doc.subType) && firstReference) {
    const proposal = await Document.findOne({ _id: firstReference }).select("meta").lean();
    referencedProposalMeta = (proposal?.meta as Record<string, any>) ?? null;
  }

  return { doc, referencedProposalMeta };
}

export function toFormInput(
  doc: { subType: string; createdAt?: any; meta?: any; department?: any; relatedAsset?: any },
  referencedProposalMeta: Record<string, any> | null,
): FormDocumentInput {
  return {
    subType: doc.subType,
    createdAt: doc.createdAt,
    meta: (doc.meta ?? {}) as Record<string, any>,
    department: doc.department,
    relatedAssetName: (doc.relatedAsset as any)?.name ?? null,
    referencedProposalMeta,
  };
}

export interface DocumentPaperResult {
  /** `null` khi loại tài liệu không có mẫu giấy (MANUAL). */
  paper: PaperModel | null;
}

export const getDocumentPaperService = async (documentId: any): Promise<DocumentPaperResult> => {
  const { doc, referencedProposalMeta } = await loadDocumentForPaper(documentId);
  return { paper: buildPaperModel(toFormInput(doc, referencedProposalMeta)) };
};

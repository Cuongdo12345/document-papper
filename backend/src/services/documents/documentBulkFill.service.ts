// services/documents/documentBulkFill.service.ts
//
// DEV-126 (2026-12-03) — điền hàng loạt thông tin biên bản (khuôn B: địa điểm,
// thành phần tham gia, hướng khắc phục) cho các biên bản nhập từ Excel còn trống.
// Tái dùng NGUYÊN VẸN `updateDocumentService` cho từng biên bản (giữ đúng quyền
// theo khoa, khoá "đã duyệt", lịch sử phiên bản, audit), giống cách
// `bulkDeleteDocumentService` tái dùng `deleteDocumentService`. 1 biên bản lỗi
// không chặn các biên bản còn lại.
import { Document, DocumentCategory } from "../../models/documents/document.model";
import ApiError from "../../shared/errors/ApiError";
import { updateDocumentService } from "./document.service";
import { isDepartmentReport, reportLocationFromDepartment, reportRepresentativeFromDepartment } from "./documentForm.template";

export interface BulkFillPatch {
  location?: string;
  participants?: { salutation?: string; fullName: string; position?: string }[];
  remedy?: string;
  /**
   * [DEV-134] true + không gửi `location`: địa điểm của TỪNG biên bản tự lấy theo khoa/phòng của biên bản
   * (biên bản luôn cùng khoa với giấy đề xuất). Có `location` thì dùng `location`.
   */
  locationFromDepartment?: boolean;
  /**
   * [DEV-135] true: biên bản của khoa/phòng được thêm dòng người đại diện của khoa (nếu khoa đã nhập) và
   * "người sử dụng" = người đại diện khi còn trống. Biên bản của Phòng KHTH-VTTBYT không đổi.
   */
  representativeFromDepartment?: boolean;
}

export interface BulkFillActor {
  userId: any;
  callerDepartment?: any;
  isAdmin: boolean;
  canUpdateAllDepartments: boolean;
}

export interface BulkFillResult {
  /** Đã điền ít nhất 1 trường. */
  updatedIds: string[];
  /** Hợp lệ nhưng không có gì để điền (mọi trường đã có dữ liệu, hoặc không đổi). */
  unchangedIds: string[];
  failed: { id: string; message: string }[];
}

const isBlank = (v: unknown): boolean => v == null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);

const isRepresentativeLine = (p: { position?: string } | undefined): boolean => /^đại diện(\s|$)/i.test((p?.position ?? "").trim());

/**
 * [DEV-135] Thêm người đại diện khoa lên đầu `participants` (nếu chưa có dòng "đại diện …"). Trả `null` nếu không có
 * gì đổi. Không bao giờ ghi đè dữ liệu đã nhập. (DEV-141: không còn điền `deviceUser`.)
 */
export function applyRepresentative(
  meta: Record<string, any>,
  rep: { salutation: string; fullName: string; position: string } | null,
): Record<string, any> | null {
  if (!rep) return null;
  const next: Record<string, any> = { ...meta };
  let changed = false;
  const people: any[] = Array.isArray(meta.participants) ? meta.participants : [];
  if (!people.some(isRepresentativeLine)) {
    next.participants = [rep, ...people];
    changed = true;
  }
  // [DEV-141] Không còn tự điền `deviceUser`: mẫu biên bản của khoa/phòng không in dòng "Họ và tên người sử dụng".
  return changed ? next : null;
}

/** Gộp `patch` vào `meta` hiện có. Trả `null` nếu không có trường nào thay đổi. */
export function mergeReportPatch(
  meta: Record<string, any>,
  patch: BulkFillPatch,
  fillBlankOnly: boolean,
): Record<string, any> | null {
  const next: Record<string, any> = { ...meta };
  let changed = false;
  for (const key of ["location", "participants", "remedy"] as const) {
    const value = patch[key];
    if (isBlank(value)) continue;
    if (fillBlankOnly && !isBlank(meta[key])) continue;
    if (JSON.stringify(meta[key]) === JSON.stringify(value)) continue;
    next[key] = value;
    changed = true;
  }
  return changed ? next : null;
}

export const bulkFillReportsService = async (
  ids: string[],
  patch: BulkFillPatch,
  fillBlankOnly: boolean,
  actor: BulkFillActor,
): Promise<BulkFillResult> => {
  const results = await Promise.allSettled(
    ids.map(async (id): Promise<"updated" | "unchanged"> => {
      const doc = await Document.findOne({ _id: id, isActive: true })
        .select("category meta department")
        .populate("department", "name code shortName representativeSalutation representativeName")
        .lean();
      if (!doc) throw ApiError.notFound("Không tìm thấy tài liệu");
      if (doc.category !== DocumentCategory.REPORT) throw ApiError.badRequest("Chỉ áp dụng cho biên bản");

      const { locationFromDepartment, representativeFromDepartment, ...fields } = patch;
      const docPatch: BulkFillPatch = { ...fields };
      if (isBlank(docPatch.location) && locationFromDepartment) {
        docPatch.location = reportLocationFromDepartment(doc.department as any);
      }

      const currentMeta = (doc.meta ?? {}) as Record<string, any>;
      let merged = mergeReportPatch(currentMeta, docPatch, fillBlankOnly);
      if (representativeFromDepartment && isDepartmentReport(doc.department as any)) {
        const withRep = applyRepresentative(merged ?? currentMeta, reportRepresentativeFromDepartment(doc.department as any));
        if (withRep) merged = withRep;
      }
      if (!merged) return "unchanged";

      await updateDocumentService({ id, ...actor, updateData: { meta: merged } });
      return "updated";
    }),
  );

  const out: BulkFillResult = { updatedIds: [], unchangedIds: [], failed: [] };
  results.forEach((r, i) => {
    const id = ids[i];
    if (r.status === "fulfilled") {
      (r.value === "updated" ? out.updatedIds : out.unchangedIds).push(id);
    } else {
      out.failed.push({ id, message: r.reason instanceof ApiError ? r.reason.message : "Điền thông tin thất bại" });
    }
  });
  return out;
};

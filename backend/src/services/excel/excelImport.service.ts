import ExcelJS from "exceljs";
import { Types } from "mongoose";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { Buffer } from "buffer";
import { parseExcelDateStrict } from "../../shared/utils/formatDate";
import { generateDocumentCode } from "../../shared/utils/generateDocumentCode";
import { parseInspectionJSONLike } from "../../shared/helpers/parse-doc";
import ApiError from "../../shared/errors/ApiError";
import { ImportHistory } from "../../models/importAudit/importhistory.model";
import { DocumentVersion } from "../../models/documents/documentVersion.model";
import { parsePaginationQuery, buildPaginationMeta } from "../../shared/utils/Queryparsing.util";
import {
  MAX_IMPORT_ROWS,
  MAX_STORED_ERRORS,
  VALID_PROPOSAL_SUBTYPES,
  resolveProposalSubType,
} from "../../shared/constants/excel.constants";
import { validateImportHeaderRow } from "../../shared/helpers/importHeaderValidator.helper";
import {
  normalizeDepartmentKey,
  findDepartmentsCaseInsensitive,
  isDepartmentDeleted,
  deletedDepartmentMessage,
} from "../../shared/helpers/departmentLookup.helper";
import { resolveImportStatus } from "../../shared/helpers/importStatus.helper";
import { withTransaction } from "../../shared/utils/withTransaction";
import { logger } from "../../shared/logger/logger";
import { toVnDateKey, vnDayRange } from "../../shared/utils/paperDate.util";
import { canCreateInDepartment } from "../documents/documents.scope";

// Alias giữ nguyên tên type cũ tại chỗ dùng bên dưới.
type RawPaginationQuery = Record<string, any>;

/** Số trong ô Excel: ô có công thức trả về `{formula, result}` — lấy `result` (trước đây ra NaN → bị đọc thành 0 âm thầm). */
const cellNumber = (value: ExcelJS.CellValue): number => {
  const raw = value && typeof value === "object" && "result" in value ? (value as { result?: unknown }).result : value;
  return Number(raw) || 0;
};

/* =========================================================================
   IMPORT DOCUMENTS FROM EXCEL (mục 🟠#1: hỗ trợ dryRun)
   Header validation: xem `helpers/importHeaderValidator.helper.ts`.

   ⚠️ THÊM TRANSACTION (per-row, KHÔNG bọc cả vòng lặp): mỗi dòng Excel có
   thể ghi 2 Document liên kết logic (`proposal` + `report` với
   `referenceTo: [proposal._id]`). Nếu write thứ 2 lỗi sau khi write thứ 1
   đã thành công, sẽ để lại 1 proposal "mồ côi" (được lưu) dù dòng đó bị
   báo là lỗi trong `result.errors[]`. Bọc `withTransaction` quanh đúng 2
   write này (KHÔNG bọc cả `for`) để giữ đúng hành vi cố ý hiện có: file
   500 dòng, 1 dòng lỗi thì CHỈ dòng đó rollback, 499 dòng khác vẫn import
   bình thường — transaction trùm cả vòng lặp sẽ phá vỡ đúng hành vi này.

   `generateDocumentCode` KHÔNG truyền session (giữ nguyên, xem giải thích
   trong `generateDocumentCode.ts`) — cơ chế Counter Collection chỉ đảm bảo
   unique, không đảm bảo gapless, rollback làm "mất" 1 số thứ tự là chấp
   nhận được, không phải bug.
========================================================================= */
/**
 * DEV-150 (L3-04, user chốt 2026-12-13): người nhập chỉ được nhập giấy cho khoa của mình, trừ ADMIN hoặc người có
 * `DOCUMENT_CREATE_ALL_DEPARTMENTS` — cùng quy tắc với tạo giấy trên web (`canCreateInDepartment`).
 * Bắt buộc truyền: thiếu `actor` thì không có khoa nào được nhập (fail-closed).
 */
export interface ImportActor {
  isAdmin: boolean;
  canCreateAllDepartments?: boolean;
  callerDepartment?: any;
}

export interface ImportOptions {
  actor: ImportActor;
  dryRun?: boolean;
  fileName?: string;
}

/**
 * DEV-144 (B7, user chốt 2026-12-10): nhập Excel chỉ được CẬP NHẬT giấy còn là bản nháp.
 * Trả lý do BỎ QUA dòng (null = được cập nhật): giấy đã ẩn/xoá mềm, đã duyệt/hoàn tất (cùng khoá với sửa trên web),
 * hoặc đang trong quy trình duyệt (pending + đã có workflow). Giấy bị từ chối/huỷ vẫn là bản chưa chốt.
 * Giấy chưa gửi duyệt giữ workflowStatus mặc định "pending" nhưng chưa có workflowInstanceId → vẫn là bản nháp.
 */
export const proposalImportSkipReason = (proposal: any): string | null => {
  if (proposal.isActive === false) return "giấy này đã bị ẩn/xoá, không cập nhật";
  if (proposal.workflowStatus === "approved" || proposal.workflowStatus === "completed") {
    return "giấy này đã duyệt/hoàn tất, không ghi đè";
  }
  if (proposal.workflowStatus === "pending" && proposal.workflowInstanceId) {
    return "giấy này đang trong quy trình duyệt, không ghi đè";
  }
  return null;
};

export const importDocumentsExcel = async (
  fileBuffer: Buffer,
  userId: any,
  options: ImportOptions,
) => {
  const { dryRun = false, fileName = "unknown.xlsx", actor } = options;

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(fileBuffer as any);

  // BUG FIX: `getWorksheet(1)` tra theo ID GỐC lưu trong file .xlsx (không
  // phải vị trí tab) — file do Excel/LibreOffice/WPS lưu qua nhiều lần
  // xoá/tạo sheet thường có ID sheet đầu != 1, khiến hàm trả về undefined
  // dù file hợp lệ. `workbook.worksheets[0]` mới đúng nghĩa "sheet đầu tiên
  // theo vị trí tab" (typed rõ trong exceljs: "return worksheets in order").
  const sheet = workbook.worksheets[0];
  if (!sheet) throw ApiError.badRequest("Không tìm thấy sheet");

  validateImportHeaderRow(sheet);

  const totalDataRows = sheet.rowCount - 1;
  if (totalDataRows > MAX_IMPORT_ROWS) {
    throw ApiError.badRequest(
      `File vượt quá ${MAX_IMPORT_ROWS} dòng dữ liệu (hiện có ${totalDataRows} dòng) — vui lòng chia nhỏ file.`,
    );
  }

  const result = {
    dryRun,
    created: 0,
    updated: 0,
    reportsCreated: 0,
    totalRows: 0,
    errors: [] as any[],
    preview: [] as any[],
  };

  const departmentNames = new Set<string>();
  for (let i = 2; i <= sheet.rowCount; i++) {
    const name = sheet.getRow(i).getCell(3).value?.toString().trim();
    if (name) departmentNames.add(name);
  }

  const departmentMap = await findDepartmentsCaseInsensitive(departmentNames);

  for (let i = 2; i <= sheet.rowCount; i++) {
    const row = sheet.getRow(i);

    const isRowBlank = [2, 3, 4, 5, 6, 7, 8, 9, 10].every((col) => {
      const value = row.getCell(col).value;
      return (
        value === null || value === undefined || String(value).trim() === ""
      );
    });
    if (isRowBlank) continue;

    result.totalRows++;

    try {
      // Nhận cả tên tiếng Việt ("Đề xuất mực in") lẫn mã gốc ("PROPOSE_INK"); không nhận ra thì giữ nguyên
      // chữ user gõ để báo "Loại giấy không hợp lệ" bên dưới.
      const subTypeText = row.getCell(2).value?.toString().trim();
      const subType = subTypeText ? (resolveProposalSubType(subTypeText) ?? subTypeText) : subTypeText;
      const departmentName = row.getCell(3).value?.toString().trim();
      const title = row.getCell(4).value?.toString().trim();
      const deviceName = row.getCell(5).value?.toString().trim();
      const createdAt = parseExcelDateStrict(
        row.getCell(6).value,
        `Ngày đề xuất (dòng ${i})`,
      );
      const quantity = cellNumber(row.getCell(7).value);
      const unitPrice = cellNumber(row.getCell(8).value);
      const note = row.getCell(9).value?.toString().trim();
      const inspectionResult = row.getCell(10).value?.toString().trim();

      const totalPrice = quantity * unitPrice;

      if (!subType || !departmentName) {
        result.errors.push({ row: i, message: "Thiếu Loại giấy hoặc Khoa" });
        continue;
      }

      if (!VALID_PROPOSAL_SUBTYPES.includes(subType)) {
        result.errors.push({ row: i, message: "Loại giấy không hợp lệ" });
        continue;
      }
      // Đã kiểm tra thuộc VALID_PROPOSAL_SUBTYPES ở trên — chỉ thu hẹp kiểu cho
      // query/create (mongoose 9.10 kiểm tra kiểu filter chặt hơn, DEV-099).
      const proposalSubType = subType as DocumentSubType;

      const department = departmentMap.get(
        normalizeDepartmentKey(departmentName),
      );
      if (!department) {
        result.errors.push({
          row: i,
          message: `Không tìm thấy khoa: ${departmentName}`,
        });
        continue;
      }
      // BR-06 (DEV-100): khoa đã xoá mềm không nhận tài liệu mới — báo lỗi
      // đúng dòng (cả khi dryRun) thay vì âm thầm gắn vào khoa đang bị ẩn.
      if (isDepartmentDeleted(department)) {
        result.errors.push({ row: i, message: deletedDepartmentMessage(department) });
        continue;
      }

      // DEV-150 (L3-04): chặn nhập vào khoa không phải khoa của người nhập (cả khi xem trước).
      if (!canCreateInDepartment(actor, department._id)) {
        result.errors.push({ row: i, message: `Bạn không có quyền nhập giấy cho khoa: ${departmentName}` });
        continue;
      }

      // DEV-150 (L3-03): dò giấy trùng theo NGÀY (giờ VN) thay vì đúng thời điểm — giấy lập trên web mang giờ lập,
      // giấy nhập từ Excel mang 07:00, nên so đúng thời điểm không bao giờ khớp.
      const sameDay = vnDayRange(toVnDateKey(createdAt));
      const sameDayFilter = { $gte: sameDay.start, $lt: sameDay.end };

      let proposal: any;
      let action: "create" | "update";

      let willCreateReport = false;
      const parsedInspection = parseInspectionJSONLike(inspectionResult);

      if (!dryRun) {
        // DEV-025/ARCH-21: trước đây `proposal` được đọc (`Document.findOne`)
        // TRƯỚC khi vào transaction — window TOCTOU (time-of-check-to-time-
        // of-use): 2 import đồng thời cùng dòng dữ liệu đều đọc "chưa tồn
        // tại" rồi cùng tạo mới → trùng lặp Proposal thay vì 1 create + 1
        // update như kỳ vọng. Nay đọc lại NGAY BÊN TRONG transaction (cùng
        // `session`) — đúng pattern đã dùng cho `existingReport` bên dưới —
        // đóng race window. Trả kết quả TỪ callback (không mutate biến
        // ngoài) — nếu `withTransaction` retry do lỗi tạm thời, callback
        // chạy lại từ đầu với state SẠCH (đọc lại `proposal` thật trong
        // transaction mới, không bị "nhiễm" giá trị từ attempt trước đã
        // rollback).
        const txResult = await withTransaction(async (session) => {
          // DEV-144 (B7): ưu tiên bản đang hiển thị (isActive:true sort trước); chỉ còn bản ẩn thì cũng khớp
          // để BỎ QUA, tránh tạo bản trùng của giấy đã ẩn (DEV-133).
          let currentProposal = await Document.findOne({
            category: DocumentCategory.PROPOSAL,
            subType: proposalSubType,
            department: department._id,
            title,
            createdAt: sameDayFilter,
            "meta.items.deviceName": deviceName,
          })
            .sort({ isActive: -1, createdAt: 1 })
            .session(session);
          const skipReason = currentProposal ? proposalImportSkipReason(currentProposal) : null;
          if (skipReason) return { skipReason };
          const currentAction: "create" | "update" = currentProposal
            ? "update"
            : "create";
          let reportCreated = false;

          if (!currentProposal) {
            const documentCode = await generateDocumentCode(
              DocumentCategory.PROPOSAL,
              department._id as Types.ObjectId,
              createdAt,
            );

            const [created] = await Document.create(
              [
                {
                  documentCode,
                  category: DocumentCategory.PROPOSAL,
                  subType: proposalSubType,
                  department: department._id,
                  title,
                  createdAt,
                  createdBy: userId,
                  meta: {
                    items: [
                      { deviceName, quantity, unitPrice, totalPrice, note },
                    ],
                    totalAmount: totalPrice,
                  },
                },
              ],
              { session },
            );
            currentProposal = created;
          } else {
            // `currentProposal` là bản nháp đã tồn tại (đọc trong transaction) — set lại field rồi save là
            // thao tác idempotent, chạy lại nhiều lần (nếu retry) vẫn cho cùng 1 kết quả cuối, an toàn.
            // DEV-144 (B7): chỉ thay đúng dòng trùng tên thiết bị (giấy nhiều thiết bị lập trên web không bị rút
            // còn 1 dòng) + tính lại tổng. `meta` là Mixed → PHẢI `markModified`, trước đây thiếu nên "cập nhật"
            // báo thành công nhưng không lưu gì.
            // DEV-150 (L3-04): lưu bản cũ vào lịch sử phiên bản như khi sửa trên web (trước đây nhánh cập nhật ghi đè không để lại dấu vết).
            const previousSnapshot = {
              title: currentProposal.title,
              meta: JSON.parse(JSON.stringify(currentProposal.meta ?? {})),
              editedBy: currentProposal.updatedBy ?? currentProposal.createdBy,
              editedAt: currentProposal.updatedAt ?? currentProposal.createdAt ?? new Date(),
            };
            const versionCount = await DocumentVersion.countDocuments({ document: currentProposal._id }).session(session);
            await DocumentVersion.create(
              [{ document: currentProposal._id, versionNumber: versionCount + 1, ...previousSnapshot }],
              { session },
            );
            currentProposal.updatedBy = userId;

            const newItem = { deviceName, quantity, unitPrice, totalPrice, note };
            const items: any[] = Array.isArray(currentProposal.meta?.items) ? [...currentProposal.meta.items] : [];
            const at = items.findIndex((it) => it?.deviceName === deviceName);
            if (at >= 0) items[at] = newItem;
            else items.push(newItem);
            currentProposal.meta.items = items;
            currentProposal.meta.totalAmount = items.reduce(
              (sum, it) => sum + (typeof it?.totalPrice === "number" ? it.totalPrice : 0),
              0,
            );
            currentProposal.markModified("meta");
            await currentProposal.save({ session });
          }

          if (parsedInspection && parsedInspection.items.length) {
            const reportSubType =
              subType === "PROPOSE_INK" ? DocumentSubType.CONFIRM_STATUS : DocumentSubType.CHECK_DAMAGE;

            // DEV-144 (B7): chỉ tính biên bản còn hiển thị — biên bản đã xoá mềm không chặn tạo biên bản mới.
            const existingReport = await Document.findOne({
              category: DocumentCategory.REPORT,
              subType: reportSubType,
              referenceTo: currentProposal._id,
              isActive: { $ne: false },
            }).session(session);

            if (!existingReport) {
              const reportCode = await generateDocumentCode(
                DocumentCategory.REPORT,
                department._id as Types.ObjectId,
                createdAt,
              );

              await Document.create(
                [
                  {
                    documentCode: reportCode,
                    category: DocumentCategory.REPORT,
                    subType: reportSubType,
                    department: department._id,
                    referenceTo: [currentProposal._id],
                    createdAt,
                    createdBy: userId,
                    title:
                      reportSubType === DocumentSubType.CONFIRM_STATUS
                        ? "Biên bản xác nhận tình trạng thiết bị"
                        : "Biên bản kiểm tra tình trạng hư hỏng",
                    meta: {
                      inspectionResult: parsedInspection.inspectionResult,
                      items: parsedInspection.items,
                      totalAmount: parsedInspection.totalAmount,
                    },
                  },
                ],
                { session },
              );

              reportCreated = true;
            }
          }

          return {
            proposal: currentProposal,
            reportCreated,
            action: currentAction,
          };
        });

        // Chỉ gán biến ngoài SAU KHI transaction đã resolve thành công — không
        // còn khả năng bị "nhiễm" state từ 1 attempt đã rollback.
        if ("skipReason" in txResult) {
          result.errors.push({ row: i, message: `Bỏ qua dòng: ${txResult.skipReason}` });
          continue;
        }
        proposal = txResult.proposal;
        willCreateReport = txResult.reportCreated;
        action = txResult.action;
      } else {
        // dryRun: không ghi DB, chỉ ĐỌC (không transaction — không có gì để
        // ghi nên không có race điều kiện thật, chỉ ảnh hưởng độ chính xác
        // của preview) để xác định action/willCreateReport hiển thị preview.
        proposal = await Document.findOne({
          category: DocumentCategory.PROPOSAL,
          subType: proposalSubType,
          department: department._id,
          title,
          createdAt: sameDayFilter,
          "meta.items.deviceName": deviceName,
        }).sort({ isActive: -1, createdAt: 1 });
        const dryRunSkipReason = proposal ? proposalImportSkipReason(proposal) : null;
        if (dryRunSkipReason) {
          result.errors.push({ row: i, message: `Bỏ qua dòng: ${dryRunSkipReason}` });
          continue;
        }
        action = proposal ? "update" : "create";

        if (parsedInspection && parsedInspection.items.length) {
          if (proposal?._id) {
            const reportSubType =
              subType === "PROPOSE_INK" ? DocumentSubType.CONFIRM_STATUS : DocumentSubType.CHECK_DAMAGE;
            const existingReport = await Document.findOne({
              category: DocumentCategory.REPORT,
              subType: reportSubType,
              referenceTo: proposal._id,
              isActive: { $ne: false },
            });
            willCreateReport = !existingReport;
          } else {
            willCreateReport = true;
          }
        }
      }

      if (action === "create") {
        result.created++;
      } else {
        result.updated++;
      }
      if (willCreateReport) {
        result.reportsCreated++;
      }

      if (dryRun) {
        result.preview.push({
          row: i,
          action,
          department: departmentName,
          title,
          deviceName,
          willCreateReport,
        });
      }
    } catch (error: any) {
      result.errors.push({
        row: i,
        message: error.message || "Lỗi không xác định",
      });
    }
  }

  try {
    await ImportHistory.create({
      importedBy: userId,
      fileName,
      mode: dryRun ? "dryRun" : "commit",
      status: resolveImportStatus(result),
      totalRows: result.totalRows,
      created: result.created,
      updated: result.updated,
      reportsCreated: result.reportsCreated,
      errorCount: result.errors.length,
      errors: result.errors.slice(0, MAX_STORED_ERRORS),
    });
  } catch (auditErr) {
    logger.error("[importDocumentsExcel] Ghi audit trail thất bại:", auditErr);
  }

  return result;
};

/* =========================================================================
   LỊCH SỬ IMPORT (audit trail) — GET /excel/import-history
========================================================================= */
const IMPORT_HISTORY_SORT_FIELDS = [
  "createdAt",
  "status",
  "totalRows",
] as const;

export const listImportHistory = async (
  query: RawPaginationQuery,
  scope: { importedBy?: any },
) => {
  const { page, limit, sortBy, sortOrder } = parsePaginationQuery(query, {
    defaultLimit: 20,
    defaultSortBy: "createdAt",
    allowedSortBy: IMPORT_HISTORY_SORT_FIELDS,
  });

  const filter: Record<string, any> = {};
  if (scope.importedBy) filter.importedBy = scope.importedBy;

  const skip = (page - 1) * limit;
  const sortStage = { [sortBy]: sortOrder === "asc" ? 1 : -1 } as Record<
    string,
    1 | -1
  >;

  const [items, total] = await Promise.all([
    ImportHistory.find(filter)
      .sort(sortStage)
      .skip(skip)
      .limit(limit)
      .populate("importedBy", "fullName username")
      .lean(),
    ImportHistory.countDocuments(filter),
  ]);

  return { items, pagination: buildPaginationMeta(page, limit, total) };
};


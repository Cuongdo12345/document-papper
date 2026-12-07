import ExcelJS from "exceljs";
import { Types } from "mongoose";
import {
  Document,
  DocumentCategory,
  DocumentSubType,
} from "../../models/documents/document.model";
import Department from "../../models/departments/department.model";
import { Buffer } from "buffer";
import { generateDepartmentCode } from "../../shared/helpers/generate-code";
import { parseExcelDateStrict } from "../../shared/utils/formatDate";
import { generateDocumentCode } from "../../shared/utils/generateDocumentCode";
import { parseInspectionJSONLike, itemAmount } from "../../shared/helpers/parse-doc";
import { buildMapFromReports } from "../../shared/helpers/buildMapReports";
import ApiError from "../../shared/errors/ApiError";
import { ImportHistory } from "../../models/importAudit/importhistory.model";
import {
  parsePaginationQuery,
  buildPaginationMeta,
} from "../../shared/utils/Queryparsing.util";
import {
  MAX_IMPORT_ROWS,
  MAX_SYNC_ROWS,
  MAX_STORED_ERRORS,
  DEPARTMENT_SYNC_HEADERS,
  VALID_PROPOSAL_SUBTYPES,
  ALLOWED_WORKFLOW_STATUSES,
  PROPOSAL_SUBTYPE_LABELS,
  resolveProposalSubType,
} from "../../shared/constants/excel.constants";
import { validateImportHeaderRow, IMPORT_COLUMNS } from "../../shared/helpers/importHeaderValidator.helper";
import {
  normalizeDepartmentKey,
  findDepartmentsCaseInsensitive,
  isDepartmentDeleted,
  deletedDepartmentMessage,
} from "../../shared/helpers/departmentLookup.helper";
import { resolveImportStatus } from "../../shared/helpers/importStatus.helper";
import { withTransaction } from "../../shared/utils/withTransaction";

// Alias giữ nguyên tên type cũ tại chỗ dùng bên dưới.
type RawPaginationQuery = Record<string, any>;

/* =========================================================================
   ĐỊNH DẠNG FILE EXCEL (xuất + mẫu import) — màu/viền dùng chung để 2 file trông cùng 1 bộ.
========================================================================= */
const MONEY_FORMAT = "#,##0";
const DATE_FORMAT = "dd/mm/yyyy";
// Font khai báo rõ: ô chỉ đặt `bold` mà không có tên font bị LibreOffice/Excel bản khác hiện font có chân.
const BASE_FONT = { name: "Calibri", size: 11 };
const LANDSCAPE_FIT_WIDTH = { orientation: "landscape" as const, paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
const THIN_GREY = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const CELL_BORDER = { top: THIN_GREY, left: THIN_GREY, bottom: THIN_GREY, right: THIN_GREY };
const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const HEADER_FILL = solid("FF1F4E78"); // xanh đậm: cột bắt buộc / tiêu đề bảng
const OPTIONAL_HEADER_FILL = solid("FF7F7F7F"); // xám: cột không bắt buộc hoặc hệ thống bỏ qua
const SUMMARY_FILL = solid("FFDDEBF7");
const TOTAL_FILL = solid("FFFFE699");

/**
 * Cột file xuất. Cột 1 / 11 / 12 có test e2e đọc theo VỊ TRÍ (`export-documents-reports-scope`) —
 * đổi thứ tự hoặc chèn cột phải sửa test đó.
 */
const EXPORT_COLUMNS = [
  { header: "Mã giấy", key: "documentCode", width: 22, align: "left" },
  { header: "Loại giấy", key: "subType", width: 20, align: "left" },
  { header: "Khoa/Phòng", key: "department", width: 26, align: "left" },
  { header: "Tiêu đề", key: "title", width: 36, align: "left" },
  { header: "Ngày đề xuất", key: "createdAt", width: 14, align: "center", numFmt: DATE_FORMAT },
  { header: "Thiết bị", key: "deviceName", width: 28, align: "left" },
  { header: "SL", key: "quantity", width: 7, align: "center", numFmt: MONEY_FORMAT },
  { header: "Đơn giá (VND)", key: "unitPrice", width: 15, align: "right", numFmt: MONEY_FORMAT },
  { header: "Thành tiền (VND)", key: "totalPrice", width: 17, align: "right", numFmt: MONEY_FORMAT },
  { header: "Ghi chú", key: "note", width: 30, align: "left" },
  { header: "Kiểm tra (biên bản)", key: "inspectionResult", width: 44, align: "left" },
  { header: "Tiền kiểm tra (VND)", key: "reportTotal", width: 17, align: "right", numFmt: MONEY_FORMAT },
] as const;

/** Cột "Thành tiền" và "Tiền kiểm tra" (chữ cái cột) — dùng trong công thức dòng tổng. */
const COL_SUBTYPE = "B";
const COL_AMOUNT = "I";
const COL_REPORT = "L";

/**
 * ExcelJS ghi `Date` thành số ngày theo UTC, nên giấy lập 03:00 sáng giờ VN (= 20:00 UTC hôm trước)
 * sẽ hiện LÙI 1 ngày trong Excel. Lấy năm/tháng/ngày theo giờ của server (đã ép giờ VN, BR-09) rồi
 * dựng lại ngày UTC 00:00 → Excel hiện đúng ngày VN.
 */
const toExcelDate = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

const styleDataRow = (row: ExcelJS.Row) => {
  EXPORT_COLUMNS.forEach((col, i) => {
    const cell = row.getCell(i + 1);
    cell.border = CELL_BORDER;
    cell.alignment = { vertical: "top", horizontal: col.align, wrapText: col.align === "left" };
    if ("numFmt" in col) cell.numFmt = col.numFmt;
  });
};

/**
 * Khối tổng cuối file. Mỗi nhóm tiền là MỘT dòng riêng, tính bằng công thức Excel trên chính các dòng
 * phía trên (sửa số liệu trong file thì tổng tự tính lại) kèm giá trị đã tính sẵn (`result`) để trình
 * xem file không tự tính vẫn hiện đúng.
 *
 * Gồm 4 nhóm KHÔNG chồng nhau nên cộng được:
 *   - sạc mực / dự trù / sửa chữa: tiền ghi trên CHÍNH giấy đề xuất (cột "Thành tiền", theo loại giấy);
 *   - sửa chữa, thay thế: tiền ghi trên biên bản (cột "Tiền kiểm tra", mỗi biên bản 1 lần).
 * Trước đây nhóm "sửa chữa ghi trên giấy đề xuất sửa chữa" bị bỏ sót nên TỔNG thiếu tiền (DB dev: 11,9 triệu).
 */
const writeExportSummary = (
  worksheet: ExcelJS.Worksheet,
  lastDataRow: number,
  totals: { ink: number; procurement: number; repair: number; report: number },
) => {
  const range = (col: string) => `${col}2:${col}${lastDataRow}`;
  const byType = (code: string) =>
    `SUMIFS(${range(COL_AMOUNT)},${range(COL_SUBTYPE)},"${PROPOSAL_SUBTYPE_LABELS[code]}")`;

  const lines: { label: string; formula: string; value: number }[] = [
    { label: "Tổng sạc mực (giấy đề xuất mực in)", formula: byType("PROPOSE_INK"), value: totals.ink },
    { label: "Tổng dự trù (giấy đề xuất mua sắm)", formula: byType("PROPOSE_PROCUREMENT"), value: totals.procurement },
    { label: "Tổng sửa chữa (tiền ghi trên giấy đề xuất sửa chữa)", formula: byType("PROPOSE_REPAIR"), value: totals.repair },
    { label: "Tổng sửa chữa, thay thế (tiền ghi trên biên bản)", formula: `SUM(${range(COL_REPORT)})`, value: totals.report },
  ];

  const writeLine = (label: string, formula: string, value: number, fill: typeof SUMMARY_FILL, size?: number) => {
    const row = worksheet.addRow([]);
    row.getCell(1).value = label;
    row.getCell(9).value = { formula, result: value };
    for (let c = 1; c <= 9; c++) {
      const cell = row.getCell(c);
      cell.fill = fill;
      cell.border = CELL_BORDER;
      cell.font = { ...BASE_FONT, bold: true, ...(size ? { size } : {}) };
    }
    row.getCell(1).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(9).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(9).numFmt = MONEY_FORMAT;
    worksheet.mergeCells(`A${row.number}:H${row.number}`);
    row.commit();
    return row.number;
  };

  const firstLine = lines.map((l) => writeLine(l.label, l.formula, l.value, SUMMARY_FILL))[0];
  const lastLine = firstLine + lines.length - 1;
  const grand = lines.reduce((sum, l) => sum + l.value, 0);
  writeLine("TỔNG CỘNG", `SUM(${COL_AMOUNT}${firstLine}:${COL_AMOUNT}${lastLine})`, grand, TOTAL_FILL, 12);
};

/** Hướng dẫn từng cột file mẫu import — khoá = số cột (khớp `IMPORT_COLUMNS`). */
const IMPORT_COLUMN_GUIDE: Record<number, { width: number; required: boolean; numFmt?: string; help: string; example: string }> = {
  1: { width: 16, required: false, help: "Để trống. Mã giấy do hệ thống tự sinh; giá trị điền ở cột này bị bỏ qua.", example: "(để trống)" },
  2: { width: 22, required: true, help: "Chọn 1 trong 3 loại: Đề xuất sửa chữa / Đề xuất mực in / Đề xuất mua sắm (cũng nhận mã PROPOSE_REPAIR, PROPOSE_INK, PROPOSE_PROCUREMENT).", example: "Đề xuất sửa chữa" },
  3: { width: 26, required: true, help: "Tên khoa/phòng đúng như sheet \"Danh mục khoa\" (không phân biệt hoa/thường). Khoa đã xoá không nhận giấy mới.", example: "Khoa Nội" },
  4: { width: 36, required: true, help: "Tiêu đề của giấy đề xuất.", example: "Đề xuất sửa chữa máy in" },
  5: { width: 28, required: true, help: "Tên thiết bị / vật tư — mỗi dòng 1 thiết bị.", example: "Máy in Canon LBP2900" },
  6: { width: 15, required: true, numFmt: DATE_FORMAT, help: "Ngày đề xuất, dạng dd/mm/yyyy. Không được để trống.", example: "15/09/2026" },
  7: { width: 11, required: true, numFmt: MONEY_FORMAT, help: "Số lượng (số nguyên).", example: "1" },
  8: { width: 16, required: true, numFmt: MONEY_FORMAT, help: "Đơn giá 1 thiết bị (VND), nhập số thuần. Thành tiền = số lượng × giá tiền, hệ thống tự tính.", example: "500000" },
  9: { width: 30, required: false, help: "Ghi chú tự do.", example: "Hỏng trục cuốn giấy" },
  10: { width: 44, required: false, help: "Muốn tạo luôn biên bản kiểm tra thì điền theo mẫu \"Mô tả | SL:số lượng | đơn giá\"; nhiều hạng mục ngăn cách bằng dấu chấm phẩy (;).", example: "Drum | SL:2 | 120000; Gạt | SL:1 | 50000" },
};

/** Số trong ô Excel: ô có công thức trả về `{formula, result}` — lấy `result` (trước đây ra NaN → bị đọc thành 0 âm thầm). */
const cellNumber = (value: ExcelJS.CellValue): number => {
  const raw = value && typeof value === "object" && "result" in value ? (value as { result?: unknown }).result : value;
  return Number(raw) || 0;
};

/* =========================================================================
   EXPORT DOCUMENTS TO EXCEL

   🟡 Bổ sung filter department/status/subType (docblock gốc của
   `exportDocumentsExcel` đã "hứa" các filter này từ đầu nhưng code thật
   trước đây chỉ có month/year). Tất cả filter đều optional trừ `department`
   khi user KHÔNG phải ADMIN — trường hợp đó `department` được controller
   TỰ GÁN theo `req.user.department`, không phải giá trị FE truyền lên (xem
   `excel.controller.ts`), nên nó luôn có giá trị hợp lệ khi chạy tới đây.
========================================================================= */
export const exportDocumentsExcelPRO = async (query: any, res: any) => {
  try {
    const { month, year, department, status, subType } = query;

    const filter: any = {
      isActive: true,
      category: DocumentCategory.PROPOSAL,
      subType: { $in: VALID_PROPOSAL_SUBTYPES },
      $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }],
    };

    if (month || year) {
      if (!month || !year) {
        throw ApiError.badRequest(
          "Cần truyền đủ cả month và year để lọc theo tháng",
        );
      }

      const monthNum = Number(month);
      const yearNum = Number(year);

      if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
        throw ApiError.badRequest(
          "month không hợp lệ, phải là số nguyên từ 1 đến 12",
        );
      }

      if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
        throw ApiError.badRequest("year không hợp lệ");
      }

      const start = new Date(yearNum, monthNum - 1, 1);
      // Hết tháng = 00:00 ngày 1 tháng sau (loại trừ) — cách cũ `23:59:59` bỏ sót giấy lập trong giây cuối.
      const end = new Date(yearNum, monthNum, 1);
      filter.createdAt = { $gte: start, $lt: end };
    }

    if (department) {
      if (!Types.ObjectId.isValid(department)) {
        throw ApiError.badRequest("Department không hợp lệ");
      }
      filter.department = new Types.ObjectId(department);
    }

    if (status) {
      if (!ALLOWED_WORKFLOW_STATUSES.includes(status)) {
        throw ApiError.badRequest(
          `status không hợp lệ, chỉ chấp nhận: ${ALLOWED_WORKFLOW_STATUSES.join(", ")}`,
        );
      }
      filter.workflowStatus = status;
    }

    if (subType) {
      const requestedSubTypes = String(subType)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const invalidSubTypes = requestedSubTypes.filter(
        (s) => !VALID_PROPOSAL_SUBTYPES.includes(s),
      );

      if (invalidSubTypes.length) {
        throw ApiError.badRequest(
          `subType không hợp lệ: ${invalidSubTypes.join(", ")}`,
        );
      }

      if (requestedSubTypes.length) {
        filter.subType = { $in: requestedSubTypes };
      }
    }

    const fileName = `Danh-sach-de-xuat_${Date.now()}.xlsx`;

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename=${fileName}`);

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: true,
      useSharedStrings: true,
    });

    const worksheet = workbook.addWorksheet("Export", {
      views: [{ state: "frozen", ySplit: 1 }],
      pageSetup: LANDSCAPE_FIT_WIDTH,
    });

    // Cột 1 (Mã giấy), 11 (Kiểm tra), 12 (Tiền kiểm tra) có test e2e đọc theo vị trí — đổi thứ tự cột phải sửa test.
    worksheet.columns = EXPORT_COLUMNS.map(({ header, key, width }) => ({ header, key, width }));

    const headerRow = worksheet.getRow(1);
    headerRow.height = 32;
    headerRow.eachCell((cell) => {
      cell.font = { ...BASE_FONT, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = HEADER_FILL;
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = CELL_BORDER;
    });
    headerRow.commit();

    // BR-17 (DEV-105): chỉ nạp biên bản của ĐÚNG các đề xuất sẽ được xuất
    // (cùng `filter` với cursor bên dưới) thay vì mọi biên bản của hệ thống.
    const proposalIds = (await Document.find(filter).select("_id").lean()).map((d) => d._id);

    const [confirmMap, checkDamageMap] = await Promise.all([
      buildMapFromReports(DocumentSubType.CONFIRM_STATUS, proposalIds),
      buildMapFromReports(DocumentSubType.CHECK_DAMAGE, proposalIds),
    ]);

    const cursor = Document.find(filter)
      .sort({ createdAt: 1 })
      .populate("department", "name")
      .lean()
      .cursor();

    // Tiền theo từng nhóm — cộng đúng 1 lần cho mỗi hạng mục / mỗi biên bản (xem `buildExportTotals`).
    const totals = { ink: 0, procurement: 0, repair: 0, report: 0 };
    let lastDataRow = 1;

    const writeDataRow = (values: Record<string, unknown>) => {
      const row = worksheet.addRow(values);
      styleDataRow(row);
      row.commit();
      lastDataRow = row.number;
    };

    for await (const doc of cursor as any) {
      const reportData =
        doc.subType === "PROPOSE_INK"
          ? confirmMap.get(doc._id.toString())
          : checkDamageMap.get(doc._id.toString());

      const reportTotal = reportData?.total || 0;
      totals.report += reportTotal;

      // "Kiểm tra" + "Tiền kiểm tra" là của CẢ GIẤY, không phải của từng hạng mục: chỉ ghi ở dòng đầu của
      // giấy. Trước đây lặp lại ở mọi dòng hạng mục nên giấy 3 hạng mục bị cộng 3 lần nếu user tự SUM cột
      // "Tiền kiểm tra" trong Excel hoặc lọc rồi cộng.
      const base = {
        documentCode: doc.documentCode,
        subType: PROPOSAL_SUBTYPE_LABELS[doc.subType] ?? doc.subType,
        department: doc.department?.name || "",
        title: doc.title,
        // Ngày thật (không phải chuỗi) để sắp xếp/lọc theo ngày trong Excel; lấy theo giờ VN rồi ghi dạng UTC
        // vì ExcelJS đổi Date → số ngày theo UTC (giấy lập 03:00 sáng giờ VN sẽ hiện lùi 1 ngày nếu không làm vậy).
        createdAt: doc.createdAt ? toExcelDate(new Date(doc.createdAt)) : null,
      };
      const reportCells = { inspectionResult: reportData?.text || "", reportTotal };

      const items: any[] = doc.meta?.items ?? [];
      if (!items.length) {
        writeDataRow({ ...base, ...reportCells });
        continue;
      }

      items.forEach((item, index) => {
        const quantity = Number(item.quantity) || 0;
        const unitPrice = Number(item.unitPrice) || 0;
        const totalPrice = itemAmount(item);

        if (doc.subType === "PROPOSE_INK") totals.ink += totalPrice;
        else if (doc.subType === "PROPOSE_PROCUREMENT") totals.procurement += totalPrice;
        else if (doc.subType === "PROPOSE_REPAIR") totals.repair += totalPrice;

        writeDataRow({
          ...base,
          ...(index === 0 ? reportCells : { inspectionResult: "", reportTotal: null }),
          deviceName: item.deviceName,
          quantity,
          unitPrice,
          totalPrice,
          note: item.note,
        });
      });
    }

    // Phạm vi lọc của Excel phải ôm đúng vùng dữ liệu (không ôm các dòng tổng bên dưới).
    worksheet.autoFilter = { from: "A1", to: { row: Math.max(lastDataRow, 2), column: EXPORT_COLUMNS.length } };

    // Dòng trống ngăn cách dữ liệu với phần tổng.
    worksheet.addRow([]).commit();
    writeExportSummary(worksheet, Math.max(lastDataRow, 2), totals);

    await workbook.commit();
    res.end();
  } catch (err) {
    console.error("[exportDocumentsExcelPRO] Lỗi khi xuất Excel:", err);

    if (!res.headersSent) {
      throw err;
    }
    res.end();
  }
};

/* =========================================================================
   TEMPLATE ĐỂ TẢI VỀ (mục 🟠#3)
   GET /excel/template — trả file mẫu có ĐÚNG header mà importDocumentsExcel
   mong đợi, kèm 1 dòng ví dụ minh hoạ định dạng dữ liệu. Cột này PHẢI khớp
   1-1 với `IMPORT_COLUMNS` trong `helpers/importHeaderValidator.helper.ts`
   — đổi 1 trong 2 chỗ mà quên đổi chỗ kia sẽ làm template tự thân không
   còn hợp lệ với chính validator của nó.
========================================================================= */
/**
 * ⚠️ SỬA (phát hiện khi review lại): hàm này stream file Excel trực tiếp vào
 * `res` — giống hệt cơ chế của `exportDocumentsExcelPRO` — nhưng KHÔNG có
 * try/catch nào bảo vệ, trong khi `exportDocumentsExcelPRO` có. Nếu
 * `workbook.xlsx.write(res)` lỗi giữa chừng (client đóng kết nối sớm, lỗi
 * nội bộ ExcelJS...), lỗi văng thẳng ra `catchAsync` ở controller → gọi
 * `next(error)` → error middleware cố `res.json()` một lỗi 500, nhưng lúc
 * này header (`Content-Disposition: attachment`) và có thể vài byte đầu của
 * file ĐÃ được gửi đi rồi → dính lỗi `ERR_HTTP_HEADERS_SENT`, khiến response
 * bị cắt cụt giữa chừng. Hệ quả với người dùng: bấm tải file mẫu, trình
 * duyệt vẫn lưu ra máy 1 file `.xlsx`, nhưng file đó bị cắt dở dang → mở lên
 * báo lỗi "file bị hỏng/không đọc được" thay vì báo lỗi rõ ràng cho user.
 * Nay bọc try/catch cùng logic với `exportDocumentsExcelPRO`: nếu header
 * CHƯA gửi, ném lỗi cho error middleware xử lý bình thường (trả JSON lỗi
 * đúng chuẩn); nếu ĐÃ gửi, chỉ còn cách đóng kết nối (`res.end()`) — không
 * thể đổi sang response lỗi JSON được nữa.
 */
export const getImportExcelTemplate = async (res: any) => {
  try {
    // Danh sách khoa đang hoạt động → ô "Khoa" chọn từ danh sách thay vì gõ tay (gõ sai tên khoa là lỗi
    // import hay gặp nhất: "Không tìm thấy khoa"). Lấy TRƯỚC khi gửi header để lỗi DB còn trả được JSON.
    const departments = (await Department.find({ isActive: { $ne: false } }, { name: 1 })
      .sort({ name: 1 })
      .lean()) as { name: string }[];

    const fileName = "mau-import-de-xuat.xlsx";

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename=${fileName}`);

    const workbook = new ExcelJS.Workbook();
    // Sheet ĐẦU TIÊN mới là sheet được đọc khi import (`workbook.worksheets[0]`) — luôn là "Import".
    const worksheet = workbook.addWorksheet("Import", {
      views: [{ state: "frozen", ySplit: 1 }],
      properties: { tabColor: { argb: "FF1F4E78" } },
      pageSetup: LANDSCAPE_FIT_WIDTH,
    });
    const guide = workbook.addWorksheet("Hướng dẫn", { properties: { tabColor: { argb: "FF70AD47" } }, pageSetup: LANDSCAPE_FIT_WIDTH });
    const sample = workbook.addWorksheet("Ví dụ", {
      views: [{ state: "frozen", ySplit: 1 }],
      properties: { tabColor: { argb: "FFED7D31" } },
      pageSetup: LANDSCAPE_FIT_WIDTH,
    });
    const departmentSheet = workbook.addWorksheet("Danh mục khoa", { properties: { tabColor: { argb: "FFA5A5A5" } } });

    // Tên cột lấy thẳng từ `IMPORT_COLUMNS` (cùng danh sách validator dùng) → mẫu không thể lệch validator.
    // Sheet "Ví dụ" dùng đúng cột/tiêu đề của sheet "Import" để chép dòng sang là khớp.
    for (const ws of [worksheet, sample]) {
      ws.columns = IMPORT_COLUMNS.map(({ index, header }) => ({
        header,
        key: `c${index}`,
        width: IMPORT_COLUMN_GUIDE[index].width,
        style: IMPORT_COLUMN_GUIDE[index].numFmt ? { numFmt: IMPORT_COLUMN_GUIDE[index].numFmt } : {},
      }));
      const headerRow = ws.getRow(1);
      headerRow.height = 34;
      IMPORT_COLUMNS.forEach(({ index }) => {
        const info = IMPORT_COLUMN_GUIDE[index];
        const cell = headerRow.getCell(index);
        cell.font = { ...BASE_FONT, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = info.required ? HEADER_FILL : OPTIONAL_HEADER_FILL;
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = CELL_BORDER;
        if (ws === worksheet) cell.note = `${info.required ? "BẮT BUỘC" : "Không bắt buộc"}
${info.help}`;
      });
    }

    // Ô chọn / kiểm tra dữ liệu — phủ đến dòng tối đa cho phép import. `warning`: cảnh báo nhưng vẫn cho
    // gõ, để file cũ ghi mã `PROPOSE_*` hay tên khoa viết khác hoa/thường vẫn dùng được.
    const lastRow = MAX_IMPORT_ROWS + 1;
    // `dataValidations.add(range, rule)` có thật ở runtime nhưng thiếu trong kiểu của exceljs; dùng nó (thay vì
    // gán `cell.dataValidation` từng ô) để KHÔNG tạo ~5000 dòng rỗng làm sai `rowCount` khi import đọc lại file.
    const validations: { add: (range: string, rule: Record<string, unknown>) => void } = (worksheet as any).dataValidations;
    validations.add(`B2:B${lastRow}`, {
      type: "list",
      allowBlank: true,
      formulae: [`"${VALID_PROPOSAL_SUBTYPES.map((c) => PROPOSAL_SUBTYPE_LABELS[c]).join(",")}"`],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Loại giấy",
      error: "Nên chọn 1 trong 3 loại trong danh sách: Đề xuất sửa chữa / mực in / mua sắm.",
    });
    if (departments.length) {
      validations.add(`C2:C${lastRow}`, {
        type: "list",
        allowBlank: true,
        formulae: [`'Danh mục khoa'!$A$2:$A$${departments.length + 1}`],
        showErrorMessage: true,
        errorStyle: "warning",
        errorTitle: "Khoa/Phòng",
        error: "Tên này không có trong sheet \"Danh mục khoa\" — import sẽ báo \"Không tìm thấy khoa\".",
      });
    }
    validations.add(`F2:F${lastRow}`, {
      type: "date",
      operator: "between",
      allowBlank: true,
      formulae: [new Date(Date.UTC(2000, 0, 1)), new Date(Date.UTC(2100, 11, 31))],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Ngày đề xuất",
      error: "Nhập ngày dạng dd/mm/yyyy, ví dụ 15/09/2026.",
    });
    validations.add(`G2:G${lastRow}`, {
      type: "whole",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Số lượng",
      error: "Số lượng là số nguyên không âm.",
    });
    validations.add(`H2:H${lastRow}`, {
      type: "decimal",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Giá tiền",
      error: "Giá tiền là số không âm, nhập số thuần (không gõ chữ VND).",
    });

    // ---- Sheet "Danh mục khoa" ----
    departmentSheet.getColumn(1).width = 44;
    const deptHeader = departmentSheet.getRow(1);
    deptHeader.getCell(1).value = "Tên khoa/phòng (copy đúng tên này vào cột Khoa)";
    deptHeader.getCell(1).font = { ...BASE_FONT, bold: true, color: { argb: "FFFFFFFF" } };
    deptHeader.getCell(1).fill = HEADER_FILL;
    deptHeader.getCell(1).alignment = { vertical: "middle", wrapText: true };
    deptHeader.height = 32;
    departments.forEach((d, i) => {
      const cell = departmentSheet.getRow(i + 2).getCell(1);
      cell.value = d.name;
      cell.border = CELL_BORDER;
    });
    departmentSheet.views = [{ state: "frozen", ySplit: 1 }];

    // ---- Sheet "Hướng dẫn" ----
    [30, 16, 62, 40].forEach((w, i) => (guide.getColumn(i + 1).width = w));
    const writeText = (text: string, opts: { bold?: boolean; size?: number; height?: number; color?: string } = {}) => {
      const row = guide.addRow([text]);
      guide.mergeCells(`A${row.number}:D${row.number}`);
      const cell = row.getCell(1);
      cell.font = { ...BASE_FONT, bold: opts.bold, size: opts.size ?? BASE_FONT.size, color: opts.color ? { argb: opts.color } : undefined };
      cell.alignment = { vertical: "middle", wrapText: true };
      if (opts.height) row.height = opts.height;
      return row;
    };
    const writeTableHeader = (cells: string[]) => {
      const row = guide.addRow(cells);
      row.height = 26;
      row.eachCell((cell) => {
        cell.font = { ...BASE_FONT, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = HEADER_FILL;
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = CELL_BORDER;
      });
    };
    const writeTableRow = (cells: string[], shaded = false) => {
      const row = guide.addRow(cells);
      // Chiều cao dòng đặt tay theo số dòng chữ ước lượng (ExcelJS không tự co giãn; ô xuống dòng sẽ bị đè lên nhau).
      const widths = [30, 16, 62, 40];
      const lines = Math.max(...cells.map((c, i) => Math.ceil(String(c).length / (widths[i] * 1.05))));
      row.height = Math.max(18, lines * 15 + 4);
      row.eachCell((cell) => {
        cell.border = CELL_BORDER;
        cell.alignment = { vertical: "top", wrapText: true };
        if (shaded) cell.fill = SUMMARY_FILL;
      });
      return row;
    };

    writeText("HƯỚNG DẪN NHẬP GIẤY ĐỀ XUẤT TỪ EXCEL", { bold: true, size: 15, height: 30, color: "FF1F4E78" });
    writeText("1. Điền dữ liệu ở sheet \"Import\", từ dòng 2 trở xuống. Mỗi dòng = 1 thiết bị = 1 giấy đề xuất.", { height: 22 });
    writeText("2. Ô có mũi tên thả xuống (Loại giấy, Khoa) thì chọn từ danh sách. Không đổi tên, thứ tự cột hay xoá dòng tiêu đề — hệ thống từ chối file lệch cột.", { height: 36 });
    writeText("3. Tiêu đề XANH ĐẬM = bắt buộc; tiêu đề XÁM = không bắt buộc. Rê chuột vào tiêu đề cột để xem giải thích.", { height: 22 });
    writeText("4. Nhập số thuần (1500000), không gõ chữ \"VND\" hay dấu chấm ngăn cách. Ngày nhập dạng dd/mm/yyyy.", { height: 22 });
    writeText(`5. Tối đa ${MAX_IMPORT_ROWS} dòng mỗi lần. Nên bấm "Xem trước" trước khi nhập thật. Dòng trùng (cùng loại giấy, khoa, tiêu đề, ngày, tên thiết bị) sẽ được CẬP NHẬT thay vì tạo thêm.`, { height: 36 });
    guide.addRow([]);

    writeText("CÁC CỘT", { bold: true, size: 12, height: 22 });
    writeTableHeader(["Cột", "Bắt buộc", "Cách điền", "Ví dụ"]);
    IMPORT_COLUMNS.forEach(({ index, header }) => {
      const info = IMPORT_COLUMN_GUIDE[index];
      writeTableRow([header, info.required ? "Có" : "Không", info.help, info.example], index % 2 === 0);
    });
    guide.addRow([]);

    writeText("CỘT \"KIỂM TRA\" (tuỳ chọn) — tạo luôn biên bản gắn với giấy", { bold: true, size: 12, height: 22 });
    writeText("Mỗi hạng mục viết theo mẫu:  Mô tả | SL:số lượng | đơn giá   — nhiều hạng mục ngăn cách bằng dấu chấm phẩy (;).", { height: 22 });
    writeText("Ví dụ:  Drum | SL:2 | 120000; Gạt | SL:1 | 50000     (đúng 3 phần mỗi hạng mục, đơn giá là số thuần).", { height: 22 });
    writeText("Giấy đề xuất mực in → tạo \"Biên bản xác nhận tình trạng\"; loại khác → tạo \"Biên bản kiểm tra hư hỏng\". Giấy đã có biên bản thì không tạo thêm.", { height: 36 });
    guide.addRow([]);

    // ---- Sheet "Ví dụ" (3 dòng minh hoạ, mỗi loại giấy 1 dòng) ----
    const examples: (string | number | Date)[][] = [
      ["", "Đề xuất sửa chữa", "Khoa Nội", "Đề xuất sửa chữa máy in", "Máy in Canon LBP2900", new Date(Date.UTC(2026, 8, 15)), 1, 500000, "Hỏng trục cuốn giấy", ""],
      ["", "Đề xuất mực in", "Khoa Nội", "Đề xuất sạc mực in", "Máy in HP 1020", new Date(Date.UTC(2026, 8, 15)), 1, 100000, "", "Drum | SL:1 | 220000"],
      ["", "Đề xuất mua sắm", "Khoa Nội", "Đề xuất dự trù tháng 9", "Chuột máy tính", new Date(Date.UTC(2026, 8, 20)), 5, 150000, "Cho phòng hành chính", ""],
    ];
    examples.forEach((values) => {
      const row = sample.addRow(values);
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.border = CELL_BORDER;
        cell.alignment = { vertical: "top", wrapText: true };
      });
    });
    writeText("Sheet \"Ví dụ\" có 3 dòng minh hoạ (mỗi loại giấy 1 dòng) — chép sang sheet \"Import\" rồi sửa lại. Sheet này KHÔNG được nhập vào hệ thống.", { height: 36 });

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error("[getImportExcelTemplate] Lỗi khi tạo file mẫu:", err);

    if (!res.headersSent) {
      throw err;
    }
    res.end();
  }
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
export interface ImportOptions {
  dryRun?: boolean;
  fileName?: string;
}

export const importDocumentsExcel = async (
  fileBuffer: Buffer,
  userId: any,
  options: ImportOptions = {},
) => {
  const { dryRun = false, fileName = "unknown.xlsx" } = options;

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
          let currentProposal = await Document.findOne({
            category: DocumentCategory.PROPOSAL,
            subType: proposalSubType,
            department: department._id,
            title,
            createdAt,
            "meta.items.deviceName": deviceName,
          }).session(session);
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
            // `currentProposal` ở đây là document đã tồn tại từ trước (đọc TRƯỚC
            // khi vào transaction) — set lại field rồi save là thao tác idempotent,
            // chạy lại nhiều lần (nếu retry) vẫn cho cùng 1 kết quả cuối, an toàn.
            currentProposal.meta.items = [
              { deviceName, quantity, unitPrice, totalPrice, note },
            ];
            currentProposal.meta.totalAmount = totalPrice;
            await currentProposal.save({ session });
          }

          if (parsedInspection && parsedInspection.items.length) {
            const reportSubType =
              subType === "PROPOSE_INK" ? DocumentSubType.CONFIRM_STATUS : DocumentSubType.CHECK_DAMAGE;

            const existingReport = await Document.findOne({
              category: DocumentCategory.REPORT,
              subType: reportSubType,
              referenceTo: currentProposal._id,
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
          createdAt,
          "meta.items.deviceName": deviceName,
        });
        action = proposal ? "update" : "create";

        if (parsedInspection && parsedInspection.items.length) {
          if (proposal?._id) {
            const reportSubType =
              subType === "PROPOSE_INK" ? DocumentSubType.CONFIRM_STATUS : DocumentSubType.CHECK_DAMAGE;
            const existingReport = await Document.findOne({
              category: DocumentCategory.REPORT,
              subType: reportSubType,
              referenceTo: proposal._id,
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
    console.error("[importDocumentsExcel] Ghi audit trail thất bại:", auditErr);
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

/* =========================================================================
   SYNC DEPARTMENT FROM EXCEL
   [DEV-089] Viết lại — bản cũ đọc MÙ cột 3 của file BẤT KỲ và tạo ngay:
   1 file danh sách tài sản/thiết bị (cột 3 = "Tên tài sản") từng sinh ra 11
   "khoa" mang tên thiết bị trên DB dev (FE-38 Mục 4). Nay:
   - Kiểm tra định dạng: dòng 1 PHẢI có cột tiêu đề "Khoa"/"Khoa/Phòng"
     (`DEPARTMENT_SYNC_HEADERS`, vị trí bất kỳ) — đọc đúng cột đó.
   - `dryRun` → chỉ trả bản xem trước, KHÔNG ghi DB.
   - Xác nhận kèm `names` → chỉ tạo đúng các khoa user đã tick.
   - Phân loại rõ: sẽ tạo mới / đã tồn tại / đang ẩn (xoá mềm DEV-086 — KHÔNG
     tự khôi phục, user khôi phục ở trang Khoa/Phòng) / không tạo được (mã tự
     sinh trùng — mã chỉ lấy 10 ký tự đầu nên 2 tên dài giống nhau ra cùng mã,
     bản cũ lỗi ngầm trong `insertMany`).
   Bản xác nhận tự phân loại LẠI từ file (không tin danh sách client gửi lên
   ngoài vai trò bộ lọc) → an toàn nếu dữ liệu đổi giữa lúc xem trước và tạo.
========================================================================= */
export interface DepartmentSyncItem {
  name: string;
  code: string;
}

export interface DepartmentSyncOptions {
  dryRun?: boolean;
  /** Chỉ tạo các tên này (so khớp không phân biệt hoa/thường); bỏ trống = tạo tất cả khoa hợp lệ. */
  names?: string[];
}

const normalizeSyncHeader = (value: unknown) =>
  (value?.toString() ?? "").normalize("NFC").trim().toLowerCase().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ");

export const syncDepartmentFromExcel = async (fileBuffer: Buffer, options: DepartmentSyncOptions = {}) => {
  const { dryRun = false, names } = options;

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(fileBuffer as any);

  // BUG FIX: xem giải thích ở `importDocumentsExcel` phía trên cùng file —
  // `getWorksheet(1)` tra theo ID gốc, không theo vị trí tab.
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw ApiError.badRequest("Không tìm thấy sheet Excel");

  const headerRow = worksheet.getRow(1);
  let columnIndex = 0;
  const foundHeaders: string[] = [];
  headerRow.eachCell((cell, colNumber) => {
    const text = cell.value?.toString().trim();
    if (text) foundHeaders.push(text);
    if (!columnIndex && DEPARTMENT_SYNC_HEADERS.includes(normalizeSyncHeader(cell.value))) columnIndex = colNumber;
  });
  if (!columnIndex) {
    throw ApiError.badRequest(
      'File không đúng định dạng: dòng 1 phải có cột tiêu đề "Khoa" hoặc "Khoa/Phòng" (VD file mẫu import tài liệu hoặc tài sản).',
      { foundHeaders: foundHeaders.slice(0, 30) },
    );
  }

  const totalDataRows = worksheet.rowCount - 1;
  if (totalDataRows > MAX_SYNC_ROWS) {
    throw ApiError.badRequest(
      `File vượt quá ${MAX_SYNC_ROWS} dòng dữ liệu (hiện có ${totalDataRows} dòng) — vui lòng chia nhỏ file.`,
    );
  }

  // Gộp tên trùng (không phân biệt hoa/thường) — giữ cách viết xuất hiện đầu tiên.
  const namesInFile = new Map<string, string>();
  for (let i = 2; i <= worksheet.rowCount; i++) {
    const name = worksheet.getRow(i).getCell(columnIndex).value?.toString().trim().replace(/\s+/g, " ");
    if (name && !namesInFile.has(name.toLowerCase())) namesInFile.set(name.toLowerCase(), name);
  }

  const existing = await Department.find({}, { name: 1, code: 1, isActive: 1 }).lean();
  const existingByName = new Map(existing.map((d: any) => [String(d.name).trim().toLowerCase(), d]));
  const existingByCode = new Map(existing.map((d: any) => [String(d.code).toUpperCase(), d]));

  const toCreate: DepartmentSyncItem[] = [];
  const existed: DepartmentSyncItem[] = [];
  const inactive: DepartmentSyncItem[] = [];
  const invalid: { name: string; reason: string }[] = [];
  const codesInFile = new Map<string, string>();

  for (const [lower, name] of namesInFile) {
    const match: any = existingByName.get(lower);
    if (match) {
      // `isActive !== false`: khoa cũ có thể thiếu field (xem migration DEV-086) — coi là đang hoạt động.
      (match.isActive === false ? inactive : existed).push({ name: match.name, code: match.code });
      continue;
    }

    let code: string;
    try {
      code = generateDepartmentCode(name);
    } catch (err: any) {
      invalid.push({ name, reason: err?.message ?? "Không sinh được mã khoa/phòng" });
      continue;
    }

    const codeOwner: any = existingByCode.get(code);
    if (codeOwner) {
      invalid.push({ name, reason: `Mã tự sinh "${code}" trùng với khoa/phòng "${codeOwner.name}" — hãy tạo thủ công với mã khác.` });
      continue;
    }
    const sameCodeInFile = codesInFile.get(code);
    if (sameCodeInFile) {
      invalid.push({ name, reason: `Mã tự sinh "${code}" trùng với "${sameCodeInFile}" trong cùng file — hãy tạo thủ công với mã khác.` });
      continue;
    }
    codesInFile.set(code, name);
    toCreate.push({ name, code });
  }

  const base = {
    dryRun,
    column: { index: columnIndex, header: headerRow.getCell(columnIndex).value?.toString().trim() ?? "" },
    totalInFile: namesInFile.size,
    toCreate,
    existed,
    inactive,
    invalid,
  };

  if (dryRun) return { ...base, created: [] as DepartmentSyncItem[], failed: [] as { name: string; reason: string }[] };

  const selected = names ? new Set(names.map((n) => n.trim().toLowerCase())) : null;
  const creating = selected ? toCreate.filter((d) => selected.has(d.name.toLowerCase())) : toCreate;

  const created: DepartmentSyncItem[] = [];
  const failed: { name: string; reason: string }[] = [];
  if (creating.length) {
    try {
      const inserted = await Department.insertMany(creating, { ordered: false });
      created.push(...inserted.map((d: any) => ({ name: d.name, code: d.code })));
    } catch (err: any) {
      // `ordered:false` — các dòng hợp lệ vẫn được chèn; báo rõ dòng nào lỗi thay vì chỉ log.
      const insertedDocs: any[] = err?.insertedDocs ?? [];
      created.push(...insertedDocs.map((d) => ({ name: d.name, code: d.code })));
      const createdNames = new Set(created.map((d) => d.name));
      for (const d of creating) {
        if (!createdNames.has(d.name)) failed.push({ name: d.name, reason: "Không lưu được (có thể vừa bị trùng tên/mã)" });
      }
      console.error("[syncDepartmentFromExcel] Một số department insert lỗi:", err);
    }
  }

  return { ...base, created, failed };
};

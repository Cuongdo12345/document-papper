import ExcelJS from "exceljs";
import { Types } from "mongoose";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { itemAmount } from "../../shared/helpers/parse-doc";
import { buildMapFromReports } from "../../shared/helpers/buildMapReports";
import ApiError from "../../shared/errors/ApiError";
import { VALID_PROPOSAL_SUBTYPES, PROPOSAL_SUBTYPE_LABELS, ALLOWED_WORKFLOW_STATUSES } from "../../shared/constants/excel.constants";
import {
  MONEY_FORMAT,
  DATE_FORMAT,
  BASE_FONT,
  LANDSCAPE_FIT_WIDTH,
  CELL_BORDER,
  SUMMARY_FILL,
  TOTAL_FILL,
  HEADER_FILL,
} from "./excel.format";
import { logger } from "../../shared/logger/logger";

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
    logger.error("[exportDocumentsExcelPRO] Lỗi khi xuất Excel:", err);

    if (!res.headersSent) {
      throw err;
    }
    res.end();
  }
};

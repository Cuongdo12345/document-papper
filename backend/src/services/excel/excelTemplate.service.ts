import ExcelJS from "exceljs";
import Department from "../../models/departments/department.model";
import { MAX_IMPORT_ROWS, VALID_PROPOSAL_SUBTYPES, PROPOSAL_SUBTYPE_LABELS } from "../../shared/constants/excel.constants";
import { IMPORT_COLUMNS } from "../../shared/helpers/importHeaderValidator.helper";
import {
  MONEY_FORMAT,
  DATE_FORMAT,
  BASE_FONT,
  LANDSCAPE_FIT_WIDTH,
  CELL_BORDER,
  HEADER_FILL,
  OPTIONAL_HEADER_FILL,
  SUMMARY_FILL,
} from "./excel.format";
import { logger } from "../../shared/logger/logger";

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
    logger.error("[getImportExcelTemplate] Lỗi khi tạo file mẫu:", err);

    if (!res.headersSent) {
      throw err;
    }
    res.end();
  }
};

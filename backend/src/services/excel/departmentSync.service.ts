import ExcelJS from "exceljs";
import Department from "../../models/departments/department.model";
import { Buffer } from "buffer";
import { generateDepartmentCode } from "../../shared/helpers/generate-code";
import ApiError from "../../shared/errors/ApiError";
import { MAX_SYNC_ROWS, DEPARTMENT_SYNC_HEADERS } from "../../shared/constants/excel.constants";
import { logger } from "../../shared/logger/logger";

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
      logger.error("[syncDepartmentFromExcel] Một số department insert lỗi:", err);
    }
  }

  return { ...base, created, failed };
};


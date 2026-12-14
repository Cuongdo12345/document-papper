import {
  exportDocumentsExcelPRO,
  importDocumentsExcel,
  syncDepartmentFromExcel,
  getImportExcelTemplate,
  listImportHistory,
} from "../../services/excel/excel.service";
import { Request, Response } from "express";
import { z } from "zod";
import { catchAsync } from "../../shared/utils/catchAsync";
import ApiError from "../../shared/errors/ApiError";
import { decodeUploadFileName } from "../../shared/utils/uploadFileName.util";
import { getCachedPermissions } from "../../services/rbac/permission.cache";
import { PERMISSIONS } from "../../shared/constants/permission.constant";

/**
 *  EXPORT DOCUMENTS TO EXCEL
 * ⚠️ `exportDocumentsExcelPRO` tự lo TOÀN BỘ response (stream Excel trực
 * tiếp + `res.end()` bên trong) — KHÔNG gọi `res.json/status/send` sau khi
 * hàm chạy xong.
 *
 * 🟡 DEPARTMENT-SCOPED EXPORT: dùng cùng quy ước "SUPER ADMIN BYPASS" như
 * `authorizePermission.middleware.ts` (`role.name === "ADMIN"`), KHÔNG phải
 * 1 permission riêng — để đồng bộ đúng 1 khái niệm "ADMIN" duy nhất trong hệ
 * thống thay vì tạo thêm khái niệm phân quyền song song.
 *
 * - ADMIN: `department` là filter TUỲ CHỌN — có thể truyền hoặc bỏ trống để
 *   export toàn công ty.
 * - Không phải ADMIN: `department` trên query bị GHI ĐÈ bằng
 *   `req.user.department` — không phải "filter mặc định" mà là RÀNG BUỘC
 *   bắt buộc, user không thể tự ý export khoa khác bằng cách sửa query string.
 */
export const exportDocumentsExcel = catchAsync(async (req: Request, res: Response) => {
  // 🔒 DEV-001A Phase B hoàn tất (DEV-047, 2026-09-12): chỉ còn đọc cờ
  // security identity `isSystemRole`, đã gỡ lưới đỡ literal "ADMIN".
  const isAdmin = req.user?.role?.isSystemRole === true;

  if (!isAdmin && !req.user?.department) {
    throw ApiError.forbidden("Tài khoản của bạn chưa được gán khoa nên không thể export");
  }

  const department = isAdmin ? req.query.department : req.user!.department!.toString();

  await exportDocumentsExcelPRO({ ...req.query, department }, res);
});

/**
 * 🟠 FILE MẪU IMPORT (GET /excel/template)
 * Trả về file Excel có sẵn header đúng chuẩn — giảm lỗi sai định dạng cột
 * từ phía user, dùng kết hợp với validate header ở `importDocumentsExcel`.
 */
export const downloadImportTemplate = catchAsync(async (req: Request, res: Response) => {
  await getImportExcelTemplate(res);
});

/**
 * API importExcel data
 *
 * 🟠 DRY-RUN: `?dryRun=true` → chạy toàn bộ validate + đối chiếu proposal/
 * report trùng lặp, nhưng KHÔNG ghi DB. Trả về preview
 * `{ created, updated, reportsCreated, preview: [...], errors }` để user xác
 * nhận trước khi import thật (gọi lại đúng request nhưng bỏ `dryRun`).
 */
export const importDocumentsExcelData = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) {
    throw ApiError.badRequest("Vui lòng chọn file Excel");
  }

  const dryRun = String(req.query.dryRun).toLowerCase() === "true";

  // DEV-150 (L3-04): người nhập chỉ nhập được giấy cho khoa của mình, trừ ADMIN / DOCUMENT_CREATE_ALL_DEPARTMENTS.
  const userPermissions = await getCachedPermissions(req.user!._id.toString());

  const result = await importDocumentsExcel(req.file.buffer, req.user!._id, {
    actor: {
      isAdmin: req.user!.role?.isSystemRole === true,
      canCreateAllDepartments: userPermissions.includes(PERMISSIONS.DOCUMENT_CREATE_ALL_DEPARTMENTS),
      callerDepartment: req.user!.department,
    },
    dryRun,
    fileName: decodeUploadFileName(req.file.originalname),
  });

  res.json({
    success: true,
    message: dryRun ? "Xem trước import thành công (chưa lưu dữ liệu)" : "Import thành công",
    data: result,
  });
});

/**
 * 🟢 LỊCH SỬ IMPORT (audit trail) — GET /excel/import-history
 *
 * Cùng quy ước phân quyền với department-scoped export ở trên: ADMIN xem
 * TOÀN BỘ lịch sử import của mọi user; không phải ADMIN chỉ xem được lịch
 * sử của CHÍNH MÌNH — `importedBy` không phải filter tuỳ chọn cho user
 * thường, mà là ràng buộc bắt buộc áp trước khi vào service.
 */
export const getImportHistory = catchAsync(async (req: Request, res: Response) => {
  // 🔒 DEV-001A Phase B hoàn tất (DEV-047, 2026-09-12): chỉ còn đọc cờ
  // security identity `isSystemRole`, đã gỡ lưới đỡ literal "ADMIN".
  const isAdmin = req.user?.role?.isSystemRole === true;

  const data = await listImportHistory(req.query, {
    importedBy: isAdmin ? undefined : req.user!._id,
  });

  res.json({ success: true, data });
});

/**
 * [DEV-089] Tên khoa user đã tick ở bước xem trước — gửi kèm multipart dưới dạng
 * 1 chuỗi JSON (form-data không có mảng chuẩn). Chỉ đóng vai trò BỘ LỌC: service
 * vẫn tự phân loại lại từ file, tên không có trong danh sách "sẽ tạo mới" bị bỏ qua.
 */
const SyncNamesDTO = z.array(z.string().trim().min(1).max(200)).max(5000);

const parseSyncNames = (raw: unknown): string[] | undefined => {
  if (raw === undefined || raw === "") return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw));
  } catch {
    throw ApiError.badRequest("Trường names phải là mảng JSON các tên khoa/phòng");
  }
  const result = SyncNamesDTO.safeParse(parsed);
  if (!result.success) throw ApiError.badRequest("Trường names phải là mảng JSON các tên khoa/phòng");
  return result.data;
};

/**
 * API đồng bộ name department.
 * [DEV-089] `?dryRun=true` → chỉ xem trước (không ghi DB, cùng quy ước import tài
 * liệu); bỏ `dryRun` + gửi `names` (JSON) → chỉ tạo đúng các khoa đã chọn.
 */
export const syncDepartmentData = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) {
    throw ApiError.badRequest("Vui lòng chọn file Excel");
  }

  const dryRun = String(req.query.dryRun).toLowerCase() === "true";
  const names = dryRun ? undefined : parseSyncNames(req.body?.names);
  const result = await syncDepartmentFromExcel(req.file.buffer, { dryRun, names });

  res.json({
    success: true,
    message: dryRun ? "Xem trước đồng bộ khoa/phòng (chưa lưu dữ liệu)" : "Đồng bộ dữ liệu khoa thành công",
    data: result,
  });
});



import multer from "multer";
import path from "path";
import ApiError from "../shared/errors/ApiError";

// Số lượng tập tin được phép dùng
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

const storage = multer.memoryStorage();

const fileFilter: multer.Options["fileFilter"] = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();

  //Check điều kiện chỉ cho phép file đuôi .xlsx, .xls
  // DEV-017/MEDIUM-13 (RV08-01): `new Error(...)` thô trước đây rơi vào
  // nhánh 500 chung của error.middleware.ts (không phải instance
  // `MulterError`, không được nhánh MulterError bắt) — dùng `ApiError` để
  // được xử lý đúng 400 ở nhánh ĐẦU TIÊN của error.middleware.ts.
  if (![".xlsx", ".xls"].includes(ext)) {
    return cb(ApiError.badRequest("Chỉ cho phép file Excel (.xlsx, .xls)"));
  }

  cb(null, true);
};

export const uploadExcel = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter,
});


// DEV-145 (2026-12-11): ảnh chữ ký (PNG đã cắt ở trình duyệt). Chỉ lọc sơ bộ theo đuôi/mimetype client khai; nội dung thật
// (magic bytes PNG, kích thước) được kiểm lại ở `signatures.service.ts` — không tin mimetype từ client.
const SIGNATURE_MAX_FILE_SIZE = 400 * 1024;

export const uploadSignatureImage = multer({
  storage,
  limits: { fileSize: SIGNATURE_MAX_FILE_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== ".png" || file.mimetype !== "image/png") {
      return cb(ApiError.badRequest("Ảnh chữ ký phải là file PNG"));
    }
    cb(null, true);
  },
});

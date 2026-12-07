/**
 * Hằng số dùng chung cho toàn bộ module excel (export/import/sync) — tách
 * riêng để `export.service.ts` không phải là nơi duy nhất biết các giá trị
 * này, và các file helper (`helpers/*.helper.ts`) có thể import mà không
 * phải import ngược từ `export.service.ts`.
 */

export const MAX_IMPORT_ROWS = 5000;
export const MAX_SYNC_ROWS = 5000;

// Cap số lỗi lưu vào 1 bản ghi audit trail — tránh document phình to bất
// thường nếu file có hàng nghìn dòng lỗi (khác với `result.errors` trả về
// response API, vốn không cap, vì FE cần thấy đủ để user tự sửa file).
// Cap số lỗi lưu vào 1 bản ghi audit trail — tránh document phình to bất
// thường nếu file có hàng nghìn dòng lỗi (khác với `result.errors` trả về
// response API, vốn không cap, vì FE cần thấy đủ để user tự sửa file).
export const MAX_STORED_ERRORS = 100;

export const VALID_PROPOSAL_SUBTYPES = ["PROPOSE_INK", "PROPOSE_REPAIR", "PROPOSE_PROCUREMENT"];

/**
 * Tên tiếng Việt của 3 loại giấy đề xuất — dùng cho file Excel xuất ra (cột "Loại giấy" dễ đọc hơn
 * mã tiếng Anh) và danh sách chọn trong file mẫu import. Import chấp nhận CẢ tên này lẫn mã gốc
 * (xem `resolveProposalSubType`) nên file mẫu cũ ghi mã `PROPOSE_*` vẫn nhập được.
 */
export const PROPOSAL_SUBTYPE_LABELS: Record<string, string> = {
  PROPOSE_REPAIR: "Đề xuất sửa chữa",
  PROPOSE_INK: "Đề xuất mực in",
  PROPOSE_PROCUREMENT: "Đề xuất mua sắm",
};

/** Ô "Loại giấy" trong file import → mã loại giấy; `undefined` nếu không nhận ra. Không phân biệt hoa/thường. */
export const resolveProposalSubType = (raw: unknown): string | undefined => {
  const text = (raw?.toString() ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  if (!text) return undefined;
  return VALID_PROPOSAL_SUBTYPES.find(
    (code) => code.toLowerCase() === text || PROPOSAL_SUBTYPE_LABELS[code].toLowerCase() === text,
  );
};

export const ALLOWED_WORKFLOW_STATUSES = ["pending", "approved", "rejected", "cancelled", "completed"];

/**
 * 🔗 GIAI ĐOẠN 5 (module Asset) — cột import Excel cho Asset. Cột 1 ("Mã tài
 * sản") CHỦ Ý không được đọc giá trị khi import — mã tài sản luôn do hệ
 * thống tự sinh qua `generateAssetCode` (giống hệt quy ước "Mã giấy" của
 * Document import) — cột này chỉ hiển thị trong template cho user dễ hình
 * dung, KHÔNG dùng để match/update bản ghi đã tồn tại.
 */
/**
 * [DEV-089] Tiêu đề cột (dòng 1) được chấp nhận cho "Đồng bộ khoa/phòng từ
 * Excel" — so khớp sau khi chuẩn hoá (chữ thường, gộp khoảng trắng, bỏ khoảng
 * trắng quanh "/"). Khớp cả file mẫu import tài liệu ("Khoa", cột 3) lẫn file
 * mẫu import tài sản ("Khoa/phòng", cột 4 — trước đây bị đọc nhầm cột 3 "Tên
 * tài sản", tạo ra khoa mang tên thiết bị).
 */
export const DEPARTMENT_SYNC_HEADERS = ["khoa", "khoa/phòng"];

export const ASSET_IMPORT_COLUMNS: { index: number; header: string }[] = [
  { index: 1, header: "Mã tài sản" },
  { index: 2, header: "Danh mục" },
  { index: 3, header: "Tên tài sản" },
  { index: 4, header: "Khoa/phòng" },
  { index: 5, header: "Số serial" },
  { index: 6, header: "Model" },
  { index: 7, header: "Hãng sản xuất" },
  { index: 8, header: "Vị trí" },
  { index: 9, header: "Ngày mua" },
  { index: 10, header: "Giá mua" },
  { index: 11, header: "Hạn bảo hành" },
  { index: 12, header: "Nhà cung cấp" },
];
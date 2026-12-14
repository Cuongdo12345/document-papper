// shared/utils/uploadFileName.util.ts
//
// DEV-154 (L7-02): tên file do multer/busboy đọc theo latin1 (mặc định), trong khi trình duyệt gửi UTF-8 → tên tiếng Việt bị méo
// ("Báo cáo" → "BÃ¡o cÃ¡o"). Trước đây chỉ bảng kê công nợ đọc lại đúng; nay mọi nơi lưu `file.originalname` dùng chung hàm này.

/** Đọc lại tên file dạng UTF-8; nếu ra ký tự lỗi (tên vốn đã đúng, hoặc không phải UTF-8 hợp lệ) thì giữ nguyên. */
export const decodeUploadFileName = (name: string): string => {
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  return decoded.includes("�") ? name : decoded.normalize("NFC");
};

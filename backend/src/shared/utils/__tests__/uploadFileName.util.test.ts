/** DEV-154 (L7-02) — `decodeUploadFileName`: tên file multer đọc theo latin1 được đọc lại thành UTF-8. */
import { decodeUploadFileName } from "../uploadFileName.util";

const asMulterSees = (name: string) => Buffer.from(name, "utf8").toString("latin1");

describe("decodeUploadFileName", () => {
  it("khôi phục tên tiếng Việt bị méo", () => {
    for (const name of ["Báo cáo tháng 12.pdf", "Lịch trực + Lịch công tác tuần.xlsx", "Đề xuất sửa máy in.docx"]) {
      expect(decodeUploadFileName(asMulterSees(name))).toBe(name);
    }
  });

  it("tên ASCII giữ nguyên", () => {
    expect(decodeUploadFileName("report 2026.pdf")).toBe("report 2026.pdf");
  });

  it("tên vốn đã đúng UTF-8 (không phải chuỗi latin1 hợp lệ) giữ nguyên", () => {
    expect(decodeUploadFileName("Báo cáo.pdf")).toBe("Báo cáo.pdf");
  });
});

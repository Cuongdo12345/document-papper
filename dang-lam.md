# Đang làm / việc còn dở

Danh sách NGẮN, đọc đầu mỗi phiên. Cập nhật khi xong việc, khi user ra quyết định hoặc sửa Claude. Nhật ký chi tiết vẫn là `docs/SESSION_HANDOFF.md` (CLAUDE.md §30); quyết định/sửa lỗi gắn với dự án ghi ở `ghi-chu/`.

## Đang làm
- DEV-125 + FE-48 (2026-12-02): XONG, đã commit `1750173` (2026-12-04, chưa push; chung 1 commit với DEV-126→128 vì sửa chồng cùng file). Giấy tờ Document theo đúng 7 mẫu giấy của bệnh viện (khuôn A giấy đề xuất, khuôn B biên bản), PDF đúng mẫu, `Department.shortName`, sửa lỗi mất bảng thiết bị khi sửa giấy đề xuất sửa chữa. Quyết định của user: `ghi-chu/mau-giay-to-document.md`. Chờ user: xem PDF/form, nhập tên viết tắt cho khoa/phòng.
- DEV-126 + FE-49 (2026-12-03): XONG, đã commit `1750173`. Sửa giấy tờ trên web: quyền mới `DOCUMENT_UPDATE_ALL_DEPARTMENTS` (đã seed DB dev + ADMIN), "Bản giấy" xem trước, điền nhanh, điền hàng loạt biên bản. **Chờ user:** vào trang Phân quyền gán quyền mới cho role cần dùng (IT, nhân viên KHTH-VTTBYT); xem thử. Production phải chạy `scripts/seed-document-update-all-departments.ts --apply`.
- DEV-127 + FE-50 (2026-12-03): XONG, đã commit `1750173`. Nút "Lập biên bản" ở trang chi tiết giấy sửa chữa/thay mực (điền sẵn thiết bị + người kiểm tra); 1 biên bản đang hoạt động / đề xuất (backend 409); biên bản web chỉ lưu nháp. **Chờ user:** thử trên web; gán `DOCUMENT_CREATE_ALL_DEPARTMENTS` cho role CNTT/KHTH nếu cần lập cho khoa khác.
- DEV-128 + FE-51 (2026-12-03): XONG, đã commit `1750173`. Sửa trực tiếp trên bản giấy (gõ vào ô nền xanh đúng chỗ); modal cũ đổi tên "Sửa bằng biểu mẫu". **Chờ user:** thử.
- DEV-129 (2026-12-03): KẾ HOẠCH, chờ user duyệt. Bảng kê công nợ Cường Thịnh (9 PDF quét 01–09/2026 ở `D:\Tài liệu Bệnh viện YHCT-PHCN\Công giấy`). User chốt: xây Excel chuẩn từ bản gốc, OCR (không có file gốc), hệ thống nhận bảng kê mới mỗi tháng, phòng KHTH dùng. **User tự chuyển PDF sang Excel trước** (không cần cài Tesseract); xong gửi đường dẫn, Claude kiểm tổng rồi làm GĐ2.
- DEV-130 / FE-52 (2026-12-03): KẾ HOẠCH ĐÃ DUYỆT `docs/development/tasks/DEV-130.md` (nhập bảng kê hằng tháng; lưu trong `Document` loại STATEMENT + `Department.aliases`, không bảng mới; quyền ADMIN/PHONG_VAT_TU_TTB/IT; lưu file gốc; chỉ ADMIN huỷ xác nhận). 6 đợt ở mục 13. **ĐỢT 1 XONG (2026-12-04), chưa commit** (backend: chặn bảng kê ở route tài liệu chung, dashboard, xoá theo tháng; chi tiết `DEV-130.md` mục 14, có chỗ khác kế hoạch cần user biết). Đợt 2→6 chưa làm, chờ user nói "làm đợt 2"; DEV-125→128 đã commit (`1750173`).
- Để sau (chờ user): Gửi duyệt cho biên bản (duyệt xong tài sản tự đổi trạng thái) cùng ô "sửa được / không sửa được" (`repairResult`). Gợi ý chưa hỏi: nhúng font serif (Tinos) cho giống giấy; dọn ~12 tên thiết bị lẫn trong danh mục khoa/phòng (DB dev).

## Đã commit gần đây
- DEV-124 + FE-47 (sơ đồ luồng dữ liệu): commit 2026-12-02 trên main, chưa push.

## Chờ user
- Các ưu tiên còn lại từ bản đánh giá 2026-11-02: đưa script deploy vào git. (Xong: dọn phụ thuộc thừa backend — DEV-122; Playwright theo role — FE-46.)
- Triển khai production (docs/development/PRODUCTION_DEPLOYMENT_PLAN.md và DEV-120 mục 2).
- Xem ảnh frontend/e2e/visual.spec.ts-snapshots/dashboard-chromium-win32.png (đã tạo lại ở GĐ 7).
- Thử tay luồng tài sản bằng role IT và Vật tư-TTB trên giao diện thật.
- BR-16 còn mở.

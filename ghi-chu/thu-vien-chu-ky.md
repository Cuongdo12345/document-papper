# Thư viện chữ ký khoa/phòng (DEV-145 / FE-72, 2026-12-11)

Quyết định của user:
- Chữ ký cắt từ bản scan PDF các giấy đề xuất đã ký; mẫu giấy cố định; một khoa/phòng nhiều chữ ký; khoa không khớp thì chọn tay.
- Chữ ký đã chọn **in lên PDF** do phần mềm xuất.
- **Người lập giấy không được gán chữ ký trưởng khoa**, trừ khi được phân quyền (`SIGNATURE_ATTACH_HEAD`).
- **Ghi nhật ký** ai chọn chữ ký nào (`SIGNATURE_ATTACH`); **chỉ cho chọn chữ ký của khoa/phòng mình** (`SIGNATURE_ATTACH_ANY_DEPARTMENT` mới vượt).
- Ảnh cắt gồm **cả tên in dưới chữ ký** và nét ký.

Bài học kỹ thuật:
- Đọc ảnh Buffer từ Mongoose **không dùng `.lean()`** (trả `Binary`, `Buffer.from` ra sai byte).
- Dò ô ký trên scan thật: đường kẻ bảng bị nghiêng ~1°, nhãn dính nét nháy, scan nhạt — thuật toán dò ban đầu (chỉ kiểm bằng ảnh tổng hợp) hỏng 11/24 trang; luôn thử trên file thật (render `pdftoppm -gray -scale-to-x 800` + test vitest tạm). Hiện 24/24 đúng.
- Chạy vitest từ **PowerShell** (Git Bash lỗi `reading 'config'` do khác chữ hoa/thường ổ đĩa).
- Chữ ký là dữ liệu cá nhân: không để trong thư mục tĩnh, chỉ API có xác thực.

## Cập nhật 2026-12-11 — thẻ ảnh + tự chọn
User đã nhập chữ ký thật vào DB (16 chữ ký, 7 khoa/phòng) và muốn chọn chữ ký ngay khi lập giấy. Ô chọn đổi từ danh sách thả xuống sang **thẻ ảnh** (thấy hết chữ ký của khoa, bấm chọn). Ô chỉ có đúng 1 chữ ký chọn được thì **tự chọn sẵn** khi lập giấy mới (người dùng vẫn đổi/bỏ được; "Để trống" được tôn trọng). Ô trưởng khoa vẫn chỉ hiện với người có `SIGNATURE_ATTACH_HEAD` nên không bao giờ tự gắn cho người không có quyền. Trang sửa giấy đã lưu không tự chọn. Chưa làm: tự đọc tên khoa/tên người ký từ ảnh scan (cần OCR) — user chưa chốt cách làm.

## Cập nhật 2026-12-11 (2) — OCR trên trình duyệt
User chọn OCR chạy trên trình duyệt (file scan không rời máy). Đã làm: tự đọc tên khoa/phòng ở đầu giấy và tự chọn khoa/phòng (24/24 trang đọc được, khớp đúng mọi khoa có trong danh sách) + tự điền tên người ký khi đủ tin cậy. **Giới hạn:** tên người ký phần lớn là chữ viết tay nên chỉ điền được một phần và có thể thiếu chữ → luôn phải kiểm tra (ô viền cam). Khoa chưa có trong danh sách khoa/phòng (KBĐK-HSCC, Nội cơ xương khớp) sẽ báo không khớp. Muốn đọc tên tốt hơn cần mô hình đọc chữ viết tay (ngoài khả năng Tesseract). Thêm dependency `tesseract.js`, file `public/tessdata/vie.traineddata`.

## Cập nhật 2026-12-11 (3) — gán chữ ký cho giấy đề xuất đã có
User yêu cầu tự gán chữ ký cho giấy cũ theo khoa. Làm bằng `signatureBackfill.service` (chỉ gán khi khoa có đúng 1 chữ ký cho ô; nhiều chữ ký thì bỏ qua; không ghi đè; gỡ lại được bằng `--undo` nhờ cờ `source: "backfill"`). Đã chạy trên DB dev: 599/600 giấy được thêm chữ ký (khth 599, preparer 316, head 239). Khoa có nhiều trưởng khoa/người lập (KVLTL-PHCN, KNTM-LH…) phải chọn tay từng giấy hoặc user bảo cách chọn khác. Chi tiết `docs/development/tasks/DEV-145.md`.

## Cập nhật 2026-12-11 (4) — chữ ký trên biên bản (DEV-146 / FE-73)
User: biên bản cũng có chữ ký như giấy đề xuất; người lập của khoa tương ứng, còn người kiểm tra là chữ ký phòng KHTH. Hiểu: ô "Người sử dụng" = chữ ký người lập của khoa, ô "Người kiểm tra" = chữ ký Phòng KHTH-VTTBYT; biên bản không có ô trưởng khoa. Dùng lại `meta.signatures` (ô `preparer`/`khth`), không đổi schema; quy tắc quyền như cũ (người khoa thường không gán được chữ ký KHTH, cần người phòng KHTH/ADMIN/`SIGNATURE_ATTACH_ANY_DEPARTMENT`). Đã gán cho biên bản cũ bằng script gán hàng loạt (chỉ khi khoa có đúng 1 chữ ký người lập; khoa nhiều người lập thì chọn tay). Biên bản không kế thừa chữ ký từ giấy đề xuất.

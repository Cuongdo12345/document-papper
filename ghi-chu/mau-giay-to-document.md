# Mẫu giấy tờ Document theo giấy thật của bệnh viện

**Trạng thái:** còn hiệu lực (2026-12-02)
**Task:** DEV-125 (backend), FE-48 (frontend)

User gửi 7 mẫu PDF (giấy báo sửa chữa, giấy đề xuất thay mực, giấy đề xuất dự trù — của khoa và của Phòng KHTH-VTTBYT; biên bản kiểm tra hư hỏng, biên bản xác nhận tình trạng). Gom thành 2 khuôn:
- Khuôn A (giấy đề xuất): PROPOSE_REPAIR, PROPOSE_INK, PROPOSE_PROCUREMENT. Chỉ khác tiêu đề, câu dẫn, tên cột thứ 4 ("Tình trạng" / "Ghi chú").
- Khuôn B (biên bản): CHECK_DAMAGE (ký: Người sử dụng, Người kiểm tra), CONFIRM_STATUS (ký: Người kiểm tra).

## Quyết định của user (2026-12-02)
1. Tên bệnh viện in cố định: **BỆNH VIỆN YHCT&PHCNKH**; nơi lập "Khánh Hoà".
2. Thêm **tên viết tắt** cho khoa/phòng (in "PHÒNG TCKT", "KHOA KBĐK-HSCC"), không in tên đầy đủ.
3. Giấy do Bộ phận CNTT lập: đầu trang in **PHÒNG KHTH-VTTBYT**, khối ký 2 ô (Phòng KHTH-VTTBYT, Người lập) như mẫu của KHTH.
4. Khối ký **để trống** để in ra ký tay (không in tên người duyệt).
5. Nút "Lập biên bản" trên web (GĐ2) **để sau** (đã làm 2026-12-03, xem mục Bổ sung DEV-127).
6. Commit đợt DEV-124 trước khi làm (đã commit `8301e4e`).

## Bổ sung 2026-12-03 (DEV-126/FE-49)
User gửi ảnh PDF biên bản nhập từ Excel còn trống địa điểm/thành phần/hướng khắc phục, nhờ "thêm nội dung hoặc cho sửa trên trình duyệt". Khám phá: **81/81 biên bản thuộc khoa xin đề xuất** nên chỉ ADMIN sửa được (IT/KHTH bị chặn bởi quy tắc "chỉ sửa khoa mình").
Quyết định của user:
1. Thêm **quyền mới `DOCUMENT_UPDATE_ALL_DEPARTMENTS`** (sửa tài liệu mọi khoa, không riêng biên bản); không bỏ khoá "đã duyệt"; không role nào có sẵn, gán qua UI "Phân quyền".
2. Làm cả 3: **xem trước bản giấy trên web**, **điền nhanh gợi ý** ("Thêm tôi", gợi ý hướng khắc phục), **điền hàng loạt** (mặc định chỉ điền chỗ trống).
Nguyên tắc tôi tự giữ: không tự bịa nội dung biên bản (tên người, địa điểm là dữ liệu thật); danh xưng Ông/Bà không suy từ tên; font bản giấy là Times New Roman (Georgia làm lệch dấu tiếng Việt).

## Bổ sung 2026-12-03 (DEV-127/FE-50) — GĐ2 "Lập biên bản" trên web
User bảo làm theo kế hoạch đã để sau. Quyết định của user:
1. **Mỗi giấy đề xuất chỉ có 1 biên bản đang hoạt động cùng loại** (khớp cách nhập Excel); lập thêm bị 409. Muốn lập lại thì ẩn biên bản cũ.
2. **Biên bản tạo trên web chỉ lưu nháp**, chưa mở nút "Gửi duyệt" cho biên bản (duyệt `CHECK_DAMAGE` làm tài sản tự đổi trạng thái; mở sau cùng ô "sửa được/không sửa được").
Cặp loại cố định theo `DOCUMENT_RULES`: sửa chữa → biên bản kiểm tra hư hỏng, thay mực → biên bản xác nhận tình trạng, mua sắm/dự trù không có biên bản. Biên bản thuộc khoa của giấy đề xuất, nên người khoa khác dùng quyền `DOCUMENT_CREATE_ALL_DEPARTMENTS` (có từ DEV-092).

## Nguyên tắc dữ liệu
Chỉ thêm trường vào `meta`, không xoá trường cũ (`items[].unitPrice`, `totalAmount`, `inspectionResult`, `items[].description` đang được dashboard và Excel dùng). Bản ghi cũ thiếu trường mới thì PDF in dòng chấm để điền tay.

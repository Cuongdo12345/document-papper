# Quy tắc Excel giấy tờ, chữ ký, PDF kèm biên bản (user chốt 2026-12-13, DEV-150 / FE-76)

- **Chữ ký đang được giấy dùng** thì không đổi được vai trò (role) hoặc khoa/phòng (409); vẫn đổi tên, chức danh hiển thị, ẩn/hiện. Muốn đổi → ẩn chữ ký cũ, nhập chữ ký mới.
- **Nhập Excel đề xuất dò trùng theo NGÀY giờ VN** (loại giấy + khoa + tiêu đề + tên thiết bị + cùng ngày), không theo đúng thời điểm. Ngày Excel luôn lưu 07:00 giờ VN của ngày đó.
- **Nhập/xuất Excel giấy tờ dành cho ADMIN và role IT.** Role khác nếu được mở thì **ép theo khoa người nhập** (nhập chỉ cho khoa mình trừ ADMIN / `DOCUMENT_CREATE_ALL_DEPARTMENTS`; xuất ép theo khoa mình). IT chưa có `EXCEL_DEPARTMENT_SYNC` (tạo khoa hàng loạt) — chỉ ADMIN.
- **PDF giấy đề xuất chỉ in kèm biên bản ĐÃ DUYỆT** (`approved`/`completed`); nháp, chờ duyệt, từ chối, huỷ không in.
- Còn chờ user: chuyển chữ ký KHTH đang ở khoa CNTT sang Phòng KHTH-VTTBYT (ghi DB; đang được 852 giấy dùng nên cần cách làm riêng).

# Biên bản tự động gửi duyệt theo giấy đề xuất (DEV-142 / FE-65)

- **Trạng thái:** ĐÃ LÀM 2026-12-10 (chưa commit). Chi tiết `docs/development/tasks/DEV-142.md`, `docs/frontend/tasks/FE-65.md`. Trước đó (2026-12-09) user bảo lưu, FE-63 mới dừng ở "bấm Submit 1 lần, dùng chung quy trình".
- **User chốt (2026-12-10) sau khi Claude hỏi 4 câu bảo lưu:**
  1. Gửi lúc nào: ngay khi lưu biên bản nếu giấy đề xuất đã/đang có quy trình; giấy đề xuất được gửi duyệt thì biên bản của nó gửi theo. Làm ở backend (`submitWorkflow` + `createDocumentService`).
  2. Thứ tự: biên bản chỉ DUYỆT được sau khi giấy đề xuất duyệt xong (backend 400, kể cả ADMIN duyệt thay; từ chối thì được).
  3. Giấy đề xuất bị từ chối/huỷ: tự huỷ quy trình biên bản (giữ nội dung); gửi lại giấy đề xuất thì biên bản tự gửi lại.
- **Vì sao phải chặn duyệt sớm (không phải thủ tục):** duyệt CHECK_DAMAGE đóng luồng sửa chữa nhưng chỉ chạy khi tài sản đang `UNDER_MAINTENANCE` (do giấy đề xuất duyệt xong đặt). Duyệt biên bản trước → lỗi bị nuốt → tài sản kẹt vĩnh viễn ở "đang bảo trì". Nếu sau này ai muốn cho duyệt song song, phải xử lý chuyện này trước.
- **Quyền:** tự gửi chỉ khi người tạo biên bản có `WORKFLOW_SUBMIT` (không phải đường vòng quyền).
- **Chưa làm / để user quyết:** cảnh báo SLA trễ hạn có thể tính biên bản đang chờ giấy đề xuất; biên bản có thể tới người duyệt khi nội dung còn trống. Ô "Kết quả sửa chữa" vẫn bảo lưu: `o-ket-qua-sua-chua-bien-ban.md`.

# Ô "Kết quả sửa chữa" cho biên bản CHECK_DAMAGE — ý tưởng để sau (2026-12-09)

- **Trạng thái:** user bảo lưu lại để tính sau, CHƯA làm (nói "hiện tại chưa cần").
- **Vấn đề:** duyệt xong biên bản CHECK_DAMAGE thì `syncAssetOnDocumentApproved` đổi tài sản của giấy sửa chữa: `meta.repairResult = "UNREPAIRABLE"` → thanh lý (+ gỡ slot bản quyền phần mềm, DEV-116), còn lại (kể cả thiếu) → về "đang dùng". Form web chưa có ô này nên mọi biên bản lập trên web đều mặc định "sửa được".
- **Hướng đã đề xuất:** ô chọn "Kết quả sửa chữa" (sửa được / không sửa được), mặc định "sửa được", chỉ hiện ở biên bản CHECK_DAMAGE của giấy sửa chữa có gắn tài sản, kèm cảnh báo thanh lý khó đảo lại; lưu vào `meta.repairResult`. Chỉ sửa frontend; backend và form sửa đã giữ sẵn trường này (có test).
- **Cần chú ý khi làm:** ô chữ "Kết quả kiểm tra" có thể mâu thuẫn với ô mới; nên bắt buộc chọn, đặt cạnh nhau. Tài sản phải đang "đang bảo trì" thì mới đổi được (không thì chỉ ghi log).
- Liên quan: FE-63 (biên bản gửi duyệt được), DEV-127/FE-50.

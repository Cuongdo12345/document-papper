# Vật tư tiêu hao, nhà cung cấp, hợp đồng: các quy tắc mới sau DEV-153 (sửa Đợt 6)

**Trạng thái:** còn hiệu lực (2026-12-13). Chi tiết: `docs/development/tasks/DEV-153.md`, `docs/frontend/tasks/FE-79.md`. User chỉ nói "sửa hết"; các câu thiết kế chưa trả lời nên Claude chọn mặc định bảo thủ (user có thể đổi).

- **Số lượng vật tư là số nguyên** (tồn ban đầu, ngưỡng, nhập/xuất, dòng đề xuất). Số lẻ bị từ chối. Nếu sau này cần đơn vị lẻ (lít, kg) thì đổi DTO + bỏ `min: 1` ở model giao dịch + sửa form.
- **Cảnh báo tồn kho thấp chỉ cho vật tư có ngưỡng > 0.** Đặt ngưỡng 0 = không cảnh báo. Danh sách vẫn gắn nhãn "Sắp hết" khi tồn ≤ ngưỡng.
- **Ngừng hợp tác nhà cung cấp** bị chặn (409) khi còn hợp đồng đang hiệu lực (chưa huỷ và chưa quá ngày kết thúc); huỷ hợp đồng trước. Tên hoặc mã số thuế nhà cung cấp không được trùng (kể cả nhà cung cấp đã ngừng — khôi phục thay vì tạo mới).
- **Hợp đồng hết hạn theo NGÀY giờ VN:** kết thúc ngày X còn hiệu lực hết ngày X (`startOfVnToday()` ở `paperDate.util.ts`). Ngày kết thúc phải sau ngày bắt đầu. Tài sản trong hợp đồng bị khử trùng; sửa hợp đồng chỉ kiểm tài sản MỚI thêm.
- **Sửa đồng thời** hợp đồng / đề xuất vật tư (duyệt-huỷ, huỷ 2 lần…) → bên sau nhận 409 (`optimisticConcurrency` + bộ bắt lỗi chung đổi `VersionError` thành 409). Model nào bật `optimisticConcurrency` thì mọi `save()` đọc-rồi-ghi của nó đều có thể ra 409.
- **Xoá giá trị đã nhập:** form Sửa gửi `""` (nhà cung cấp, hợp đồng, ghi chú đề xuất) hoặc `""`/`null` (nhóm của vật tư, nhóm cha). Bỏ trường = giữ nguyên.
- **Nhóm vật tư** không được chọn nhóm con/cháu làm nhóm cha; vật tư không khôi phục được vào nhóm đã xoá.
- **Quyền role (L6-01), user chốt 2026-12-14:** cấp cho `PHONG_VAT_TU_TTB` (người quản vật tư/NCC/hợp đồng và nhận cảnh báo cron). ĐÃ ghi DB dev: `scripts/seed-vat-tu-ncc-permissions.ts --role=PHONG_VAT_TU_TTB --apply` (+17 quyền). Production phải chạy cùng lệnh. **`IT` +10 quyền: user chốt cấp 2026-12-14, ĐÃ ghi DB dev** (`--role=IT --apply`); production chạy cùng lệnh.
- **User chốt 2026-12-14:** KHÔNG tách quyền xoá vật tư/NCC (L0-07/L6-14); GIỮ nguyên 4 mặc định (L6-03, L6-08, L6-12a, L6-13).

## Để sau (chờ user)
- Chỉ mục duy nhất ở DB cho mã số thuế nhà cung cấp (hiện chỉ kiểm ở service).
- Ô chọn có tìm kiếm cho >100 nhà cung cấp/vật tư (F6-05).
- **L6-15** (không phân quyền theo khoa, "đã mua" không sinh phiếu nhập, không có giao dịch điều chỉnh): thiết kế đã ghi, hỏi lại nếu muốn đổi.
- Sau đó mới tới **Đợt 7** của DEV-147 (Dashboard, thông báo, upload, audit, hiệu năng, System Design, Project Docs), cần user cho phép.

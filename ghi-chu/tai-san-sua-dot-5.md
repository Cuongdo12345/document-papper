# Tài sản: các quy tắc mới sau DEV-152 (sửa Đợt 5)

**Trạng thái:** còn hiệu lực (2026-12-13). Chi tiết: `docs/development/tasks/DEV-152.md`, `docs/frontend/tasks/FE-78.md`.

- **`Asset` bật `optimisticConcurrency`.** Mọi `asset.save()` đọc-rồi-ghi nay kiểm `__v`; hai người sửa cùng lúc thì bên sau nhận `VersionError`. Chỉ `assetAssignment.service.ts` đã đổi thành 409; chỗ khác (`asset.service`, `assetMaintenance`, `assetQRCode`, cron cảnh báo) sẽ ra 500 nếu đụng nhau. Viết code mới sửa tài sản theo hướng đọc-rồi-`save()` thì nhớ bắt `VersionError` → 409, hoặc dùng `findOneAndUpdate` có điều kiện.
- **Vào bảo trì từ kho thì sửa xong về kho.** `Asset.statusBeforeMaintenance` lưu IN_STOCK/IN_USE trước khi vào bảo trì; tài sản bảo trì từ trước DEV-152 không có trường này → coi là IN_USE.
- **Xoá giá trị đã nhập:** DTO sửa tài sản và hồ sơ y tế nhận `""`/`null` = xoá (`$unset`). Gửi `undefined` (bỏ trường) = giữ nguyên.
- **Giá trị hợp lý:** ngày mua không ở tương lai, hạn bảo hành không trước ngày mua, giá ≤ 1.000 tỷ (`services/assets/assetValidation.helper.ts`, dùng chung DTO / service / nhập Excel). Ngày kiểm định không ở tương lai.
- **Nhập Excel tài sản** dò trùng số serial (cùng loại tài sản, còn hoạt động): dòng trùng báo lỗi, không tạo. Nhập lại cùng một file không tạo thêm.
- **Chưa có** route sửa/xoá bản ghi hiệu chuẩn; ghi nhầm ngày thì liên hệ quản trị viên sửa DB (hiện đã chặn ngày tương lai nên khó gặp).

## Để sau (user bảo lưu, 2026-12-13: "phần chưa sửa ghi nhớ lại, sau này sẽ tính")

Chưa làm, chưa có quyết định. Khi user quay lại thì hỏi từng mục:

- **L5-12** quy trình thanh lý/báo mất riêng: quyền `MEDICAL_ASSET_DISPOSE`/`IT_ASSET_DISPOSE` hiện không route nào kiểm, `LOST`/`RESERVED` không có đường vào. Chọn: làm quy trình (route + quyền + seed DB), hay gỡ 2 quyền.
- **L5-13** `defaultWarrantyMonths` của danh mục đang không dùng: có tự tính `warrantyExpiredAt` = ngày mua + số tháng không.
- **L5-09d** nhắc việc kế hoạch bảo trì sắp tới/quá hạn (tính năng mới, thêm vào cron cảnh báo).
- **Route sửa/xoá bản ghi hiệu chuẩn** (cần quyền mới + seed DB).
- **RV06-04** tài sản không phân quyền theo khoa: xác nhận là thiết kế đúng. **RV06-07** cron gửi cảnh báo tuần tự: giữ nguyên.
- **INFO không sửa:** L5-14, L5-16, F5-04/06/07/08 (xem `DEV-147.md` Đợt 5, `FE-74.md`).
- **3 mặc định tôi tự chọn** (L5-03, L5-06, L5-07) có đổi không.
- Sau đó mới tới **Đợt 6** (Vật tư tiêu hao + NCC/Hợp đồng) của DEV-147, cần user cho phép.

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

## Bổ sung 2026-12-04 (DEV-131) — font giấy
User chốt: nhúng **Tinos** (OFL) cho PDF, cỡ chữ **14** (PDF dùng pt, bản xem trước web dùng 14px). Đầu giấy (quốc hiệu…) cỡ 13 vì ở 14 chữ "NAM" rớt dòng — Claude tự chọn, sửa được. Font ở `backend/src/assets/fonts/Tinos/`. MANUAL (không có mẫu giấy) vẫn Roboto.

## Nguyên tắc dữ liệu
Chỉ thêm trường vào `meta`, không xoá trường cũ (`items[].unitPrice`, `totalAmount`, `inspectionResult`, `items[].description` đang được dashboard và Excel dùng). Bản ghi cũ thiếu trường mới thì PDF in dòng chấm để điền tay.

## Bổ sung 2026-12-06 (DEV-134/FE-54) — người kiểm tra mặc định + địa điểm tự điền
User gửi ảnh biên bản KHTH, bảo: câu "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra…" là **mặc định, lưu luôn**; tên phòng **tự lấy từ giấy đề xuất**, khỏi nhập tay.
Quyết định của user (hỏi lại 2026-12-06): áp dụng cho **biên bản mới + nút "Điền hàng loạt"**, ghi vào dữ liệu (không tự in cho biên bản cũ còn trống).
- Người mặc định là hằng số cố định `DEFAULT_REPORT_INSPECTOR` (frontend `documentMeta.ts`), không phải người đăng nhập; sửa/xoá được trước khi lưu. Nút "Thêm tôi" giữ nguyên (không đoán Ông/Bà).
- Địa điểm = tên viết tắt khoa của giấy đề xuất, chữ Phòng/Khoa đầu câu viết thường: "Phòng TCKT" → "phòng TCKT".

## Bổ sung 2026-12-06 (đối chiếu biên bản thật của khoa VLTL-PHCN)
User gửi ảnh biên bản xác nhận tình trạng của khoa VLTL-PHCN, nhờ kiểm tra và sửa cho khớp. Hai chỗ khác với bản web, đã sửa **chỉ cho biên bản** (giấy đề xuất không đổi):
- Dòng ngày: mẫu thật là "…, tại khoa VLTL-PHCN **bao gồm**:" (web cũ in "gồm:") → `buildReportModel` in "bao gồm:".
- Đầu trang: mẫu thật là "PHÒNG KHTH **-** VTTBYT" có khoảng trắng quanh dấu gạch (giấy đề xuất vẫn "PHÒNG KHTH-VTTBYT") → hằng riêng `REPORT_UNIT_HEADER` ở `documentForms.ts`, không đổi `KHTH_UNIT_HEADER`.
Đã khớp sẵn: tiêu đề + phụ đề "Xác nhận tình trạng của thiết bị", ngày "14 tháng 09 năm 2026", địa điểm "khoa VLTL-PHCN", câu "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành…", "Tên thiết bị:", "Kết quả kiểm tra", "Hướng khắc phục", câu "lập thành 2 bản…". Dòng "- Bà … - đại diện khoa …" là người của khoa, nhập tay (không biết tên nên không điền sẵn).

## Bổ sung 2026-12-06 — điền hàng loạt trên DB dev thật
User bảo cập nhật dữ liệu cho TOÀN BỘ biên bản. DB chưa có `shortName` khoa nào nên hỏi lại; user duyệt bảng tên viết tắt (xem DEV-134 §7). Đã đặt 18 `shortName` và điền 251 biên bản (địa điểm + người kiểm tra mặc định). Muốn đổi tên viết tắt sau này: sửa ở trang Khoa/phòng — nhưng biên bản đã điền đã lưu cứng địa điểm cũ (cần "Điền hàng loạt" với tắt "chỉ điền ô trống" nếu muốn ghi đè). Bản sao lưu trước khi ghi ở `D:\mongo-backups\ejson_hospital_documents_2026-12-06T03-00-46`.

## Bổ sung 2026-12-06 (DEV-135/FE-55) — 2 loại biên bản theo khoa
User gửi mẫu biên bản kiểm tra hư hỏng của Phòng Điều dưỡng: có dòng đại diện khoa và "Họ và tên người sử dụng". Quyết định của user: 2 loại biên bản phân theo **khoa của biên bản** (không theo kiểu biên bản).
- Biên bản của khoa/phòng: dòng "- Bà X - đại diện phòng Y" + dòng "Họ và tên người sử dụng" (mặc định = người đại diện). Biên bản của Phòng KHTH-VTTBYT (và CNTT): chỉ người KHTH, không 2 dòng đó.
- Người đại diện lưu theo khoa/phòng (trang Khoa/phòng: danh xưng + họ tên), nhập 1 lần. Khoa chưa nhập thì không có dòng đại diện (không bịa tên).
- **Sửa lại lỗi của tôi ở lượt trước:** mẫu *kiểm tra hư hỏng* in "tại … gồm:", mẫu *xác nhận tình trạng* in "tại … bao gồm:" (2 mẫu thật khác nhau; lượt trước tôi đổi cả hai thành "bao gồm").
- DB dev lúc làm: 0/18 khoa có người đại diện, 15 khoa/phòng cần nhập (trừ KHTH/CNTT/…); script `backend/scripts/fill-report-defaults.ts --apply` thêm vào biên bản cũ sau khi nhập.
- Khối ký (ảnh user 2026-12-06): biên bản của khoa/phòng luôn đủ 2 ô "NGƯỜI SỬ DỤNG" + "NGƯỜI KIỂM TRA" (cả mẫu xác nhận tình trạng); biên bản KHTH giữ khối ký theo từng mẫu cũ.

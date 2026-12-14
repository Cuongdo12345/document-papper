# Bảng kê công nợ nhà cung cấp (DEV-129)

**Trạng thái:** còn hiệu lực (2026-12-03)

## Quyết định của user
- Mục tiêu: Excel chuẩn từ bảng kê gốc (Cường Thịnh), hệ thống nhận bảng kê mới mỗi tháng; phòng KHTH dùng.
- User tự chuyển 9 PDF quét (01–09/2026) sang Excel: `C:\Users\doman\OneDrive\Desktop\excel công no\Bang ke cong no Thang MM-2026.xlsx` (2 sheet: "Bảng kê VPP và sửa chữa", "Bảng kê linh kiện"; cột Ngày CT, Tên phòng, Diễn giải, Đvt, Số lượng, Đơn giá, Thành tiền, Ghi chú; dòng "Tổng cộng ghi trên PDF" + "Chênh lệch").

- ★ Lưu trữ (2026-12-03): KHÔNG thêm bảng mới. Bảng kê = `Document` category `STATEMENT` (dữ liệu trong `meta`), đối chiếu tên phòng = `Department.aliases`. Module Tài liệu chỉnh theo chuẩn: hằng số chung `OPERATIONAL_DOCUMENT_CATEGORIES` để danh sách/dashboard/xuất Excel không lẫn bảng kê. Chi tiết: `docs/development/tasks/DEV-130.md`.

## Bảng đối chiếu tên phòng → khoa (mã `Department.code` DB dev)
**★ 2026-12-05: user xem toàn bộ danh sách tên gọi khác (17 khoa, sau khi chuyển "Điện Cơ" sang KXN - CĐHA) và xác nhận "đã chuẩn"** — mọi tên dưới đây coi là user đã xác nhận. Giữ nguyên cả tên viết sai của nhà cung cấp (sever, YCHT), cặp chỉ khác dấu cách (Xquang/X Quang, HLT1/HL T1), tên có tên người (PGĐ Hùng, Tổ chức (Kim)); CNTT vẫn tính chung KHTH; không đổi cách so tên.
Lịch sử (2026-12-03, ★ = user nói rõ; còn lại Claude gán):
- ★ BNCT → KNTM - LH (Nội tim mạch – Lão học); cùng: Lão, Lão Học, Nội Lão Học, Nội TMLH, Nội tim mạch.
- ★ YHCT → KNTH (Nội tổng hợp); cùng: Nội tổng hợp.
- ★ BNN, Bệnh NN → KNCXK (Nội cơ xương khớp); cùng các cách viết "Nội cơ xương khớp".
- ★ Đông Y → KD (Khoa Dược); cùng: Dược, Dược lẻ, Kho chính, Kho lẻ, HC Dược, Dược Kho chính, Kế toán Dược.
- ★ Máy chủ, server, sever, camera → PKHTH - VTTBYT (CNTT chung với KHTH); cùng: Kế hoạch.
- ★ Thu phí, Thu Phí, Thu Phí Dược, Bảo hiểm, BHYT, BHXH → PTCKT; cùng: Kế toán, TCKT.
- ★ Bảo vệ, Nhà xe, Cổng, Hội trường → PTCHC; cùng: Tổ chức, Tổ chức (Kim), HLT1.
- ★ Ngoại cơ xương khớp → NGTH; cùng: Ngoại tổng hợp.
- ★ Chỉnh hình → NGTH (Ngoại tổng hợp).
- Vật lý, Khám vật lý, Tập vật lý, HC Vật lý → KVLTL - PHCN.
- ★ **Điện Cơ → KXN - CĐHA** (Khoa Xét nghiệm – Chẩn đoán hình ảnh) — user sửa 2026-12-05; trước đó Claude gán nhầm vào KVLTL - PHCN. Đã sửa seed + DB dev + bảng kê T02 (DEV-133 mục 10).
- ★ **Mã (user chốt 2026-12-05):** giấy/biên bản tạo trong Tài liệu dùng mã theo loại giấy tờ (`PR-` giấy đề xuất, `RP-` biên bản); **`BK-` chỉ cho bảng kê công nợ**.
- ★ Linh kiện máy in chỉ gắn vào giấy sạc mực CÙNG PHÒNG (user chọn hướng b, 2026-12-05); phòng không có sạc mực riêng → giấy thay mực giá 0 riêng.
- CCDS, Khám châm cứu → KCC - DS · Khám 1/2/3, Khám, HC Khám, TP Khám → KKBĐK - HSCC · Xét nghiệm, Xquang, X Quang, Siêu âm → KXN - CĐHA · Đào tạo → PĐD-NCKH-CĐT · Điều dưỡng → PĐD · KSNK → KKSNK · Dinh Dưỡng → KDD · PGĐ Hùng, Giám đốc → BANGIAMOC.
- ★ Dòng ghi nhiều phòng (VD "Dược, Thu Phí", "YCHT, Lão, BNN"; 7 dòng / 854): **chia đều thành tiền cho các khoa tương ứng**. Claude chọn chi tiết (chưa hỏi): chia theo khoa KHÁC NHAU sau khi đối chiếu (VD "Chỉnh hình, nhà xe, HL T1" → NGTH + PTCHC, mỗi khoa 1/2); phần lẻ đồng cộng vào khoa đầu; ★ "YCHT" = YHCT (viết nhầm); ★ "Thang máy YHCT" → KNTH; dòng "HLT1, Thu Phí, Dược, Thang máy YHCT" → PTCHC + PTCKT + KD + KNTH, mỗi khoa 1/4 (user xác nhận 2026-12-03).

## Sửa file của user
- 2026-12-03, user nhờ: T05 sheet VPP dòng 86 "Nhông bộ sấy" đơn giá 0, thành tiền `=E86*F86`, ghi chú giá gộp ở H85/H86 → tổng 20.845.000 khớp PDF. Bản gốc trước khi sửa: scratchpad phiên `backup/Bang ke cong no Thang 05-2026.xlsx` (tạm thời).
- T09 dòng 37–38 (giá gộp "Tháo camera") để nguyên cách ghi của user (tổng đã khớp).

## Kết quả đối chiếu (2026-12-03)
- Sau khi sửa T05: 18/18 sheet khớp tổng PDF.
- Với bảng đối chiếu trên: 847/854 dòng khớp 1 khoa + 7 dòng chia nhiều khoa = 854/854. Giấy thay mực trong DB chỉ có T01–T04 (+1 T09); T01 khớp 28/30 lượt đúng ngày.

## Đợt 3 (2026-12-04)
- Đọc file Excel + quy tắc đã xong, chạy thử khô 9 file thật: 18/18 khớp tổng, 854/854 có khoa (`DEV-130.md` mục 16). Claude chọn (user chưa hỏi, sửa được): nhóm "Camera – điện thoại" xét trước "Mạng – điện"; dòng "Sửa…" luôn về Sửa chữa; tên file lệch tiêu đề chỉ cảnh báo.

## Đợt 6 (2026-12-05) — nhập 9 tháng vào DB dev
- User tự nhập T01 trên web (admin), rồi **nhờ Claude chạy script nhập T02→T09** (đổi ý so với lúc đầu chọn tự nhập trên web). Script `backend/scripts/import-supplier-statements.ts`: mặc định chạy thử, `--apply` mới ghi, bỏ qua tháng đã có. Kết quả: 9 bảng kê CONFIRMED, tổng khớp PDF, giấy cũ không đổi. User vẫn nên thử tay trên web. Chi tiết `DEV-130.md` mục 18.
- ★ Dữ liệu cũ trong Documents (278 giấy) là dữ liệu user tự làm; user chọn **cách A** = chỉ đối chiếu (DEV-132), không sửa/xoá. Chi tiết `docs/development/tasks/DEV-132.md`.

## DEV-133 (2026-12-05) — user đổi hướng
- ★ Tách bảng kê ra bảng riêng (đảo quyết định DEV-130 "không bảng mới"); mục đích: đối chiếu giấy ↔ bảng kê cuối tháng.
- ★ Ẩn (không xoá) 278 giấy cũ; tạo giấy đề xuất từ từng dòng bảng kê, KHÔNG gộp; trạng thái Hoàn tất; linh kiện = thay khi sửa chữa → giấy sửa chữa; script chạy thử xuất Excel cho user duyệt trước khi ghi.
- ★ Đối chiếu: trang web (chọn tháng → khoa lệch bao nhiêu) + Excel; ghép từng giấy ↔ từng dòng.
- Kế hoạch + câu hỏi còn mở: `docs/development/tasks/DEV-133.md`.
- ★ User sửa Claude (2026-12-05): dòng bảng kê KHÔNG phải dòng nào cũng thành giấy. VD Khoa Vật lý 06/01: "Mực sạc" = **giấy đề xuất thay mực**; "Drum 35A" = linh kiện thay → nằm trong **biên bản** (xác nhận tình trạng) đi kèm giấy đó. Khớp dữ liệu cũ của user (giấy thay mực + biên bản CONFIRM_STATUS liệt kê Drum/Trục sạc có giá; giấy sửa chữa giá 0 + biên bản CHECK_DAMAGE liệt kê linh kiện có giá) và `documentRules.ts`. DEV-133 mục 4.2 phải sửa theo.

## Đợt 4 (2026-12-04) — API `/api/supplier-statements`
- ★ User chốt: **"Nhớ cho lần sau" làm ngay ở API bảng kê** (PATCH sửa dòng, `rememberAlias`, quyền `SUPPLIER_STATEMENT_UPDATE`), KHÔNG qua API Khoa/Phòng — vì PHONG_VAT_TU_TTB không có `DEPARTMENT_UPDATE`. Chỉ thêm tên gọi khác, vẫn chặn tên đã thuộc khoa khác; không cấp thêm quyền sửa khoa.
- Claude chọn (sửa được): file gốc lưu thành bản ghi `Upload`, trỏ từ `meta.sourceFile` (kế hoạch ghi "dùng đính kèm có sẵn" nhưng `Document` không có trường đính kèm); chọn khoa cho dòng lạ làm SAU khi lưu nháp (sửa dòng), không gửi kèm lúc nhập; huỷ xác nhận = quyền `_UPDATE` + phải là ADMIN.

## DEV-133 đợt 4 (2026-12-05) — đã tạo giấy từ bảng kê trên DB dev
- User "làm đợt 4" sau khi được báo cần duyệt file xem trước v4 → coi là đã duyệt. Đã ẩn 271 giấy cũ + tạo 600 giấy/251 biên bản (Hoàn tất). Mọi giấy tạo ra có `meta.source.task = "DEV-133"` (và dòng bảng kê nguồn); giấy cũ ẩn có danh sách ở `docs/development/tasks/DEV-133-hidden-ids.json`. Gỡ/khôi phục bằng `backend/scripts/generate-documents-from-statements.ts --remove-generated` / `--restore-hidden`.
- Cách làm an toàn đã dùng (nên dùng lại cho lần ghi hàng loạt sau): chép DB sang DB thử → chạy `--apply`, chạy lại, khôi phục, gỡ → xoá DB thử → mới chạy thật kèm sao lưu.
- DEV-133 đợt 5 (2026-12-05): user "làm đợt 5" → đã xoá hẳn 9 bảng kê cũ trong `documents` (sao lưu ngoài repo) và bỏ loại STATEMENT khỏi module Tài liệu. Mã `BK-` giờ sinh bằng `generateSupplierStatementCode`, vẫn dùng Counter `STATEMENT-<khoa>-<năm>` — ĐỪNG đổi key counter này kẻo mã bảng kê mới trùng mã cũ.

## DEV-151 (2026-12-13) — quyết định của user sau rà soát Đợt 4 (DEV-147)
- ★ Đối chiếu **chỉ tính giấy đã duyệt hoặc hoàn tất** (`approved`/`completed`), cả máy gợi ý lẫn ghép tay; giấy chờ duyệt/từ chối/huỷ không vào "Giấy tờ" (giống PDF ở DEV-150).
- ★ **Không chặn** ADMIN sửa tiền/ẩn giấy thuộc bảng kê đã chốt (L4-02): "Chốt đối chiếu" chỉ đóng băng liên kết, số tiền vẫn tính lại theo giấy hiện tại. Không lưu ảnh chụp.
- ★ **Ghi nhật ký** (`UserAudit`, 8 loại `STATEMENT_*`) cho nhập/xác nhận/huỷ xác nhận/xoá nháp/sửa dòng/ghép tay/chốt/huỷ chốt; huỷ xác nhận + huỷ chốt ghi tên + giờ người cũ vào `note`.
- ★ **Chặn nhập đè** bản nháp đã có liên kết đối chiếu (409, nêu số liên kết); muốn làm lại phải xoá nháp rồi nhập lại. Giao diện báo trước và khoá nút lưu.
- Chi tiết: `docs/development/tasks/DEV-151.md`, `docs/frontend/tasks/FE-77.md`.

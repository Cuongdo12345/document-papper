# Bảng kê công nợ nhà cung cấp (DEV-129)

**Trạng thái:** còn hiệu lực (2026-12-03)

## Quyết định của user
- Mục tiêu: Excel chuẩn từ bảng kê gốc (Cường Thịnh), hệ thống nhận bảng kê mới mỗi tháng; phòng KHTH dùng.
- User tự chuyển 9 PDF quét (01–09/2026) sang Excel: `C:\Users\doman\OneDrive\Desktop\excel công no\Bang ke cong no Thang MM-2026.xlsx` (2 sheet: "Bảng kê VPP và sửa chữa", "Bảng kê linh kiện"; cột Ngày CT, Tên phòng, Diễn giải, Đvt, Số lượng, Đơn giá, Thành tiền, Ghi chú; dòng "Tổng cộng ghi trên PDF" + "Chênh lệch").

- ★ Lưu trữ (2026-12-03): KHÔNG thêm bảng mới. Bảng kê = `Document` category `STATEMENT` (dữ liệu trong `meta`), đối chiếu tên phòng = `Department.aliases`. Module Tài liệu chỉnh theo chuẩn: hằng số chung `OPERATIONAL_DOCUMENT_CATEGORIES` để danh sách/dashboard/xuất Excel không lẫn bảng kê. Chi tiết: `docs/development/tasks/DEV-130.md`.

## Bảng đối chiếu tên phòng → khoa (mã `Department.code` DB dev)
User xác nhận 2026-12-03 (★ = user nói rõ; còn lại Claude gán, user chưa phản đối):
- ★ BNCT → KNTM - LH (Nội tim mạch – Lão học); cùng: Lão, Lão Học, Nội Lão Học, Nội TMLH, Nội tim mạch.
- ★ YHCT → KNTH (Nội tổng hợp); cùng: Nội tổng hợp.
- ★ BNN, Bệnh NN → KNCXK (Nội cơ xương khớp); cùng các cách viết "Nội cơ xương khớp".
- ★ Đông Y → KD (Khoa Dược); cùng: Dược, Dược lẻ, Kho chính, Kho lẻ, HC Dược, Dược Kho chính, Kế toán Dược.
- ★ Máy chủ, server, sever, camera → PKHTH - VTTBYT (CNTT chung với KHTH); cùng: Kế hoạch.
- ★ Thu phí, Thu Phí, Thu Phí Dược, Bảo hiểm, BHYT, BHXH → PTCKT; cùng: Kế toán, TCKT.
- ★ Bảo vệ, Nhà xe, Cổng, Hội trường → PTCHC; cùng: Tổ chức, Tổ chức (Kim), HLT1.
- ★ Ngoại cơ xương khớp → NGTH; cùng: Ngoại tổng hợp.
- ★ Chỉnh hình → NGTH (Ngoại tổng hợp).
- Vật lý, Khám vật lý, Tập vật lý, HC Vật lý, Điện Cơ → KVLTL - PHCN.
- CCDS, Khám châm cứu → KCC - DS · Khám 1/2/3, Khám, HC Khám, TP Khám → KKBĐK - HSCC · Xét nghiệm, Xquang, X Quang, Siêu âm → KXN - CĐHA · Đào tạo → PĐD-NCKH-CĐT · Điều dưỡng → PĐD · KSNK → KKSNK · Dinh Dưỡng → KDD · PGĐ Hùng, Giám đốc → BANGIAMOC.
- ★ Dòng ghi nhiều phòng (VD "Dược, Thu Phí", "YCHT, Lão, BNN"; 7 dòng / 854): **chia đều thành tiền cho các khoa tương ứng**. Claude chọn chi tiết (chưa hỏi): chia theo khoa KHÁC NHAU sau khi đối chiếu (VD "Chỉnh hình, nhà xe, HL T1" → NGTH + PTCHC, mỗi khoa 1/2); phần lẻ đồng cộng vào khoa đầu; ★ "YCHT" = YHCT (viết nhầm); ★ "Thang máy YHCT" → KNTH; dòng "HLT1, Thu Phí, Dược, Thang máy YHCT" → PTCHC + PTCKT + KD + KNTH, mỗi khoa 1/4 (user xác nhận 2026-12-03).

## Sửa file của user
- 2026-12-03, user nhờ: T05 sheet VPP dòng 86 "Nhông bộ sấy" đơn giá 0, thành tiền `=E86*F86`, ghi chú giá gộp ở H85/H86 → tổng 20.845.000 khớp PDF. Bản gốc trước khi sửa: scratchpad phiên `backup/Bang ke cong no Thang 05-2026.xlsx` (tạm thời).
- T09 dòng 37–38 (giá gộp "Tháo camera") để nguyên cách ghi của user (tổng đã khớp).

## Kết quả đối chiếu (2026-12-03)
- Sau khi sửa T05: 18/18 sheet khớp tổng PDF.
- Với bảng đối chiếu trên: 847/854 dòng khớp 1 khoa + 7 dòng chia nhiều khoa = 854/854. Giấy thay mực trong DB chỉ có T01–T04 (+1 T09); T01 khớp 28/30 lượt đúng ngày.

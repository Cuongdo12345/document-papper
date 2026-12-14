# Dashboard học từ vex.visurel.com (FE-60, 2026-12-09)

- User đưa link https://vex.visurel.com/ (template admin Angular) và nói "áp dụng UI/UX nào khác của trang này vào dashboard".
- Trang là SPA, fetch thường không thấy nội dung → render bằng Playwright rồi chụp màn hình.
- Đã lấy: thẻ chào + số việc chờ, đường xu hướng tràn mép dưới thẻ KPI, đầu panel có đường kẻ chân, khối hiện dần so le.
- Cố ý không lấy: tông tím, mũi tên xanh/đỏ (xu hướng của dự án giữ trung tính từ FE-58 GĐ3), header mờ kính (Header không dính khi cuộn).
- FE-66 (2026-12-10): user hỏi lấy MÀU của Vex không → đo màu thật (indigo #4F46E5, sidebar #111827 = bảng Tailwind mặc định), khuyên giữ teal. User chọn lấy 3 điểm nhỏ: cam cho biểu đồ, ô icon tròn nền nhạt, thẻ chào nền đậm. Màu chủ đạo KHÔNG đổi. Chi tiết docs/frontend/tasks/FE-66.md
- Chi tiết: docs/frontend/tasks/FE-60.md

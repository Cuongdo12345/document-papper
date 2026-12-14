# Quy tắc tài khoản ADMIN và đổi role (user chốt 2026-12-13, DEV-148)

- Luôn còn ít nhất 1 ADMIN: không ai hạ/đổi role của ADMIN, không tự đổi role mình, không tự vô hiệu hoá mình. Tài khoản ADMIN chỉ chính nó sửa được (người khác → 400).
- Form Sửa user ĐƯỢC đổi role qua `PUT /users/:id`, nhưng khi role thật sự đổi phải có quyền `USER_ASSIGN_ROLE` (ADMIN qua).
- Quyền của role ADMIN KHÔNG bất biến (có thể gỡ bớt quyền qua `assign-permissions`). Hệ quả đã biết: gỡ quyền → giao diện ADMIN 403/trống (frontend không bypass theo `isSystemRole`, backend vẫn cho ADMIN qua). Cứu bằng API/DB.
- Bật 2FA cho ADMIN: user tự làm, đừng nhắc lại.
Nguồn: `docs/development/tasks/DEV-148.md`.

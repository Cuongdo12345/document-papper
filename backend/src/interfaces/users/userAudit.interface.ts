import type mongoose from "mongoose";
import type { Document } from "mongoose";

export interface IUserAudit extends Document {
  user?: mongoose.Types.ObjectId;
  action:
    | "CREATE"
    | "UPDATE"
    | "DISABLE"
    | "RESTORE"
    | "LOGIN"
    | "LOGOUT"
    | "RESET_PASSWORD"
    | "CHANGE_PASSWORD"
    | "FORGOT_PASSWORD"
    | "AUDIT_DASHBOARD_VIEW"
    | "ADMIN_BYPASS"
    | "VIEW_DETAIL"
    | "DELETE"
    // Đã có trong enum của model từ trước nhưng thiếu ở đây — mongoose 9.10
    // (DEV-099) kiểm tra kiểu filter/create chặt hơn nên lộ ra lệch.
    | "REGISTER"
    | "ASSIGN_ROLE"
    // Roadmap C1 (Xác thực 2 lớp qua email OTP, DEV-068, 2026-09-19).
    | "ENABLE_2FA"
    | "DISABLE_2FA"
    | "RESET_2FA"
    // Roadmap C2 (Quản lý phiên đăng nhập, DEV-069, 2026-09-19).
    | "REVOKE_SESSION"
    // DEV-145 (2026-12-11) — thư viện chữ ký khoa/phòng.
    | "SIGNATURE_UPLOAD"
    | "SIGNATURE_UPDATE"
    | "SIGNATURE_DELETE"
    | "SIGNATURE_ATTACH"
    // DEV-151 (2026-12-13) — bảng kê công nợ + đối chiếu (L4-03).
    | "STATEMENT_IMPORT"
    | "STATEMENT_CONFIRM"
    | "STATEMENT_UNCONFIRM"
    | "STATEMENT_DELETE"
    | "STATEMENT_LINE_UPDATE"
    | "STATEMENT_RECONCILE_UPDATE"
    | "STATEMENT_RECONCILE_LOCK"
    | "STATEMENT_RECONCILE_UNLOCK";
  performedBy?: mongoose.Types.ObjectId;
  note?: string;
  createdAt: Date;
}

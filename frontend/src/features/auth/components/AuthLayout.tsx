import type { ReactNode } from "react";
import { Building2, CheckCircle2, FileText, Stethoscope } from "lucide-react";

/** Ba ý chính hiện ở panel thương hiệu (chỉ trang trí — mô tả đúng phạm vi hệ thống). */
const HIGHLIGHTS = [
  { icon: FileText, text: "Đề xuất, báo cáo và phê duyệt quy trình tập trung" },
  { icon: Stethoscope, text: "Tài sản, thiết bị y tế và vật tư tiêu hao" },
  { icon: CheckCircle2, text: "Phân quyền theo vai trò, có nhật ký thao tác" },
];

/**
 * Layout dùng chung cho MỌI trang auth (Login/ForgotPassword/ResetPassword) —
 * split layout "Modern Healthcare Enterprise" (FE-01 Mục 37/38): panel
 * branding bên trái (ẩn trên mobile) + panel nội dung bên phải. Tách ra từ
 * `LoginPage.tsx` (nơi duy nhất từng có layout này) — `ForgotPasswordPage`/
 * `ResetPasswordPage` trước đây dùng layout RIÊNG, đơn giản hơn hẳn, gây
 * khoảng trắng lớn bao quanh 1 form nhỏ giữa màn hình trống nên dùng chung
 * layout này.
 *
 * [FE-58 GĐ6] Làm mới theo giao diện teal: panel trái chuyển từ nền teal phẳng sang
 * dải màu từ nền sidebar tối sang teal (cùng họ màu với sidebar trong app), logo dạng ô bo tròn
 * giống sidebar; form đặt trong thẻ nổi trên nền xám nhạt. Mobile: tiêu đề thương hiệu gọn phía trên thẻ.
 * Chữ panel trái dùng `text-sidebar-foreground` (luôn sáng trên nền tối) — KHÔNG dùng `text-primary-foreground`: ở chế độ tối
 * token đó là màu đậm (vì `--primary` sáng) nên chữ chìm vào nền (lỗi user báo 2026-12-08).
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Branding panel — ẩn trên mobile, chỉ hiển thị ở desktop. */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-sidebar via-sidebar to-primary p-10 text-sidebar-foreground dark:to-primary/60 lg:flex">
        <div className="absolute inset-0 opacity-[0.07]" aria-hidden="true">
          <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
            <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="currentColor" strokeWidth="1" />
            </pattern>
            <rect width="100%" height="100%" fill="url(#grid)" />
          </svg>
        </div>

        <div className="relative flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Building2 className="size-5" aria-hidden="true" />
          </span>
          <span className="text-lg font-semibold">Document Papper</span>
        </div>

        <div className="relative space-y-6">
          <div className="space-y-3">
            <h2 className="text-3xl font-semibold leading-tight">
              Hệ thống quản lý
              <br />
              tài liệu &amp; tài sản y tế
            </h2>
            <p className="max-w-md text-sm text-sidebar-foreground/80">
              Dành cho đội ngũ vận hành nội bộ bệnh viện: mọi hồ sơ, thiết bị và báo cáo ở một nơi, an toàn và dễ tra cứu.
            </p>
          </div>
          <ul className="space-y-3">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-sidebar-foreground/90">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white/10">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-sidebar-foreground/60">© {new Date().getFullYear()} Document Papper</p>
      </div>

      {/* Content panel */}
      <div className="flex flex-col items-center justify-center bg-muted/40 p-4 sm:p-10">
        <div className="w-full max-w-md space-y-5">
          <div className="flex items-center gap-2.5 lg:hidden">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Building2 className="size-4" aria-hidden="true" />
            </span>
            <span className="font-semibold text-foreground">Document Papper</span>
          </div>

          <div className="space-y-6 rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">{children}</div>
        </div>
      </div>
    </div>
  );
}

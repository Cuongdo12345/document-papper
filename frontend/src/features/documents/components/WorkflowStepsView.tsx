import { Check, CheckCircle2, XCircle, CircleDashed } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkflowInstance, WorkflowStepStatus } from "@/types/workflow.types";

const STEP_ICON: Record<WorkflowStepStatus, typeof CheckCircle2> = {
  approved: CheckCircle2,
  rejected: XCircle,
  cancelled: XCircle,
  pending: CircleDashed,
};
const STEP_COLOR: Record<WorkflowStepStatus, string> = {
  approved: "text-success",
  rejected: "text-destructive",
  cancelled: "text-muted-foreground",
  pending: "text-muted-foreground",
};

/**
 * [FE-61] Thanh tiến trình gọn (nằm ở thẻ tóm tắt đầu trang): mỗi bước 1 chấm tròn nối nhau bằng đường kẻ — ✓ đã duyệt,
 * ✕ từ chối/huỷ, vòng nhịp nhẹ ở bước đang chờ. Người xem biết ngay "đang ở bước mấy / còn mấy bước" mà không phải cuộn xuống.
 * Chi tiết từng bước (người duyệt, ghi chú, giờ) vẫn ở `WorkflowStepsView` bên dưới.
 */
export function WorkflowStepper({ workflow }: { workflow: WorkflowInstance }) {
  return (
    <ol className="flex w-full items-start" aria-label="Tiến trình duyệt">
      {workflow.steps.map((step, i) => {
        const isCurrent = i === workflow.currentStep && workflow.status === "pending";
        const done = step.status === "approved";
        const failed = step.status === "rejected" || step.status === "cancelled";
        const last = i === workflow.steps.length - 1;
        return (
          <li key={i} className={cn("flex min-w-0 items-start", !last && "flex-1")} aria-current={isCurrent ? "step" : undefined}>
            <div className="flex w-20 shrink-0 flex-col items-center gap-1.5 text-center sm:w-28">
              <span
                className={cn(
                  "relative flex size-7 items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors",
                  done && "border-success bg-success text-white",
                  failed && "border-destructive bg-destructive text-white",
                  isCurrent && "border-primary bg-primary/10 text-primary",
                  !done && !failed && !isCurrent && "border-border bg-background text-muted-foreground",
                )}
              >
                {isCurrent && <span aria-hidden="true" className="absolute inset-0 rounded-full bg-primary/30 motion-safe:animate-ping" />}
                <span className="relative">{done ? <Check className="size-4" aria-hidden="true" /> : failed ? <XCircle className="size-4" aria-hidden="true" /> : i + 1}</span>
              </span>
              <span className={cn("line-clamp-2 text-xs leading-tight", isCurrent ? "font-semibold text-foreground" : "text-muted-foreground")}>{step.name}</span>
              <span className="sr-only">{done ? "Đã duyệt" : failed ? "Bị từ chối hoặc huỷ" : isCurrent ? "Đang chờ" : "Chưa tới lượt"}</span>
            </div>
            {!last && <span aria-hidden="true" className={cn("mt-3.5 h-0.5 min-w-4 flex-1 rounded-full", done ? "bg-success" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Hiển thị READ-ONLY từng bước của `WorkflowInstance` — KHÔNG có action
 * Duyệt/Từ chối/Huỷ/Hoàn tất ở đây (nút nằm ở khung "Cần bạn xử lý" của trang chi tiết).
 * [FE-61] Dạng dòng thời gian: đường dọc nối các biểu tượng, vai trò thành nhãn nhỏ, bước đang chờ nổi nền teal nhạt.
 */
export function WorkflowStepsView({ workflow }: { workflow: WorkflowInstance }) {
  return (
    <ol className="relative space-y-3">
      {workflow.steps.map((step, i) => {
        const Icon = STEP_ICON[step.status];
        const isCurrent = i === workflow.currentStep && workflow.status === "pending";
        const approver = typeof step.approvedBy === "object" ? step.approvedBy?.fullName : undefined;
        const last = i === workflow.steps.length - 1;
        return (
          <li key={i} className="relative flex items-start gap-3">
            {!last && <span aria-hidden="true" className="absolute top-8 -bottom-3 left-4.5 w-px bg-border" />}
            <span className="relative z-1 flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-card">
              <Icon className={cn("size-5", STEP_COLOR[step.status])} aria-hidden="true" />
            </span>
            <div
              className={cn(
                "min-w-0 flex-1 rounded-lg border border-border px-3 py-2.5 transition-colors",
                isCurrent ? "border-primary/40 bg-primary/5" : "hover:bg-accent/30",
              )}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="text-sm font-medium text-foreground">
                  Bước {step.stepOrder + 1}: {step.name}
                </p>
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{step.role}</span>
                {step.sameDepartment && (
                  <span
                    className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                    title="Chỉ người cùng khoa/phòng với tài liệu mới duyệt được (ADMIN duyệt thay)"
                  >
                    cùng khoa
                  </span>
                )}
                {isCurrent && (
                  <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Đang chờ</span>
                )}
              </div>
              {approver && <p className="mt-1 text-xs text-muted-foreground">Người duyệt: {approver}</p>}
              {step.comment && <p className="mt-0.5 rounded-md bg-muted/60 px-2 py-1 text-xs text-foreground">“{step.comment}”</p>}
              {step.approvedAt && <p className="mt-0.5 text-xs text-muted-foreground">{new Date(step.approvedAt).toLocaleString("vi-VN")}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

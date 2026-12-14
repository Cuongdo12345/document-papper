import type { NotificationItem } from "@/types/notification.types";

/**
 * CHỈ trả link cho `resourceType` có trang chi tiết THẬT SỰ tồn tại ở FE
 * hiện tại — xác nhận qua `routes/index.tsx`:
 *   - `Document` → `/app/documents/:id` (có).
 *   - `Asset` → `/app/assets/:id` (đường dẫn cũ, tự chuyển tới `/app/it-assets/:id` hoặc `/app/medical-assets/:id`).
 *   - `SoftwareLicense` → `/app/software-licenses/:id` (FE-43).
 *   - `ConsumableItem` → `/app/inventory/:id`, `Contract` → `/app/contracts/:id` (DEV-154/FE-80).
 *   - `WorkflowInstance` → resourceId là ID của WorkflowInstance (xem
 *     `workflow.service.ts`), KHÔNG PHẢI Document — FE chưa có route
 *     `/app/workflows/:id` nên trỏ về danh sách `/app/workflows/pending` (DEV-154/FE-80).
 *   - `ImportHistory` → chưa có trang nào (Upload/Excel UI chưa làm) → `null`: UI hiện thông báo KHÔNG
 *     bấm được thay vì dẫn tới route 404 (không tự bịa link khi chưa chắc có trang đích thật).
 */
export function resolveNotificationLink(n: Pick<NotificationItem, "resourceType" | "resourceId">): string | null {
  if (!n.resourceType || !n.resourceId) return null;

  switch (n.resourceType) {
    case "Document":
      return `/app/documents/${n.resourceId}`;
    case "Asset":
      // FE-42: `/app/assets/:id` là đường dẫn CŨ — `LegacyAssetsRedirect` hỏi backend loại tài sản rồi chuyển tới trang
      // chi tiết đúng module (CNTT / y tế). Cách này đúng cho cả thông báo cũ đã lưu.
      return `/app/assets/${n.resourceId}`;
    case "SoftwareLicense":
      return `/app/software-licenses/${n.resourceId}`;
    // DEV-154/FE-80 (F7-01): 85/175 thông báo ở DB dev trước đây không bấm được vì 3 loại sau chưa có link.
    case "ConsumableItem":
      return `/app/inventory/${n.resourceId}`;
    case "Contract":
      return `/app/contracts/${n.resourceId}`;
    case "WorkflowInstance":
      // Chưa có trang chi tiết theo id quy trình → về hộp thư chờ duyệt (nơi xử lý việc được giao/nhắc).
      return "/app/workflows/pending";
    default:
      return null;
  }
}

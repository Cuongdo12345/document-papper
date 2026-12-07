import { useQuery } from "@tanstack/react-query";
import { getPendingApprovals } from "@/api/workflow.api";

/**
 * [FE-58] Số tài liệu đang chờ user duyệt — hiện thành số đếm trên mục "Duyệt tài liệu" ở Sidebar.
 * Dùng LẠI endpoint hộp thư chờ duyệt (`GET /workflows/pending`, backend tự lọc theo role) với `limit:1`
 * chỉ để đọc `pagination.total`, không kéo cả danh sách. Query key nằm dưới `["workflows","pending"]`
 * nên duyệt/từ chối xong (đang invalidate prefix này) số đếm tự cập nhật.
 * `enabled` do nơi gọi truyền (chỉ bật khi user có quyền WORKFLOW_VIEW — cùng điều kiện hiện mục menu).
 */
export function usePendingApprovalCount(enabled: boolean) {
  return useQuery({
    queryKey: ["workflows", "pending", "count"] as const,
    enabled,
    queryFn: async () => {
      const response = await getPendingApprovals({ page: 1, limit: 1 });
      return response.data.pagination.total;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

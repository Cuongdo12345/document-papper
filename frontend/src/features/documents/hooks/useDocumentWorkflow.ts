import { useQuery } from "@tanstack/react-query";
import { getWorkflowByDocument } from "@/api/workflow.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import { parseApiError } from "@/utils/parseApiError";
import type { WorkflowInstance } from "@/types/workflow.types";

/**
 * `GET /workflows/document/:documentId` — từ DEV-154 (L7-06) document chưa từng
 * submit trả 200 với `data: null` (trước đây 404 "chưa được submit workflow nào",
 * chiếm 97% lỗi ở số liệu hiệu năng). Hook expose `notSubmitted` riêng để
 * component phân biệt "chưa submit" (hiển thị nút Submit) với lỗi thật
 * (hiển thị ErrorState+retry). Vẫn coi 404 là "chưa submit" để chạy đúng nếu
 * gặp backend cũ chưa nâng cấp.
 */
export function useDocumentWorkflow(documentId: string | undefined) {
  const query = useQuery({
    queryKey: ["workflows", "byDocument", documentId] as const,
    queryFn: async () => {
      const response = await getWorkflowByDocument(documentId!);
      return unwrapResponse<WorkflowInstance | null>(response).data ?? null;
    },
    enabled: !!documentId,
    retry: false,
  });

  const status = query.error ? parseApiError(query.error).status : undefined;
  const notSubmitted = status === 404 || (query.isSuccess && query.data === null);

  return { ...query, notSubmitted };
}

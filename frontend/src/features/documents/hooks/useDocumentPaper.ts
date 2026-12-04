import { useQuery } from "@tanstack/react-query";
import { getDocumentPaper } from "@/api/documents.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import type { PaperModel } from "@/types/document.types";

/**
 * [DEV-126/FE-49] Bản giấy theo mẫu giấy của bệnh viện. `updatedAt` nằm trong khoá để bản xem trước
 * tự tải lại sau khi sửa tài liệu (không phụ thuộc việc nhớ invalidate ở từng nơi sửa).
 */
export function useDocumentPaper(id: string | undefined, updatedAt: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["documents", "paper", id, updatedAt] as const,
    queryFn: async () => {
      const response = await getDocumentPaper(id!);
      return unwrapResponse<{ paper: PaperModel | null }>(response).data.paper;
    },
    enabled: !!id && enabled,
  });
}

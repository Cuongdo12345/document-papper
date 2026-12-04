import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createDocument } from "@/api/documents.api";
import type { CreateDocumentRequest } from "@/types/document.types";

/** Mutation gắn với form (`DocumentCreatePage`) — KHÔNG tự toast lỗi ở đây, component đọc `mutation.error` qua `parseApiError()`. */
export function useCreateDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: CreateDocumentRequest) => createDocument(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents", "list"] });
      // DEV-127/FE-50: lập biên bản làm đổi danh sách "Biên bản liên quan" của giấy đề xuất (và nút "Lập biên bản").
      queryClient.invalidateQueries({ queryKey: ["documents", "reports"] });
    },
  });
}

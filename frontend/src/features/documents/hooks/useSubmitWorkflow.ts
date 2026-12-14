import { useMutation, useQueryClient } from "@tanstack/react-query";
import { submitWorkflow } from "@/api/workflow.api";
import { toast } from "@/stores/toastStore";
import { parseApiError } from "@/utils/parseApiError";
import type { SubmitWorkflowRequest } from "@/types/workflow.types";

/** Quick action (chọn template trong modal nhỏ + xác nhận) — toast trong hook. */
export function useSubmitWorkflow() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: SubmitWorkflowRequest) => submitWorkflow(body),
    onSuccess: (_data, variables) => {
      toast.success("Đã submit vào workflow");
      queryClient.invalidateQueries({ queryKey: ["documents", "detail", variables.documentId] });
      queryClient.invalidateQueries({ queryKey: ["workflows", "byDocument", variables.documentId] });
      queryClient.invalidateQueries({ queryKey: ["documents", "list"] });
      // [DEV-142/FE-65] Gửi duyệt giấy đề xuất cũng tự gửi các biên bản của nó → làm mới nhãn trạng thái ở tab "Biên bản" và quy trình của biên bản.
      queryClient.invalidateQueries({ queryKey: ["documents", "reports"] });
      queryClient.invalidateQueries({ queryKey: ["workflows", "byDocument"] });
    },
    onError: (error) => {
      toast.error(parseApiError(error).message);
    },
  });
}

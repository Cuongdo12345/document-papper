import { useMutation, useQueryClient } from "@tanstack/react-query";
import { bulkFillReports } from "@/api/documents.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import type { BulkFillReportsRequest, BulkFillReportsResult } from "@/types/document.types";

/** [DEV-126/FE-49] Điền hàng loạt thông tin biên bản. Không tự toast: modal đọc kết quả để hiện chi tiết từng biên bản. */
export function useBulkFillReports() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: BulkFillReportsRequest) => unwrapResponse<BulkFillReportsResult>(await bulkFillReports(body)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
}

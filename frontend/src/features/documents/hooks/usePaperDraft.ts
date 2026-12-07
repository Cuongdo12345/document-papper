import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getPaperDraft } from "@/api/documents.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import type { PaperDraftRequest, PaperDraftResult } from "@/types/document.types";

/**
 * [DEV-139/FE-56] Bản giấy của giấy CHƯA LƯU + nhắc loại giấy (`POST /documents/paper-draft`, không ghi DB).
 * `request` null = chưa đủ dữ liệu (chưa chọn khoa). Giữ bản trước khi đang tải bản mới để tờ giấy không nháy.
 * Nơi gọi nên làm trễ (debounce) `request` khi người dùng đang gõ.
 */
export function usePaperDraft(request: PaperDraftRequest | null) {
  return useQuery({
    queryKey: ["documents", "paper-draft", request] as const,
    queryFn: async () => unwrapResponse<PaperDraftResult>(await getPaperDraft(request!)).data,
    enabled: !!request,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: false,
  });
}

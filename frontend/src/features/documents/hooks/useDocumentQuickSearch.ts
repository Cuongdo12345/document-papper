import { useQuery } from "@tanstack/react-query";
import { getDocuments } from "@/api/documents.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import type { Document } from "@/types/document.types";

export const QUICK_SEARCH_MIN_LENGTH = 2;
export const QUICK_SEARCH_DOCUMENT_LIMIT = 6;

/**
 * [FE-58] Ô tìm nhanh (Ctrl K) — gợi ý tài liệu theo từ khoá. Dùng LẠI `GET /documents?keyword=` (cùng quyền
 * DOCUMENT_VIEW + phạm vi khoa/phòng như trang Tài liệu; backend vẫn là nơi quyết định user thấy được gì).
 * Chỉ chạy khi `enabled` (user có quyền xem tài liệu) và từ khoá đủ dài; query key tách khỏi `["documents","list"]`.
 */
export function useDocumentQuickSearch(keyword: string, enabled: boolean) {
  const trimmed = keyword.trim();
  return useQuery({
    queryKey: ["documents", "quick-search", trimmed] as const,
    enabled: enabled && trimmed.length >= QUICK_SEARCH_MIN_LENGTH,
    queryFn: async () => {
      const response = await getDocuments({ keyword: trimmed, page: 1, limit: QUICK_SEARCH_DOCUMENT_LIMIT, sortBy: "updatedAt", order: "desc" });
      return unwrapResponse<Document[]>(response);
    },
    staleTime: 15_000,
  });
}

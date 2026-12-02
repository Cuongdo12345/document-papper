import { useQuery } from "@tanstack/react-query";
import { getDataFlowDoc } from "@/api/systemDesign.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import type { DataFlowDoc } from "@/types/systemDesign.types";

/**
 * DEV-124 — tài liệu luồng dữ liệu cho tab "Luồng dữ liệu". Chỉ fetch khi tab
 * được mở (`enabled`), để người chỉ xem sơ đồ cấu trúc không tải thêm ~30KB.
 * `staleTime` giống `useSystemDesign`: tài liệu ít đổi trong một phiên.
 */
export function useDataFlowDoc(enabled: boolean) {
  return useQuery({
    queryKey: ["system-design", "data-flows"] as const,
    queryFn: async () => {
      const response = await getDataFlowDoc();
      return unwrapResponse<DataFlowDoc>(response).data;
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}

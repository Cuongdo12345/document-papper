import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getStatementReconciliation,
  lockStatementReconciliation,
  unlockStatementReconciliation,
  updateStatementReconciliationMatches,
} from "@/api/supplierStatement.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { ReconcileMatchInput, StatementReconciliation } from "@/types/supplierStatement.types";

/** FE-53 (DEV-133 đợt 6) — query + mutation đối chiếu bảng kê ↔ giấy tờ. Cùng gốc khoá "supplier-statements" với FE-52. */
const KEY = "supplier-statements";
const reconciliationKey = (id: string, windowDays: number) => [KEY, "reconciliation", id, windowDays] as const;

export function useStatementReconciliation(id: string | undefined, windowDays: number) {
  return useQuery({
    queryKey: reconciliationKey(id ?? "", windowDays),
    queryFn: async () => unwrapResponse<StatementReconciliation>(await getStatementReconciliation(id!, windowDays)).data,
    enabled: !!id,
    placeholderData: (prev) => prev,
  });
}

/** Mutation đối chiếu đều trả kết quả mới → ghi thẳng vào cache, rồi tải lại các khoá khác của bảng kê này. */
function useApplyResult(id: string, windowDays: number) {
  const queryClient = useQueryClient();
  return (data: StatementReconciliation) => {
    // Huỷ chốt luôn trả kết quả theo cửa sổ mặc định → chỉ ghi cache khi đúng cửa sổ đang xem, còn lại tải lại.
    const sameWindow = data.windowDays === windowDays;
    if (sameWindow) queryClient.setQueryData(reconciliationKey(id, windowDays), data);
    queryClient.invalidateQueries({
      queryKey: [KEY, "reconciliation", id],
      predicate: (q) => !sameWindow || q.queryKey[3] !== windowDays,
    });
    queryClient.invalidateQueries({ queryKey: [KEY, "list"] });
    queryClient.invalidateQueries({ queryKey: [KEY, "detail", id] });
  };
}

export function useUpdateReconciliationMatches(id: string, windowDays: number) {
  const apply = useApplyResult(id, windowDays);
  return useMutation({
    mutationFn: async (matches: ReconcileMatchInput[]) =>
      (await updateStatementReconciliationMatches(id, matches, windowDays)).data.data,
    onSuccess: (data) => {
      toast.success("Đã lưu cặp ghép");
      apply(data);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

export function useLockReconciliation(id: string, windowDays: number) {
  const apply = useApplyResult(id, windowDays);
  return useMutation({
    mutationFn: async () => (await lockStatementReconciliation(id, windowDays)).data.data,
    onSuccess: (data) => {
      toast.success("Đã chốt đối chiếu tháng");
      apply(data);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

export function useUnlockReconciliation(id: string, windowDays: number) {
  const apply = useApplyResult(id, windowDays);
  return useMutation({
    mutationFn: async () => (await unlockStatementReconciliation(id)).data.data,
    onSuccess: (data) => {
      toast.success("Đã huỷ chốt đối chiếu");
      apply(data);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

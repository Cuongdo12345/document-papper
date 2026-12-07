import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  confirmSupplierStatement,
  deleteSupplierStatement,
  getSupplierStatement,
  getSupplierStatements,
  importSupplierStatement,
  previewSupplierStatement,
  unconfirmSupplierStatement,
  updateSupplierStatementLine,
} from "@/api/supplierStatement.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type {
  GetStatementDetailParams,
  GetStatementsParams,
  StatementDetail,
  StatementSummary,
  UpdateStatementLineRequest,
} from "@/types/supplierStatement.types";

/** FE-52 — query + mutation của bảng kê công nợ (DEV-130). */
const KEY = "supplier-statements";

function invalidateStatements(queryClient: QueryClient, id?: string) {
  queryClient.invalidateQueries({ queryKey: [KEY, "list"] });
  if (id) queryClient.invalidateQueries({ queryKey: [KEY, "detail", id] });
}

export function useSupplierStatements(params: GetStatementsParams) {
  return useQuery({
    queryKey: [KEY, "list", params] as const,
    queryFn: async () => unwrapResponse<StatementSummary[]>(await getSupplierStatements(params)).data,
    placeholderData: (prev) => prev,
  });
}

export function useSupplierStatement(id: string | undefined, params: GetStatementDetailParams = {}) {
  return useQuery({
    queryKey: [KEY, "detail", id, params] as const,
    queryFn: async () => unwrapResponse<StatementDetail>(await getSupplierStatement(id!, params)).data,
    enabled: !!id,
    placeholderData: (prev) => prev,
  });
}

/** Xem trước không ghi DB; lỗi hiển thị tại chỗ (không toast) để người dùng sửa file. */
export function usePreviewSupplierStatement() {
  return useMutation({
    mutationFn: async ({ file, vendorId }: { file: File; vendorId?: string }) =>
      (await previewSupplierStatement(file, vendorId)).data.data,
  });
}

export function useImportSupplierStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, vendorId }: { file: File; vendorId: string }) =>
      (await importSupplierStatement(file, vendorId)).data.data,
    onSuccess: (data) => {
      toast.success(data.replaced ? "Đã ghi đè bản nháp bảng kê tháng này" : "Đã lưu nháp bảng kê");
      invalidateStatements(queryClient, data.id);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

export function useConfirmSupplierStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await confirmSupplierStatement(id)).data.data,
    onSuccess: (data) => {
      toast.success("Đã xác nhận bảng kê");
      invalidateStatements(queryClient, data.id);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

export function useUnconfirmSupplierStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await unconfirmSupplierStatement(id)).data.data,
    onSuccess: (data) => {
      toast.success("Đã huỷ xác nhận, bảng kê trở về bản nháp");
      invalidateStatements(queryClient, data.id);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

export function useDeleteSupplierStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await deleteSupplierStatement(id)).data.data,
    onSuccess: () => {
      toast.success("Đã xoá bản nháp bảng kê");
      invalidateStatements(queryClient);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

export function useUpdateSupplierStatementLine(statementId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ rowKey, body }: { rowKey: string; body: UpdateStatementLineRequest }) =>
      (await updateSupplierStatementLine(statementId, rowKey, body)).data.data,
    onSuccess: (data) => {
      if (data.rememberedAliases.length) {
        const extra = data.autoAssignedRowKeys.length ? `; tự gán thêm ${data.autoAssignedRowKeys.length} dòng cùng tên` : "";
        toast.success(`Đã nhớ tên "${data.rememberedAliases.join(", ")}" cho khoa${extra}`);
      } else {
        toast.success("Đã lưu dòng");
      }
      // Khoa vừa có thêm tên gọi khác → danh sách khoa (form Khoa/Phòng) cũng phải tải lại.
      if (data.rememberedAliases.length) queryClient.invalidateQueries({ queryKey: ["departments"] });
      invalidateStatements(queryClient, statementId);
    },
    onError: (error) => toast.error(parseApiError(error).message),
  });
}

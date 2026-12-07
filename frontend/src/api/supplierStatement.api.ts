import type { AxiosResponse } from "axios";
import { axiosInstance } from "@/api/axios";
import type {
  GetStatementDetailParams,
  GetStatementsParams,
  ReconcileMatchInput,
  StatementDetail,
  StatementReconciliation,
  StatementPreview,
  StatementSummary,
  UpdateStatementLineRequest,
  UpdateStatementLineResult,
} from "@/types/supplierStatement.types";

/**
 * FE-52 (DEV-130 đợt 5) — API bảng kê công nợ, mount `/api/supplier-statements`
 * (`backend/src/routes/documents/supplierStatement.routes.ts`). Envelope `{message, data}`.
 */
type Envelope<T> = AxiosResponse<{ message: string; data: T }>;

function statementForm(file: File, vendorId?: string): FormData {
  const formData = new FormData();
  formData.append("file", file);
  if (vendorId) formData.append("vendorId", vendorId);
  return formData;
}

/** Xem trước — KHÔNG ghi DB. */
export function previewSupplierStatement(file: File, vendorId?: string): Promise<Envelope<StatementPreview>> {
  return axiosInstance.post("/supplier-statements/import/preview", statementForm(file, vendorId), {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 60_000,
  });
}

/** Lưu nháp (201 tạo mới / 200 ghi đè nháp cùng tháng — xem `replaced`). */
export function importSupplierStatement(file: File, vendorId: string): Promise<Envelope<StatementSummary>> {
  return axiosInstance.post("/supplier-statements/import", statementForm(file, vendorId), {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 60_000,
  });
}

export function getSupplierStatements(params: GetStatementsParams): Promise<Envelope<StatementSummary[]>> {
  return axiosInstance.get("/supplier-statements", { params });
}

export function getSupplierStatement(id: string, params: GetStatementDetailParams = {}): Promise<Envelope<StatementDetail>> {
  return axiosInstance.get(`/supplier-statements/${id}`, { params });
}

export function confirmSupplierStatement(id: string): Promise<Envelope<StatementSummary>> {
  return axiosInstance.post(`/supplier-statements/${id}/confirm`);
}

export function unconfirmSupplierStatement(id: string): Promise<Envelope<StatementSummary>> {
  return axiosInstance.post(`/supplier-statements/${id}/unconfirm`);
}

export function updateSupplierStatementLine(
  id: string,
  rowKey: string,
  body: UpdateStatementLineRequest,
): Promise<Envelope<UpdateStatementLineResult>> {
  return axiosInstance.patch(`/supplier-statements/${id}/lines/${encodeURIComponent(rowKey)}`, body);
}

export function deleteSupplierStatement(id: string): Promise<Envelope<{ id: string; documentCode: string }>> {
  return axiosInstance.delete(`/supplier-statements/${id}`);
}

export function downloadSupplierStatementSourceFile(id: string): Promise<AxiosResponse<Blob>> {
  return axiosInstance.get(`/supplier-statements/${id}/source-file`, { responseType: "blob" });
}

/* ---------- FE-53 (DEV-133 đợt 6): đối chiếu — quyền SUPPLIER_STATEMENT_RECONCILE ---------- */

export function getStatementReconciliation(id: string, windowDays: number): Promise<Envelope<StatementReconciliation>> {
  return axiosInstance.get(`/supplier-statements/${id}/reconciliation`, { params: { windowDays } });
}

export function updateStatementReconciliationMatches(
  id: string,
  matches: ReconcileMatchInput[],
  windowDays: number,
): Promise<Envelope<StatementReconciliation>> {
  return axiosInstance.put(`/supplier-statements/${id}/reconciliation/matches`, { matches, windowDays });
}

export function lockStatementReconciliation(id: string, windowDays: number): Promise<Envelope<StatementReconciliation>> {
  return axiosInstance.post(`/supplier-statements/${id}/reconciliation/lock`, { windowDays });
}

export function unlockStatementReconciliation(id: string): Promise<Envelope<StatementReconciliation>> {
  return axiosInstance.post(`/supplier-statements/${id}/reconciliation/unlock`);
}

export function downloadStatementReconciliationExcel(id: string, windowDays: number): Promise<AxiosResponse<Blob>> {
  return axiosInstance.get(`/supplier-statements/${id}/reconciliation/export`, { params: { windowDays }, responseType: "blob" });
}

export function downloadSupplierStatementTemplate(): Promise<AxiosResponse<Blob>> {
  return axiosInstance.get("/supplier-statements/template", { responseType: "blob" });
}

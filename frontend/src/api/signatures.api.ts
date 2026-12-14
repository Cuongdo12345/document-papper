import type { AxiosResponse } from "axios";
import { axiosInstance } from "@/api/axios";
import type { SignatureSlot } from "@/types/document.types";
import type { Pagination } from "@/types/shared.types";
import type {
  CreateSignatureInput,
  GetSignaturesParams,
  SelectableSignature,
  SignatureItem,
  UpdateSignatureInput,
} from "@/types/signature.types";

/** API layer thư viện chữ ký khoa/phòng (DEV-145/FE-72). Ảnh chữ ký là dữ liệu cá nhân: chỉ lấy qua các endpoint có xác thực này. */

export function getSignatures(
  params: GetSignaturesParams,
): Promise<AxiosResponse<{ success: boolean; data: SignatureItem[]; pagination: Pagination }>> {
  return axiosInstance.get("/signatures", { params });
}

/** Nhập một chữ ký từ ảnh PNG đã cắt (multipart: file `image` + các trường chữ). */
export function createSignature(input: CreateSignatureInput): Promise<AxiosResponse<{ success: boolean; message: string; data: SignatureItem }>> {
  const form = new FormData();
  form.append("image", input.image, "chu-ky.png");
  form.append("department", input.department);
  form.append("role", input.role);
  form.append("signerName", input.signerName);
  if (input.roleLabel) form.append("roleLabel", input.roleLabel);
  if (input.sourceFile) form.append("sourceFile", input.sourceFile);
  if (input.sourcePage) form.append("sourcePage", String(input.sourcePage));
  return axiosInstance.post("/signatures", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 60_000 });
}

export function updateSignature(id: string, body: UpdateSignatureInput): Promise<AxiosResponse<{ success: boolean; data: SignatureItem }>> {
  return axiosInstance.patch(`/signatures/${id}`, body);
}

export function deleteSignature(id: string): Promise<AxiosResponse<{ success: boolean; message: string }>> {
  return axiosInstance.delete(`/signatures/${id}`);
}

/** Ảnh PNG của một chữ ký (cần quyền SIGNATURE_VIEW). Trả blob để tạo object URL. */
export function getSignatureImage(id: string): Promise<AxiosResponse<Blob>> {
  return axiosInstance.get(`/signatures/${id}/image`, { responseType: "blob" });
}

/** Chữ ký người dùng được phép chọn cho một ô ký của giấy thuộc khoa `department`. Không có quyền → `data: []`. */
export function getSelectableSignatures(
  department: string,
  slot: SignatureSlot,
): Promise<AxiosResponse<{ success: boolean; data: SelectableSignature[] }>> {
  return axiosInstance.get("/signatures/selectable", { params: { department, slot } });
}

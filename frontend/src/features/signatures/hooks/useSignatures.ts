import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createSignature,
  deleteSignature,
  getSelectableSignatures,
  getSignatureImage,
  getSignatures,
  updateSignature,
} from "@/api/signatures.api";
import { unwrapResponse } from "@/utils/unwrapResponse";
import type { SignatureSlot } from "@/types/document.types";
import type { CreateSignatureInput, GetSignaturesParams, SelectableSignature, SignatureItem, UpdateSignatureInput } from "@/types/signature.types";

const KEY = ["signatures"] as const;

export function useSignatures(params: GetSignaturesParams) {
  return useQuery({
    queryKey: [...KEY, "list", params] as const,
    queryFn: async () => unwrapResponse<SignatureItem[]>(await getSignatures(params)),
    placeholderData: (prev) => prev,
  });
}

/**
 * Chữ ký chọn được cho một ô ký. `enabled=false` khi chưa biết khoa của giấy. Backend trả `[]` khi người dùng không có quyền
 * với ô đó (VD ô trưởng khoa của người lập thường), nên không cần tự đoán quyền ở frontend.
 */
export function useSelectableSignatures(department: string | undefined, slot: SignatureSlot, enabled = true) {
  return useQuery({
    queryKey: [...KEY, "selectable", department, slot] as const,
    queryFn: async () => unwrapResponse<SelectableSignature[]>(await getSelectableSignatures(department!, slot)).data,
    enabled: enabled && !!department,
    staleTime: 30_000,
  });
}

/** Ảnh của một chữ ký trong thư viện (cần SIGNATURE_VIEW) dưới dạng data URI (không cần giải phóng object URL; ảnh ≤ 400 KB). */
function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Không đọc được ảnh"));
    reader.readAsDataURL(blob);
  });
}

export function useSignatureImage(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "image", id] as const,
    queryFn: async () => blobToDataUri((await getSignatureImage(id!)).data),
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
}

export function useCreateSignature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSignatureInput) => createSignature(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useUpdateSignature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSignatureInput }) => updateSignature(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDeleteSignature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteSignature(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

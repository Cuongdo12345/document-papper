import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { SignaturePicker } from "@/features/signatures/components/SignaturePicker";
import { paperSlotLabels } from "@/features/signatures/utils/slotLabels";
import type { SignaturePick } from "@/types/signature.types";
import type { SignatureSlot } from "@/types/document.types";
import { PaperEditSurface } from "@/features/documents/components/PaperEditSurface";
import { useUpdateDocument } from "@/features/documents/hooks/useUpdateDocument";
import { initPaperEditState, isPaperEditDirty, paperEditToMeta, type PaperEditState } from "@/features/documents/utils/paperEdit";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { Document, PaperModel } from "@/types/document.types";

/** Id chữ ký đang gán ở từng ô (`meta.signatures` lưu dạng { slot: { signatureId, ... } }). */
function storedSignaturePicks(document: Document): SignaturePick {
  const raw = (document.meta as { signatures?: Record<string, { signatureId?: string } | null> } | undefined)?.signatures ?? {};
  const picks: SignaturePick = {};
  for (const slot of ["khth", "head", "preparer"] as SignatureSlot[]) {
    const id = raw[slot]?.signatureId;
    if (id) picks[slot] = String(id);
  }
  return picks;
}

const samePicks = (a: SignaturePick, b: SignaturePick) => (["khth", "head", "preparer"] as SignatureSlot[]).every((k) => (a[k] ?? null) === (b[k] ?? null));

interface DocumentPaperEditorProps {
  document: Document;
  paper: PaperModel;
  /** Đóng chế độ sửa (đã lưu hoặc huỷ). */
  onClose: () => void;
}

/**
 * [DEV-128/FE-51] Sửa trực tiếp trên bản giấy: gõ thẳng vào các ô nền xanh nằm đúng chỗ trên tờ giấy (địa điểm, người
 * tham gia, thiết bị, kết quả, hướng khắc phục; giấy đề xuất: đơn vị báo và bảng thiết bị). Câu chữ cố định của mẫu giấy,
 * ngày lập và khối ký KHÔNG sửa được ở đây (do mẫu của bệnh viện). Lưu qua `PUT /documents/:id` (cùng quyền theo khoa,
 * khoá "đã duyệt", lịch sử phiên bản như form Sửa); đơn giá, linh kiện/chi phí và các trường bản giấy không in được giữ nguyên.
 * Tờ giấy gõ được là `PaperEditSurface` (dùng chung với màn tạo mới, DEV-139/FE-56).
 * Cha nên truyền `key` đổi theo `document.updatedAt` để dựng lại trạng thái khi dữ liệu đổi.
 */
export function DocumentPaperEditor({ document, paper, onClose }: DocumentPaperEditorProps) {
  const updateMutation = useUpdateDocument();
  const [initial] = useState(() => initPaperEditState(paper));
  const [state, setState] = useState<PaperEditState>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [initialPicks] = useState(() => storedSignaturePicks(document));
  const [picks, setPicks] = useState<SignaturePick>(initialPicks);
  const pickSignature = useCallback((slot: SignatureSlot, id: string | null) => setPicks((prev) => ({ ...prev, [slot]: id })), []);
  const picksChanged = !samePicks(initialPicks, picks);
  const departmentId = document.department?._id;

  const dirty = isPaperEditDirty(initial, state) || picksChanged;
  const apiError = updateMutation.error ? parseApiError(updateMutation.error) : null;

  function handleSave() {
    const result = paperEditToMeta(document, paper, state);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    updateMutation.mutate(
      { id: document._id, body: { meta: picksChanged ? { ...result.meta, signatures: picks } : result.meta } },
      {
        onSuccess: () => {
          toast.success("Đã cập nhật bản giấy");
          onClose();
        },
      },
    );
  }

  function handleCancel() {
    if (updateMutation.isPending) return;
    if (dirty && !window.confirm("Bỏ các thay đổi chưa lưu trên bản giấy?")) return;
    onClose();
  }

  return (
    <div className="space-y-3" data-testid="paper-editor">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
        <p className="text-sm text-foreground">
          <strong>Đang sửa trực tiếp trên giấy.</strong> Gõ vào các ô nền xanh. Câu chữ mẫu, ngày lập và khối ký không sửa ở đây.
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={handleCancel} disabled={updateMutation.isPending}>
            Huỷ
          </Button>
          <Button type="button" size="sm" onClick={handleSave} loading={updateMutation.isPending} disabled={!dirty}>
            Lưu bản giấy
          </Button>
        </div>
      </div>

      {(errors.length > 0 || apiError) && (
        <div role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errors.map((m) => (
            <p key={m}>{m}</p>
          ))}
          {apiError && <p>{apiError.message}</p>}
        </div>
      )}

      {departmentId && paper.signerSlots && paper.signerSlots.length > 0 && (
        <div className="hidden rounded-md border border-border bg-card p-3 has-[fieldset]:block" data-testid="paper-signature-pickers">
          <SignaturePicker department={departmentId} slots={paper.signerSlots} value={picks} onPick={pickSignature} labels={paperSlotLabels(paper)} />
        </div>
      )}

      <PaperEditSurface paper={paper} state={state} onPatch={(partial) => setState((s) => ({ ...s, ...partial }))} />
    </div>
  );
}

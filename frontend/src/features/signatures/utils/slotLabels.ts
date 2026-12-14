import type { PaperModel, SignatureSlot } from "@/types/document.types";

/** "NGƯỜI KIỂM TRA" → "Người kiểm tra" (nhãn ô ký của biên bản in HOA trên giấy). */
function sentenceCase(text: string): string {
  const lower = text.trim().toLocaleLowerCase("vi-VN");
  return lower.charAt(0).toLocaleUpperCase("vi-VN") + lower.slice(1);
}

/**
 * [DEV-146/FE-73] Nhãn hiện trên ô chọn chữ ký theo ĐÚNG tên ô ký trên tờ giấy. Biên bản dùng lại ô `preparer`/`khth` nhưng tên
 * trên giấy là "Người sử dụng"/"Người kiểm tra" nên phải đổi nhãn; giấy đề xuất giữ nhãn mặc định (`SIGNATURE_SLOT_LABEL`) → trả `{}`.
 */
export function paperSlotLabels(paper: Pick<PaperModel, "kind" | "signers" | "signerSlots">): Partial<Record<SignatureSlot, string>> {
  if (paper.kind !== "report" || !paper.signerSlots) return {};
  const labels: Partial<Record<SignatureSlot, string>> = {};
  paper.signerSlots.forEach((slot, i) => {
    const printed = paper.signers[i]?.trim();
    if (slot && printed) labels[slot] = sentenceCase(printed);
  });
  return labels;
}

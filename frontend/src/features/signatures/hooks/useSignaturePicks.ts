import { useCallback, useMemo, useState } from "react";
import type { SignaturePick } from "@/types/signature.types";
import type { SignatureSlot } from "@/types/document.types";

/**
 * [DEV-146/FE-73] Trạng thái chọn chữ ký cho một tờ giấy đang lập (`SignaturePicker`): `picks` để hiện, `pick` để truyền cho
 * `onPick` (cập nhật dạng hàm vì nhiều ô có thể tự chọn cùng lúc), `meta` ({ signatures } hoặc {}) để ghép vào `meta` gửi backend.
 * Ô bỏ trống (`null`) KHÔNG đưa vào `meta` — tờ giấy mới không có gì để gỡ.
 */
export function useSignaturePicks() {
  const [picks, setPicks] = useState<SignaturePick>({});
  const pick = useCallback((slot: SignatureSlot, id: string | null) => setPicks((prev) => ({ ...prev, [slot]: id })), []);
  const reset = useCallback(() => setPicks({}), []);
  const meta = useMemo(() => {
    const chosen = Object.entries(picks).filter(([, id]) => !!id);
    return chosen.length > 0 ? { signatures: Object.fromEntries(chosen) } : {};
  }, [picks]);
  return { picks, pick, reset, meta };
}

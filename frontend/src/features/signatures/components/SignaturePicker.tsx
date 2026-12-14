import { useEffect } from "react";
import { CHECKER_STYLE } from "@/features/signatures/components/checker";
import { resolvePickerState } from "@/features/signatures/utils/pickerState";
import { useSelectableSignatures } from "@/features/signatures/hooks/useSignatures";
import { SIGNATURE_SLOT_LABEL, type SignaturePick } from "@/types/signature.types";
import type { SignatureSlot } from "@/types/document.types";

interface SignaturePickerProps {
  /** Khoa/phòng của GIẤY (không phải của người dùng). */
  department: string;
  /** Các ô ký của giấy (`paper.signerSlots`). Rỗng/không có → không hiện gì. */
  slots: (SignatureSlot | null)[];
  value: SignaturePick;
  /**
   * Chọn (`id`) hoặc bỏ chọn (`null`) chữ ký cho một ô. Cha PHẢI cập nhật theo kiểu `setState(prev => ({ ...prev, [slot]: id }))`
   * vì nhiều ô có thể tự chọn cùng lúc (xem `autoSelect`), không được ghi đè lẫn nhau.
   */
  onPick: (slot: SignatureSlot, id: string | null) => void;
  /**
   * Khi ô chỉ có ĐÚNG MỘT chữ ký chọn được và người dùng chưa đụng tới ô đó (`value[slot]` còn `undefined`) thì tự chọn sẵn.
   * Chỉ bật ở trang LẬP giấy mới; trang sửa giấy đã lưu KHÔNG bật (giấy cố ý để trống ô ký thì không được tự gắn thêm).
   * "Để trống" được lưu là `null` nên tự chọn không bao giờ ghi đè lựa chọn bỏ trống của người dùng.
   */
  autoSelect?: boolean;
  /** Nhãn riêng cho từng ô theo tên in trên giấy (biên bản: "Người sử dụng"/"Người kiểm tra"), xem `paperSlotLabels`. */
  labels?: Partial<Record<SignatureSlot, string>>;
}

/**
 * [DEV-145/FE-72] Chọn chữ ký (từ thư viện) cho các ô ký của giấy đề xuất và biên bản (DEV-146), dạng thẻ ảnh. Chỉ hiện ô mà người dùng được phép
 * chọn — backend trả danh sách rỗng khi không đủ quyền (VD ô trưởng khoa với người lập thường) nên ô đó tự ẩn và cũng không
 * bao giờ được tự chọn; backend vẫn kiểm lại khi lưu. Không có chữ ký nào chọn được ở mọi ô thì không hiện gì (giấy vẫn để
 * trống ô ký như trước).
 */
export function SignaturePicker({ department, slots, value, onPick, autoSelect = false, labels }: SignaturePickerProps) {
  const visible = slots.filter((slot): slot is SignatureSlot => !!slot);
  if (visible.length === 0) return null;
  return (
    <div className="space-y-4 md:col-span-2" data-testid="signature-pickers">
      {visible.map((slot) => (
        <SlotPicker
          key={`${department}|${slot}`}
          department={department}
          slot={slot}
          label={labels?.[slot] ?? SIGNATURE_SLOT_LABEL[slot]}
          selected={value[slot]}
          autoSelect={autoSelect}
          onPick={onPick}
        />
      ))}
    </div>
  );
}

interface SlotPickerProps {
  department: string;
  slot: SignatureSlot;
  label: string;
  /** `undefined` = chưa chọn gì; `null` = chủ động để trống; chuỗi = id chữ ký. */
  selected: string | null | undefined;
  autoSelect: boolean;
  onPick: (slot: SignatureSlot, id: string | null) => void;
}

function SlotPicker({ department, slot, label, selected, autoSelect, onPick }: SlotPickerProps) {
  const { data } = useSelectableSignatures(department, slot);
  const onlyId = data?.length === 1 ? data[0]._id : null;

  useEffect(() => {
    if (autoSelect && onlyId && selected === undefined) onPick(slot, onlyId);
  }, [autoSelect, onlyId, selected, slot, onPick]);

  if (!data || data.length === 0) return null;
  // [DEV-150/FE-76, F3-03] Chữ ký đã gắn nhưng sau đó bị ẩn: không còn trong danh sách chọn nhưng giấy VẪN in chữ ký đó → hiện thẻ
  // "đã ẩn" thay vì "Để trống" (đang chọn "Để trống" mà sai thì người dùng tưởng giấy không có chữ ký).
  const { current, hiddenId } = resolvePickerState(selected, data.map((s) => s._id));
  const name = `signature-${slot}`;

  return (
    <fieldset className="space-y-2" data-testid={`signature-picker-${slot}`}>
      <legend className="text-sm font-medium text-foreground">
        Chữ ký — {label}
        <span className="ml-2 text-xs font-normal text-muted-foreground">{data.length === 1 ? "có 1 chữ ký" : `chọn 1 trong ${data.length} chữ ký`}</span>
      </legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label
          className={`flex cursor-pointer flex-col justify-center gap-1 rounded-md border p-2 text-center text-xs focus-within:ring-2 focus-within:ring-ring ${
            current === null ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50"
          }`}
        >
          <input type="radio" name={name} className="sr-only" checked={current === null} onChange={() => onPick(slot, null)} />
          <span className="font-medium text-foreground">Để trống</span>
          <span className="text-muted-foreground">ký tay khi in</span>
        </label>
        {hiddenId && (
          <label
            className="flex cursor-pointer flex-col justify-center gap-1 rounded-md border border-primary bg-primary/5 p-2 text-center text-xs ring-1 ring-primary focus-within:ring-2 focus-within:ring-ring"
            data-testid={`signature-hidden-${slot}`}
          >
            <input type="radio" name={name} className="sr-only" checked onChange={() => onPick(slot, hiddenId)} />
            <span className="font-medium text-foreground">Chữ ký đang gắn (đã ẩn)</span>
            <span className="text-muted-foreground">giữ nguyên khi lưu</span>
          </label>
        )}
        {data.map((s) => {
          const checked = current === s._id;
          return (
            <label
              key={s._id}
              className={`flex cursor-pointer flex-col gap-1 rounded-md border p-2 text-xs focus-within:ring-2 focus-within:ring-ring ${
                checked ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50"
              }`}
            >
              <input type="radio" name={name} className="sr-only" checked={checked} onChange={() => onPick(slot, s._id)} />
              <div className="flex h-16 items-center justify-center overflow-hidden rounded border border-border bg-white" style={CHECKER_STYLE}>
                <img src={s.imageDataUri} alt={`Chữ ký ${s.signerName}`} className="max-h-full max-w-full object-contain" />
              </div>
              <span className="font-medium text-foreground">{s.signerName}</span>
              {s.roleLabel && <span className="text-muted-foreground">{s.roleLabel}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

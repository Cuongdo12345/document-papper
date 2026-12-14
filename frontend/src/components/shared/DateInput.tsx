import { useRef, useState } from "react";
import { Calendar } from "lucide-react";
import { cn } from "@/lib/utils";
import { displayToIso, isoToDisplay, maskDateText } from "@/utils/dateInput";

export interface DateInputProps {
  /** Giá trị dạng ISO `yyyy-mm-dd` (hoặc `""` khi chưa chọn) — giống `<input type="date">`. */
  value: string;
  /** Gọi với ISO `yyyy-mm-dd`, hoặc `""` khi xoá. Chỉ gọi khi ngày gõ đủ và hợp lệ. */
  onChange: (iso: string) => void;
  id?: string;
  /** Class cho khung ngoài (bề rộng, lề…); kiểu của ô nhập đã cố định. */
  className?: string;
  disabled?: boolean;
  /** Lỗi từ nơi dùng (VD ngày ở tương lai, lỗi zod) — ô viền đỏ + `aria-invalid`. */
  invalid?: boolean;
  /** Giới hạn ISO cho LỊCH chọn ngày (gõ tay không bị chặn — nơi dùng tự kiểm tra rồi truyền `invalid`). */
  min?: string;
  max?: string;
  onBlur?: () => void;
  "aria-label"?: string;
}

/**
 * Ô chọn ngày hiển thị `dd/mm/yyyy` (FE-71). `<input type="date">` gốc để trình duyệt tự chọn định dạng
 * theo ngôn ngữ hệ điều hành (VD `mm/dd/yyyy`) nên không ép được; ô này gõ chữ có mặt nạ `dd/mm/yyyy` và
 * có nút lịch (mở bộ chọn ngày gốc ẩn bên dưới). Giá trị vào/ra vẫn là ISO nên thay thế thẳng cho
 * `<input type="date" value onChange>` ở nơi dùng state điều khiển; trong form `react-hook-form` dùng `FormDateInput`.
 *
 * Gõ dở (chưa đủ/ngày không tồn tại) KHÔNG gọi `onChange` — bộ lọc giữ giá trị cũ, ô viền đỏ; rời ô thì trả về giá trị cũ.
 */
export function DateInput({ value, onChange, id, className, disabled, invalid: invalidProp, min, max, onBlur, "aria-label": ariaLabel }: DateInputProps) {
  const [text, setText] = useState(() => isoToDisplay(value));
  const pickerRef = useRef<HTMLInputElement>(null);

  // Giá trị đổi từ ngoài (nút "Xoá bộ lọc", chọn bằng lịch...) → cập nhật chữ hiển thị; gõ dở thì không đụng.
  // Chỉnh state ngay lúc render khi prop đổi (cách React khuyến nghị) thay vì useEffect + setState.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (displayToIso(text) !== value) setText(isoToDisplay(value));
  }

  const partial = text !== "" && displayToIso(text) === null;
  const invalid = partial || !!invalidProp;

  function handleTextChange(raw: string) {
    const masked = maskDateText(raw);
    setText(masked);
    if (masked === "") {
      if (value !== "") onChange("");
      return;
    }
    const iso = displayToIso(masked);
    if (iso !== null && iso !== value) onChange(iso);
  }

  function openPicker() {
    const el = pickerRef.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus(); // trình duyệt cũ không có showPicker
    }
  }

  return (
    <div className={cn("relative", className)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        placeholder="dd/mm/yyyy"
        value={text}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={() => {
          if (partial) setText(isoToDisplay(value));
          onBlur?.();
        }}
        className="w-full rounded-md border border-input bg-background py-2 pl-3 pr-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-label="Chọn ngày từ lịch"
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
      >
        <Calendar aria-hidden="true" className="size-4" />
      </button>
      {/* Bộ chọn ngày gốc: chỉ để mở lịch, phủ lên ô để lịch bật ngay dưới ô; người dùng không tương tác trực tiếp. */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
    </div>
  );
}

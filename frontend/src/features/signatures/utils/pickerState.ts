/** [DEV-150/FE-76, F3-03] Ô chọn chữ ký đang ở trạng thái nào. */
export interface PickerState {
  /** Id đang được chọn trên giao diện (`null` = "Để trống"). */
  current: string | null;
  /** Chữ ký đã gắn vào giấy nhưng sau đó bị ẩn (không còn trong danh sách chọn) — giấy vẫn in chữ ký này. */
  hiddenId: string | null;
}

/**
 * `selected`: `undefined` = chưa chọn gì, `null` = chủ động để trống, chuỗi = id chữ ký. `activeIds`: id các chữ ký còn chọn được.
 * Chữ ký đã ẩn KHÔNG được coi là "để trống": backend vẫn in nó trên giấy đã lưu, nên giao diện phải hiện đúng sự thật đó.
 */
export function resolvePickerState(selected: string | null | undefined, activeIds: readonly string[]): PickerState {
  if (typeof selected !== "string") return { current: null, hiddenId: null };
  if (activeIds.includes(selected)) return { current: selected, hiddenId: null };
  return { current: selected, hiddenId: selected };
}

/**
 * [DEV-145/FE-72] Tách nền giấy khỏi nét mực để chữ ký chèn lên giấy không bị viền trắng/xám.
 *
 * Mỗi điểm ảnh của scan = mực * a + giấy trắng * (1 - a). Từ độ tối suy ra độ đậm `a` (alpha), rồi khôi phục màu mực gốc
 * (xanh/đen) nên đường nét mảnh vẫn mịn thay vì răng cưa. Giấy sáng hơn `PAPER_LEVEL` coi là nền (alpha 0), nên bóng xám nhẹ
 * của máy scan biến mất; tối hơn `INK_FULL` là mực đặc (alpha 255).
 */
const PAPER_LEVEL = 222;
const INK_FULL = 110;

/** Đổi ảnh RGBA (nền giấy) thành RGBA nền trong suốt, sửa tại chỗ và trả lại chính mảng đó. */
export function inkToAlpha(rgba: Uint8ClampedArray): Uint8ClampedArray {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum >= PAPER_LEVEL) {
      rgba[i + 3] = 0;
      continue;
    }
    const alpha = lum <= INK_FULL ? 1 : (PAPER_LEVEL - lum) / (PAPER_LEVEL - INK_FULL);
    // pixel = ink * alpha + 255 * (1 - alpha)  =>  ink = (pixel - 255 * (1 - alpha)) / alpha
    const unpremultiply = (c: number) => Math.max(0, Math.min(255, (c - 255 * (1 - alpha)) / alpha));
    rgba[i] = unpremultiply(r);
    rgba[i + 1] = unpremultiply(g);
    rgba[i + 2] = unpremultiply(b);
    rgba[i + 3] = Math.round(alpha * 255);
  }
  return rgba;
}

/** Hộp bao quanh các điểm ảnh có mực (alpha ≥ 24); `null` nếu ảnh trống. */
export function inkBounds(rgba: Uint8ClampedArray, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < 24) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX === -1 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

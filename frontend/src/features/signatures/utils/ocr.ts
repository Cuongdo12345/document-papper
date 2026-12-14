/**
 * [DEV-145/FE-72] Nhận dạng chữ (OCR, tiếng Việt) NGAY TRÊN TRÌNH DUYỆT bằng tesseract.js — ảnh scan không rời máy người dùng.
 * Worker, lõi WASM và dữ liệu tiếng Việt đều do chính ứng dụng phục vụ (không tải từ CDN):
 *  - worker + lõi: đóng gói bởi Vite (`?url`), chỉ nạp khi người dùng bấm nhập từ bản scan;
 *  - `public/tessdata/vie.traineddata` (bản `tessdata_fast`, ~0,5 MB; giấy phép Apache-2.0 của Tesseract).
 * OCR chỉ là GỢI Ý: lỗi/không nạp được thì bỏ qua, người dùng nhập tay như trước.
 */
import { createWorker, PSM, type Worker } from "tesseract.js";
import workerUrl from "tesseract.js/dist/worker.min.js?url";
import coreUrl from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import type { NormBox } from "./scanLayout";
import type { PixelRect } from "./pdfScan";
import { signerNameFromOcr, type OcrLine, type SignerNameGuess } from "./scanText";

let workerPromise: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  workerPromise ??= createWorker("vie", 1, {
    workerPath: workerUrl,
    corePath: coreUrl,
    langPath: `${import.meta.env.BASE_URL}tessdata`,
    gzip: false, // `vie.traineddata` để dạng không nén
    cacheMethod: "none",
  }).catch((e) => {
    workerPromise = null; // lần sau thử nạp lại thay vì kẹt lỗi cũ
    throw e;
  });
  return workerPromise;
}

/** Giải phóng worker OCR (gọi khi rời trang nhập chữ ký). */
export async function releaseOcr(): Promise<void> {
  const pending = workerPromise;
  workerPromise = null;
  if (pending) await pending.then((w) => w.terminate()).catch(() => undefined);
}

export type OcrMode = "block" | "sparse";

async function recognizeLines(image: HTMLCanvasElement, mode: OcrMode): Promise<OcrLine[]> {
  const worker = await getWorker();
  await worker.setParameters({ tessedit_pageseg_mode: mode === "block" ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT });
  const { data } = await worker.recognize(image, {}, { blocks: true });
  const found: Array<{ y0: number; line: OcrLine }> = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const l of paragraph.lines) {
        const text = l.text.trim();
        if (!text) continue;
        found.push({
          y0: l.bbox.y0,
          line: { text, confidence: l.confidence, words: l.words.map((w) => ({ text: w.text, confidence: w.confidence, x0: w.bbox.x0 })) },
        });
      }
    }
  }
  // Thứ tự từ trên xuống dưới (các khối không đảm bảo thứ tự theo trang).
  return found.sort((x, y) => x.y0 - y.y0).map((f) => f.line);
}

/** OCR một vùng (theo tỉ lệ trang) của trang đã vẽ; vùng được nền trắng hoá và phóng tới ít nhất `minWidth` px cho dễ đọc. */
export async function ocrPageRegion(page: HTMLCanvasElement, box: NormBox, mode: OcrMode, minWidth = 1000): Promise<OcrLine[]> {
  const sx = Math.max(0, Math.round(box.x * page.width));
  const sy = Math.max(0, Math.round(box.y * page.height));
  const sw = Math.max(1, Math.min(page.width - sx, Math.round(box.w * page.width)));
  const sh = Math.max(1, Math.min(page.height - sy, Math.round(box.h * page.height)));
  return ocrCanvasRegion(page, { sx, sy, sw, sh }, mode, minWidth);
}

/** Các tỉ lệ chiều cao (tính từ đáy ô ký) thử lần lượt: tên in nằm sát đáy, dải càng thấp càng ít nhiễu nét ký. */
const NAME_BAND_FRACTIONS = [0.26, 0.38, 0.5];
const GOOD_NAME_CONFIDENCE = 85;

/**
 * Tên người ký in dưới chữ ký. Đọc riêng dải dưới cùng của ô ký (trên ảnh trang độ phân giải cao) để nét ký phía trên không
 * làm nhiễu; thử vài độ cao dải rồi lấy kết quả tốt nhất (nhiều từ hơn, độ tin cậy cao hơn). `null` nếu không đọc được.
 */
export async function ocrSignerName(page: HTMLCanvasElement, rect: PixelRect): Promise<SignerNameGuess | null> {
  let best: SignerNameGuess | null = null;
  const score = (g: SignerNameGuess) => g.name.split(" ").length * 100 + g.confidence;
  for (const f of NAME_BAND_FRACTIONS) {
    const h = Math.max(1, Math.round(rect.h * f));
    const lines = await ocrCanvasRegion(page, { sx: rect.x, sy: rect.y + rect.h - h, sw: rect.w, sh: h }, "block", 900);
    const guess = signerNameFromOcr(lines);
    if (guess && (!best || score(guess) > score(best))) best = guess;
    if (best && best.confidence >= GOOD_NAME_CONFIDENCE && best.name.split(" ").length >= 3) break;
  }
  return best;
}

async function ocrCanvasRegion(
  source: HTMLCanvasElement,
  r: { sx: number; sy: number; sw: number; sh: number },
  mode: OcrMode,
  minWidth: number,
): Promise<OcrLine[]> {
  const scale = Math.max(1, minWidth / r.sw);
  const out = document.createElement("canvas");
  out.width = Math.round(r.sw * scale);
  out.height = Math.round(r.sh * scale);
  const octx = out.getContext("2d")!;
  octx.fillStyle = "#fff";
  octx.fillRect(0, 0, out.width, out.height);
  octx.imageSmoothingQuality = "high";
  octx.drawImage(source, r.sx, r.sy, r.sw, r.sh, 0, 0, out.width, out.height);
  stretchContrast(octx, out.width, out.height);
  return recognizeLines(out, mode);
}

/**
 * Chuyển xám và kéo giãn độ tương phản (bỏ 1% điểm sáng nhất/tối nhất): nét in nhạt hoặc giấy ngả vàng đọc tốt hơn.
 * Không nhị phân hoá — để Tesseract tự chọn ngưỡng.
 */
function stretchContrast(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const image = ctx.getImageData(0, 0, width, height);
  const px = image.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) hist[Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2])]++;
  const total = width * height;
  const cutoff = total * 0.01;
  let lo = 0;
  for (let acc = 0; lo < 255 && acc + hist[lo] < cutoff; lo++) acc += hist[lo];
  let hi = 255;
  for (let acc = 0; hi > 0 && acc + hist[hi] < cutoff; hi--) acc += hist[hi];
  if (hi - lo < 40) return; // ảnh gần như phẳng: giữ nguyên
  for (let i = 0; i < px.length; i += 4) {
    const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const v = Math.max(0, Math.min(255, ((gray - lo) * 255) / (hi - lo)));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
}

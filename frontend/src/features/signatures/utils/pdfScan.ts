/**
 * [DEV-145/FE-72] Đọc file PDF scan trong trình duyệt (pdf.js) và cắt chữ ký thành PNG nền trong suốt. Toàn bộ xử lý ở máy
 * người dùng: file scan KHÔNG được gửi lên máy chủ — chỉ các ảnh chữ ký đã duyệt mới được gửi (`POST /signatures`).
 */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { inkBounds, inkToAlpha } from "./inkToAlpha";
import { detectSignatureLayout, toGray, type NormBox, type ScanLayout } from "./scanLayout";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Bề rộng vẽ trang để cắt: đủ nét cho chữ ký tay, vẫn nhẹ bộ nhớ (~13 MB/trang, vẽ xong là bỏ). */
const RENDER_WIDTH = 1600;
/** Bề rộng ảnh dùng để dò khối ký (nhỏ hơn cho nhanh). */
const ANALYSIS_WIDTH = 800;
/** Ảnh chữ ký lưu tối đa chừng này điểm ảnh bề rộng: đủ nét khi in trên ô ký ~150pt, PNG vẫn nhỏ hơn giới hạn 400 KB của backend. */
const MAX_SIGNATURE_WIDTH = 560;
const MAX_SIGNATURE_BYTES = 380 * 1024;

export async function openPdf(file: File): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

/** Vẽ trang PDF ra canvas có bề rộng `RENDER_WIDTH` (scan: trang là một ảnh phủ kín). */
export async function renderPageToCanvas(pdf: PDFDocumentProxy, pageNumber: number, width = RENDER_WIDTH): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return canvas;
}

/** Dò khối ký của một trang đã vẽ. */
export function analyzePage(canvas: HTMLCanvasElement): ScanLayout {
  const scale = ANALYSIS_WIDTH / canvas.width;
  const small = document.createElement("canvas");
  small.width = ANALYSIS_WIDTH;
  small.height = Math.round(canvas.height * scale);
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, small.width, small.height);
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);
  return detectSignatureLayout(toGray(data, small.width, small.height));
}

const toPx = (canvas: HTMLCanvasElement, box: NormBox) => {
  const x = Math.max(0, Math.round(box.x * canvas.width));
  const y = Math.max(0, Math.round(box.y * canvas.height));
  const w = Math.max(1, Math.min(canvas.width - x, Math.round(box.w * canvas.width)));
  const h = Math.max(1, Math.min(canvas.height - y, Math.round(box.h * canvas.height)));
  return { x, y, w, h };
};

const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Không tạo được ảnh"))), type, quality));

/** Hình chữ nhật theo điểm ảnh của canvas trang. */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CutSignature {
  blob: Blob;
  width: number;
  height: number;
  /** Vùng (đã siết sát mực) trên canvas trang mà ảnh này được cắt ra — để OCR tên in ở độ phân giải của trang. */
  rect: PixelRect;
}

/**
 * Cắt `box` khỏi trang, tách nền giấy (nền trong suốt), siết sát nét mực rồi thu nhỏ nếu quá lớn.
 * `null` nếu vùng không có mực (ô ký còn trống).
 */
export async function cutSignature(canvas: HTMLCanvasElement, box: NormBox): Promise<CutSignature | null> {
  const r = toPx(canvas, box);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const image = ctx.getImageData(r.x, r.y, r.w, r.h);
  inkToAlpha(image.data);
  const bounds = inkBounds(image.data, r.w, r.h);
  if (!bounds) return null;

  const pad = 4;
  const sx = Math.max(0, bounds.x - pad);
  const sy = Math.max(0, bounds.y - pad);
  const sw = Math.min(r.w - sx, bounds.w + pad * 2);
  const sh = Math.min(r.h - sy, bounds.h + pad * 2);

  const full = document.createElement("canvas");
  full.width = r.w;
  full.height = r.h;
  full.getContext("2d")!.putImageData(image, 0, 0);

  let outW = sw;
  let outH = sh;
  if (outW > MAX_SIGNATURE_WIDTH) {
    outH = Math.max(1, Math.round((sh * MAX_SIGNATURE_WIDTH) / sw));
    outW = MAX_SIGNATURE_WIDTH;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const out = document.createElement("canvas");
    out.width = Math.max(1, outW);
    out.height = Math.max(1, outH);
    const octx = out.getContext("2d")!;
    octx.imageSmoothingQuality = "high";
    octx.drawImage(full, sx, sy, sw, sh, 0, 0, out.width, out.height);
    const blob = await canvasToBlob(out, "image/png");
    if (blob.size <= MAX_SIGNATURE_BYTES) return { blob, width: out.width, height: out.height, rect: { x: r.x + sx, y: r.y + sy, w: sw, h: sh } };
    outW = Math.round(outW * 0.8); // quá nặng (scan nhiễu): thu nhỏ thêm cho tới khi lọt giới hạn
    outH = Math.round(outH * 0.8);
  }
  return null;
}

/** Ảnh nhỏ (JPEG) của một vùng trang để người dùng nhìn — dùng cho vùng tên khoa/phòng ở đầu giấy. */
export async function cutPreview(canvas: HTMLCanvasElement, box: NormBox, maxWidth = 420): Promise<string> {
  const r = toPx(canvas, box);
  const scale = Math.min(1, maxWidth / r.w);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(r.w * scale));
  out.height = Math.max(1, Math.round(r.h * scale));
  const octx = out.getContext("2d")!;
  octx.fillStyle = "#fff";
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.8);
}

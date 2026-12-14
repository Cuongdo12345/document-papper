/**
 * [DEV-145/FE-72] Tìm khối ký trên MỘT TRANG SCAN giấy đề xuất, để cắt sẵn từng ô chữ ký cho người dùng duyệt.
 *
 * Vị trí khối ký KHÔNG cố định: nó nằm ngay dưới bảng thiết bị nên bảng càng dài thì khối ký càng thấp (đo trên bản scan
 * thật: chênh gần 130 px giữa giấy 1 dòng và 2 dòng thiết bị), lại còn lệch nhẹ do scan nghiêng. Vì vậy hàm này không dùng
 * toạ độ cố định mà tìm theo cấu trúc mẫu giấy:
 *   1. đường kẻ đáy của bảng (đường ngang dài nhất, thấp nhất trang) làm mốc;
 *   2. dòng nhãn đậm ngay dưới bảng ("Phòng KHTH-VTTBYT" | "Trưởng khoa" | "Người lập") — số cụm chữ = số ô ký;
 *   3. vùng có mực bên dưới nhãn (nét ký + tên in) cho tới khi gặp khoảng trống lớn.
 * Hàm thuần: nhận ảnh xám đã thu nhỏ, trả toạ độ chuẩn hoá 0–1 nên dùng được ở mọi độ phân giải. Không phụ thuộc trình duyệt
 * nên test được bằng ảnh tổng hợp (`__tests__/scanLayout.test.ts`).
 */

export interface GrayImage {
  width: number;
  height: number;
  /** Độ sáng 0–255 mỗi điểm ảnh, `width * height` phần tử. */
  data: Uint8ClampedArray | Uint8Array;
}

/** Hộp chuẩn hoá theo bề rộng/cao trang (0–1). */
export interface NormBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SignatureColumnRole = "KHTH" | "HEAD" | "PREPARER";

export interface SignatureColumn {
  role: SignatureColumnRole;
  box: NormBox;
}

export interface ScanLayout {
  /** Các ô ký tìm được, từ trái sang phải (đã cắt gọn theo vùng có mực). */
  columns: SignatureColumn[];
  /** Vùng đầu giấy ghi tên khoa/phòng, để người dùng nhìn khi chọn khoa. */
  headerBox: NormBox;
  /** `high`: tìm đủ mốc bảng + dòng nhãn; `low`: phải đoán — giao diện nhắc người dùng kiểm tra kỹ. */
  confidence: "high" | "low";
}

/** Điểm ảnh tối hơn mức này coi là mực (giấy trắng ~240+, bóng scan nhẹ ~200). */
const INK_LEVEL = 150;
/** Bỏ 8% mỗi bên: scan hay có vệt đen/nhiễu sát mép giấy. */
const MARGIN_X = 0.08;

/** Số điểm mực trung bình mỗi cột (trong cửa sổ dò) tối đa để coi là đường kẻ chứ không phải chữ. */
const THIN_LINE_INK_PER_COLUMN = 2.2;

const ROLES_BY_COUNT: Record<number, SignatureColumnRole[]> = {
  2: ["KHTH", "PREPARER"],
  3: ["KHTH", "HEAD", "PREPARER"],
};

/** Hộp đầu giấy (quốc hiệu bên phải, tên bệnh viện + khoa/phòng bên trái) theo tỉ lệ trang của mẫu giấy. */
export const HEADER_BOX: NormBox = { x: 0.1, y: 0.045, w: 0.45, h: 0.1 };

/** Cụm liên tiếp của một mảng boolean: [start, end] (end bao gồm). */
function runs(flags: boolean[], maxGap: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = -1;
  let last = -1;
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) continue;
    if (start === -1) start = i;
    else if (i - last > maxGap + 1) {
      out.push([start, last]);
      start = i;
    }
    last = i;
  }
  if (start !== -1) out.push([start, last]);
  return out;
}

/** Scan nhạt (mực in xám ~180) không vượt ngưỡng thường: thử lại với ngưỡng mực cao hơn nếu lần đầu không tìm thấy bảng. */
const LIGHT_SCAN_INK_LEVEL = 190;

export function detectSignatureLayout(img: GrayImage): ScanLayout {
  const normal = detectAt(img, INK_LEVEL);
  if (normal.confidence === "high") return normal;
  const light = detectAt(img, LIGHT_SCAN_INK_LEVEL);
  return light.confidence === "high" ? light : normal;
}

function detectAt(img: GrayImage, inkLevel: number): ScanLayout {
  const { width: W, height: H, data } = img;
  const x0 = Math.floor(W * MARGIN_X);
  const x1 = Math.ceil(W * (1 - MARGIN_X));
  const span = x1 - x0;
  const isInk = (x: number, y: number) => data[y * W + x] < inkLevel;

  // Số điểm mực mỗi hàng (trong vùng giữa trang).
  const rowInk = new Int32Array(H);
  for (let y = 0; y < H; y++) {
    let c = 0;
    for (let x = x0; x < x1; x++) if (isInk(x, y)) c++;
    rowInk[y] = c;
  }

  // 1) Đường kẻ đáy bảng: cửa sổ N hàng mà các cột có mực trong cửa sổ phủ ≥ 55% bề ngang. Scan hay bị nghiêng ~1° (đường kẻ
  // lệch cả chục px giữa hai đầu) nên dùng cửa sổ cao ~2,5% trang; phần đuôi đường kẻ nghiêng nằm dưới cửa sổ được bỏ qua ở bước 2.
  let tableBottom = -1;
  for (const windowRows of [Math.round(H * 0.025)]) {
    for (let y = Math.floor(H * 0.2); y + windowRows < H * 0.85; y++) {
      let covered = 0;
      let inkPixels = 0;
      for (let x = x0; x < x1; x++) {
        let colInk = 0;
        for (let k = 0; k < windowRows; k++) if (isInk(x, y + k)) colInk++;
        if (colInk > 0) covered++;
        inkPixels += colInk;
      }
      // Đường kẻ thì mảnh: mỗi cột chỉ vài điểm mực. Hàng chữ in đậm/khối ký phủ cũng rộng nhưng dày hơn nhiều → loại.
      if (covered >= span * 0.55 && inkPixels / covered <= THIN_LINE_INK_PER_COLUMN) tableBottom = y + windowRows; // lấy cửa sổ THẤP NHẤT còn thoả
    }
    if (tableBottom > 0) break;
  }

  const found = tableBottom > 0;
  const searchFrom = found ? tableBottom + 2 : Math.floor(H * 0.35);

  // 2) Dòng nhãn: cụm hàng có mực đầu tiên dưới bảng.
  const hasInkRow = (y: number) => rowInk[y] >= 3;
  // Đường kẻ nghiêng còn "đuôi" dưới cửa sổ vừa tìm: bỏ qua mực liền sau bảng, chỉ nhận hàng chữ đầu tiên sau một khoảng trống.
  const tailGap = Math.max(6, Math.round(H * 0.012));
  let labelTop = -1;
  let blankRun = found ? 0 : tailGap;
  for (let y = searchFrom; y < H; y++) {
    if (hasInkRow(y)) {
      if (blankRun >= tailGap) {
        labelTop = y;
        break;
      }
      blankRun = 0;
    } else blankRun++;
  }

  const fallback = (): ScanLayout => ({
    columns: (["KHTH", "HEAD", "PREPARER"] as const).map((role, i) => ({
      role,
      box: { x: 0.08 + i * 0.28, y: 0.4, w: 0.28, h: 0.22 },
    })),
    headerBox: HEADER_BOX,
    confidence: "low",
  });
  if (labelTop === -1) return fallback();

  // Dòng nhãn kéo dài tới khi có ≥ 2 hàng trống liên tiếp (nhãn in đậm cao ~ 14–20 px ở bề ngang 900).
  // Nhãn in cao tối đa ~2,4% trang: giới hạn để nét ký chạm sát nhãn không bị tính là một phần của nhãn.
  const blankGap = Math.max(3, Math.round(H * 0.004));
  let labelBottom = labelTop;
  let blank = 0;
  for (let y = labelTop; y < Math.min(H, labelTop + Math.round(H * 0.024)); y++) {
    if (hasInkRow(y)) {
      labelBottom = y;
      blank = 0;
    } else if (++blank > blankGap) break;
  }

  // 3) Số ô ký = số cụm chữ trên dòng nhãn (cụm cách nhau ≥ 2% bề ngang; khoảng cách giữa các từ trong một nhãn chỉ ~1%).
  const labelCols: boolean[] = new Array(W).fill(false);
  for (let x = x0; x < x1; x++) {
    for (let y = labelTop; y <= labelBottom; y++) {
      if (isInk(x, y)) {
        labelCols[x] = true;
        break;
      }
    }
  }
  const groups = runs(labelCols, Math.round(W * 0.02));
  // Chữ ký/nét nháy sát nhãn có thể tách một nhãn thành nhiều cụm: gộp cặp gần nhau nhất cho tới khi còn tối đa 3 cụm.
  while (groups.length > 3) {
    let best = 0;
    for (let i = 1; i < groups.length - 1; i++) if (groups[i + 1][0] - groups[i][1] < groups[best + 1][0] - groups[best][1]) best = i;
    groups.splice(best, 2, [groups[best][0], groups[best + 1][1]]);
  }
  const role = ROLES_BY_COUNT[groups.length];
  if (!role) return fallback();

  // 4) Hết khối ký khi gặp khoảng trống lớn (≥ 6% chiều cao) sau nhãn.
  const endGap = Math.round(H * 0.06);
  let blockBottom = labelBottom;
  let gap = 0;
  for (let y = labelBottom + 1; y < H; y++) {
    if (hasInkRow(y)) {
      blockBottom = y;
      gap = 0;
    } else if (++gap > endGap) break;
  }

  // 5) Chia cột theo trung điểm giữa tâm các cụm nhãn, rồi siết lại theo vùng có mực thật (bỏ đốm lẻ).
  const centers = groups.map(([a, b]) => (a + b) / 2);
  const top = Math.min(H - 1, labelBottom + 2);
  // Ranh giới hai cột = giữa khoảng trống rộng nhất (không có mực ở khối ký) nằm giữa tâm hai nhãn; không có thì trung điểm.
  const blockInk = (x: number) => {
    let c = 0;
    for (let y = top; y <= blockBottom; y++) if (isInk(x, y)) c++;
    return c;
  };
  const splitBetween = (a: number, b: number) => {
    let bestStart = -1;
    let bestLen = 0;
    let runStart = -1;
    for (let x = Math.round(a); x <= Math.round(b) + 1; x++) {
      const empty = x <= b && blockInk(x) < 2;
      if (empty && runStart === -1) runStart = x;
      if (!empty && runStart !== -1) {
        if (x - runStart > bestLen) {
          bestLen = x - runStart;
          bestStart = runStart;
        }
        runStart = -1;
      }
    }
    return bestLen >= 3 ? Math.round(bestStart + bestLen / 2) : Math.round((a + b) / 2);
  };
  const bounds = [x0, ...centers.slice(0, -1).map((c, i) => splitBetween(c, centers[i + 1])), x1];

  const columns: SignatureColumn[] = [];
  for (let i = 0; i < groups.length; i++) {
    const cx0 = bounds[i];
    const cx1 = bounds[i + 1];
    let minX = Infinity;
    let maxX = -1;
    let minY = Infinity;
    let maxY = -1;
    for (let y = top; y <= blockBottom; y++) {
      let rowCount = 0;
      for (let x = cx0; x < cx1; x++) if (isInk(x, y)) rowCount++;
      if (rowCount < 2) continue; // đốm lẻ không phải nét ký
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    if (maxY === -1) {
      // Ô ký còn trống (chưa ký): vẫn trả vùng nhỏ để người dùng thấy và bỏ chọn.
      columns.push({ role: role[i], box: { x: cx0 / W, y: top / H, w: (cx1 - cx0) / W, h: Math.max(0.04, (blockBottom - top) / H) } });
      continue;
    }
    for (let x = cx0; x < cx1; x++) {
      let colCount = 0;
      for (let y = minY; y <= maxY; y++) if (isInk(x, y)) colCount++;
      if (colCount < 2) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    const pad = Math.round(W * 0.008);
    const bx0 = Math.max(0, minX - pad);
    const bx1 = Math.min(W - 1, maxX + pad);
    const by0 = Math.max(0, minY - pad);
    const by1 = Math.min(H - 1, maxY + pad);
    columns.push({ role: role[i], box: { x: bx0 / W, y: by0 / H, w: (bx1 - bx0 + 1) / W, h: (by1 - by0 + 1) / H } });
  }

  return { columns, headerBox: HEADER_BOX, confidence: found ? "high" : "low" };
}

/** RGBA → ảnh xám (độ sáng) dùng cho `detectSignatureLayout`. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return { width, height, data };
}

/**
 * [DEV-145/FE-72] Xử lý CHỮ nhận dạng (OCR) từ bản scan giấy đề xuất: lấy dòng tên khoa/phòng ở đầu giấy, khớp với danh sách
 * khoa/phòng, và làm sạch tên người ký in dưới chữ ký. Hàm thuần (không đụng trình duyệt/OCR) để test được.
 * Kết quả chỉ là GỢI Ý: người dùng luôn xem lại trước khi lưu.
 */

export interface OcrWord {
  text: string;
  confidence: number;
  x0: number;
}

export interface OcrLine {
  text: string;
  /** 0–100 (trung bình các từ). */
  confidence: number;
  words: OcrWord[];
}

export interface DepartmentRef {
  _id: string;
  name: string;
  code: string;
  shortName?: string;
}

/** Chữ hoa không dấu, bỏ mọi ký tự không phải chữ/số ("Đ"→"D"): dùng để so khớp bỏ qua dấu/khoảng trắng/gạch nối. */
export function normalizeVi(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/* ===============================
   TÊN KHOA/PHÒNG Ở ĐẦU GIẤY
=============================== */

const DEPARTMENT_PREFIXES = ["KHOA", "PHONG", "TRUNGTAM", "TTYT", "BAN", "DONVI"];
/** "Độc" mở đầu "Độc lập - Tự do - Hạnh phúc" (cột bên phải): dòng khoa/phòng nằm bên trái nên cắt ở đây nếu ảnh cắt lấn sang. */
const RIGHT_COLUMN_START = "DOC";

/**
 * Dòng tên khoa/phòng: dòng NGAY DƯỚI dòng "BỆNH VIỆN …". Không thấy dòng bệnh viện thì lấy dòng đầu tiên bắt đầu bằng
 * KHOA/PHÒNG/… Trả `null` nếu không tìm được.
 */
export function departmentLineFromOcr(lines: OcrLine[]): string | null {
  const clean = (line: OcrLine): string => {
    const kept: string[] = [];
    for (const w of line.words.length > 0 ? line.words.map((x) => x.text) : words(line.text)) {
      const n = normalizeVi(w);
      if (kept.length >= 2 && n === RIGHT_COLUMN_START) break; // chỉ cắt khi đã có chữ ở bên trái
      kept.push(w);
    }
    // Bỏ nhiễu đứng trước tiền tố khoa/phòng ("Ỉ PHÒNG TCKT", "- PHÒNG TCKT").
    const prefixAt = kept.findIndex((w) => DEPARTMENT_PREFIXES.includes(normalizeVi(w)));
    const body = prefixAt > 0 ? kept.slice(prefixAt) : kept;
    return body.join(" ").replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "").trim();
  };

  const hospitalAt = lines.findIndex((l) => {
    const n = normalizeVi(l.text);
    return n.includes("BENHVIEN") || n.includes("YHCT") || n.includes("PHCN");
  });
  const isDepartment = (text: string) => DEPARTMENT_PREFIXES.some((p) => normalizeVi(text.split(/\s+/)[0] ?? "") === p);

  if (hospitalAt !== -1) {
    for (let i = hospitalAt + 1; i < Math.min(lines.length, hospitalAt + 3); i++) {
      const text = clean(lines[i]);
      if (text.length >= 3 && isDepartment(text)) return text;
    }
  }
  for (const line of lines) {
    const text = clean(line);
    if (text.length >= 3 && isDepartment(text)) return text;
  }
  return null;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const similarity = (a: string, b: string) => (a && b ? 1 - levenshtein(a, b) / Math.max(a.length, b.length) : 0);

/** Bỏ tiền tố "Khoa"/"Phòng"/… ở đầu một tên (dạng chữ thường, còn dấu). */
function stripPrefixWords(text: string): string[] {
  const parts = words(text);
  return parts.length > 1 && DEPARTMENT_PREFIXES.includes(normalizeVi(parts[0])) ? parts.slice(1) : parts;
}

/** Các dạng viết của một khoa/phòng mà giấy có thể in: mã, mã bỏ chữ K/P đầu, tên bỏ "Khoa/Phòng", từ đầu + chữ cái đầu các từ sau, chữ cái đầu mọi từ. */
function departmentKeys(d: DepartmentRef): string[] {
  const keys = new Set<string>();
  const code = normalizeVi(d.code);
  if (code) {
    keys.add(code);
    if (code.length > 3 && (code[0] === "K" || code[0] === "P")) keys.add(code.slice(1));
  }
  for (const label of [d.name, d.shortName ?? ""]) {
    const parts = stripPrefixWords(label).map(normalizeVi).filter(Boolean);
    if (parts.length === 0) continue;
    keys.add(parts.join(""));
    if (parts.length > 1) {
      keys.add(parts[0] + parts.slice(1).map((p) => p[0]).join(""));
      keys.add(parts.map((p) => p[0]).join(""));
    }
  }
  keys.delete("");
  return [...keys];
}

export interface DepartmentMatch {
  department: DepartmentRef;
  score: number;
}

const MIN_MATCH_SCORE = 0.78;
const MIN_MATCH_MARGIN = 0.05;

/** Khớp dòng tên khoa/phòng OCR với danh sách khoa/phòng. `null` khi không chắc (người dùng chọn tay). */
export function matchDepartment(line: string, departments: DepartmentRef[]): DepartmentMatch | null {
  const query = normalizeVi(stripPrefixWords(line).join(""));
  if (query.length < 2) return null;
  const scored = departments
    .map((department) => ({ department, score: Math.max(0, ...departmentKeys(department).map((k) => similarity(query, k))) }))
    .sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  if (!best || best.score < MIN_MATCH_SCORE) return null;
  if (second && best.score - second.score < MIN_MATCH_MARGIN) return null;
  return best;
}

/* ===============================
   TÊN NGƯỜI KÝ
=============================== */

/** Chức danh in trước tên ("BS CKI. Lê Thị Kim Quý", "CN. Hồ Thị Thu Lan"). */
const TITLE_TOKENS = new Set(["BS", "BSCKI", "BSCKII", "CKI", "CKII", "THS", "TS", "PGS", "GS", "CN", "DS", "DSCKI", "DSCKII", "DD", "CNDD", "KTV", "HS", "KS", "CV"]);

/** Token toàn chức danh ghép liền ("BS.CKI.", "ThS.BS."): tách tham lam thành các chức danh đã biết. */
function isTitleToken(token: string): boolean {
  const n = normalizeVi(token);
  if (!n) return false;
  const parts = (rest: string): boolean => rest === "" || [...TITLE_TOKENS].some((t) => rest.startsWith(t) && parts(rest.slice(t.length)));
  return parts(n);
}

const VIET_VOWELS = new Set("AEIOUYaeiouy");
/** Dấu thanh/dấu mũ/móc của tiếng Việt (không có dấu ngoại như caron, tilde trên phụ âm…). */
const VIET_MARKS = new Set(["\u0300", "\u0301", "\u0302", "\u0303", "\u0306", "\u0309", "\u031b", "\u0323"]);

/** Từ chỉ gồm chữ cái tiếng Việt hợp lệ: dấu chỉ nằm trên nguyên âm (loại "Ñộ", "Šá"… do OCR đọc nhầm nét ký). */
function isVietnameseWord(word: string): boolean {
  for (const ch of word) {
    if (ch === "\u0111" || ch === "\u0110" || ch === "\u0027" || ch === "\u2019" || ch === "-") continue; // đ, Đ, nháy, gạch nối
    const [base, ...marks] = ch.normalize("NFD");
    if (!/^[A-Za-z]$/.test(base)) return false;
    if (marks.length > 0 && (!VIET_VOWELS.has(base) || !marks.every((m) => VIET_MARKS.has(m)))) return false;
  }
  return true;
}

/** Bỏ chức danh, ký tự nhiễu; trả tên (≥ 2 từ) hoặc "" nếu không ra dạng một tên người. */
export function cleanSignerName(raw: string): string {
  const tokens = words(raw.replace(/[|_\\/<>~^*=+(){}[\]"“”‘’`´«»]+/g, " "));
  let start = 0;
  // Chức danh kết thúc bằng dấu chấm ("BS.", "CKI.", "ThS."); chữ lót có chấm ("Nguyễn V. An") KHÔNG phải chức danh.
  for (let i = 0; i < Math.min(6, tokens.length - 1); i++) if (/\.$/.test(tokens[i]) && isTitleToken(tokens[i])) start = i + 1;
  while (start < tokens.length - 1 && isTitleToken(tokens[start])) start++;
  const name = tokens
    .slice(start)
    .map((t) => t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""))
    .filter((t) => /^[\p{L}'’-]{2,}$/u.test(t) && isVietnameseWord(t));
  return name.length >= 2 && name.length <= 8 ? name.join(" ") : "";
}

export interface SignerNameGuess {
  name: string;
  confidence: number;
}

/** Tên người Việt thường ≥3 từ; kết quả ngắn hơn hay là đọc thiếu chữ nên chỉ nhận khi độ tin cậy rất cao. */
const MIN_NAME_CONFIDENCE = 70;
const MIN_SHORT_NAME_CONFIDENCE = 90;
const MIN_NAME_WORDS = 3;

/**
 * Chọn tên người ký từ các dòng OCR của ô ký: tên in nằm DƯỚI nét ký nên xét từ dòng thấp nhất lên; bỏ dòng nhiễu (độ tin
 * cậy thấp / không ra dạng tên / quá ngắn). `null` khi không có dòng nào đủ tin cậy — thà để trống cho người dùng gõ còn hơn điền sai.
 */
export function signerNameFromOcr(lines: OcrLine[]): SignerNameGuess | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.confidence < MIN_NAME_CONFIDENCE) continue;
    const name = cleanSignerName(line.text);
    if (!name) continue;
    if (name.split(" ").length < MIN_NAME_WORDS && line.confidence < MIN_SHORT_NAME_CONFIDENCE) continue;
    return { name, confidence: line.confidence };
  }
  return null;
}

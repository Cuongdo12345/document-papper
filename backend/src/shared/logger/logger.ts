/**
 * LOGGER CHUNG (DEV-144 đợt 4) — thay cho `console.*` rải rác ở service/cron/config.
 *
 * Cố ý nhỏ và KHÔNG thêm thư viện (pino/winston): backend chạy 1 tiến trình cho 1 đơn vị, chưa có hạ tầng gom
 * log tập trung. Khi cần, đổi phần ruột của file này là đủ, nơi gọi không phải sửa.
 *
 * Hai chế độ:
 *   - NODE_ENV=production: MỖI DÒNG LÀ 1 JSON `{ time, level, msg, err?, details? }`. `Error` được tách thành
 *     `{ name, message, stack }` (JSON.stringify trực tiếp 1 Error ra `{}` nên trước đây log lỗi mất sạch nội dung).
 *   - Còn lại (dev/test): gọi thẳng `console.*` với ĐÚNG đối số truyền vào, giống hệt trước khi có logger —
 *     test đang `jest.spyOn(console, "error")` vẫn bắt được, đọc log ở terminal vẫn như cũ.
 *
 * Mức log: env `LOG_LEVEL` = debug | info | warn | error | silent (mặc định `info`).
 * Quy ước dùng: `logger.error` cho lỗi cần người xem; `logger.warn` cho việc bỏ qua có chủ đích / dữ liệu lạ;
 * `logger.info` cho mốc vận hành (kết nối DB, cron chạy). KHÔNG log mật khẩu, token, nội dung OTP.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_RANK: Record<LogLevel | "silent", number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const currentThreshold = (): number => {
  const raw = (process.env.LOG_LEVEL ?? "info").toLowerCase();
  return raw in LEVEL_RANK ? LEVEL_RANK[raw as LogLevel | "silent"] : LEVEL_RANK.info;
};

const serializeError = (err: Error) => ({ name: err.name, message: err.message, stack: err.stack });

const toJsonLine = (level: LogLevel, message: string, details: unknown[]): string => {
  const entry: Record<string, unknown> = { time: new Date().toISOString(), level, msg: message };
  const extra: unknown[] = [];
  for (const item of details) {
    if (item instanceof Error && entry.err === undefined) entry.err = serializeError(item);
    else extra.push(item instanceof Error ? serializeError(item) : item);
  }
  if (extra.length) entry.details = extra.length === 1 ? extra[0] : extra;
  try {
    return JSON.stringify(entry);
  } catch {
    // Đối tượng vòng (circular) — vẫn phải ghi được dòng log.
    return JSON.stringify({ time: entry.time, level, msg: message, details: "[không serialize được]" });
  }
};

const write = (level: LogLevel, message: string, details: unknown[]) => {
  if (LEVEL_RANK[level] < currentThreshold()) return;

  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  if (process.env.NODE_ENV === "production") {
    sink(toJsonLine(level, message, details));
  } else {
    sink(message, ...details);
  }
};

export const logger = {
  debug: (message: string, ...details: unknown[]) => write("debug", message, details),
  info: (message: string, ...details: unknown[]) => write("info", message, details),
  warn: (message: string, ...details: unknown[]) => write("warn", message, details),
  error: (message: string, ...details: unknown[]) => write("error", message, details),
};

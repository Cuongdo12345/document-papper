/**
 * DEV-144 đợt 4 — logger chung.
 * Ngoài production: gọi console.* với ĐÚNG đối số (để test cũ spy console vẫn chạy).
 * Production: 1 dòng JSON, Error tách thành name/message/stack.
 */
import { logger } from "../logger";

const ENV_KEYS = ["NODE_ENV", "LOG_LEVEL"] as const;

describe("logger", () => {
  const saved: Record<string, string | undefined> = {};
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    ENV_KEYS.forEach((k) => (saved[k] = process.env[k]));
    delete process.env.LOG_LEVEL;
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => {
    ENV_KEYS.forEach((k) => {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    });
    jest.restoreAllMocks();
  });

  describe("ngoài production", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("error/warn/info gọi đúng console.* với nguyên đối số", () => {
      const err = new Error("hỏng");
      logger.error("[x] lỗi", err);
      logger.warn("[x] cảnh báo", { id: 1 });
      logger.info("[x] thông tin");

      expect(errorSpy).toHaveBeenCalledWith("[x] lỗi", err);
      expect(warnSpy).toHaveBeenCalledWith("[x] cảnh báo", { id: 1 });
      expect(logSpy).toHaveBeenCalledWith("[x] thông tin");
    });

    it("debug bị ẩn ở mức mặc định (info)", () => {
      logger.debug("chi tiết");
      expect(logSpy).not.toHaveBeenCalled();
    });
  });

  describe("production", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it("ghi 1 dòng JSON, Error được tách name/message/stack", () => {
      logger.error("[cron] thất bại", new TypeError("boom"));

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const line = JSON.parse(errorSpy.mock.calls[0][0] as string);
      expect(line.level).toBe("error");
      expect(line.msg).toBe("[cron] thất bại");
      expect(line.err).toMatchObject({ name: "TypeError", message: "boom" });
      expect(typeof line.err.stack).toBe("string");
      expect(new Date(line.time).toString()).not.toBe("Invalid Date");
    });

    it("đối số thường nằm ở `details`; nhiều Error thì cái đầu là `err`, còn lại vào `details`", () => {
      logger.warn("[x] lạ", { userId: "u1" });
      expect(JSON.parse(warnSpy.mock.calls[0][0] as string).details).toEqual({ userId: "u1" });

      logger.error("[x] hai lỗi", new Error("một"), new Error("hai"));
      const line = JSON.parse(errorSpy.mock.calls[0][0] as string);
      expect(line.err.message).toBe("một");
      expect(line.details.message).toBe("hai");
    });

    it("đối tượng vòng không làm hỏng log", () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      logger.warn("[x] vòng", circular);

      const line = JSON.parse(warnSpy.mock.calls[0][0] as string);
      expect(line.msg).toBe("[x] vòng");
      expect(line.details).toBe("[không serialize được]");
    });
  });

  describe("LOG_LEVEL", () => {
    it("warn: ẩn info, vẫn ghi warn/error", () => {
      process.env.LOG_LEVEL = "warn";
      logger.info("a");
      logger.warn("b");
      logger.error("c");
      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("silent: tắt hết; giá trị lạ → quay về info", () => {
      process.env.LOG_LEVEL = "silent";
      logger.error("c");
      expect(errorSpy).not.toHaveBeenCalled();

      process.env.LOG_LEVEL = "khong-hop-le";
      logger.info("d");
      expect(logSpy).toHaveBeenCalledTimes(1);
    });

    it("debug: bật được khi đặt LOG_LEVEL=debug", () => {
      process.env.LOG_LEVEL = "debug";
      logger.debug("chi tiết");
      expect(logSpy).toHaveBeenCalledTimes(1);
    });
  });
});

import mongoose from "mongoose";
import { flushPerformanceLogBuffer } from "../../shared/performance/performanceLogBuffer";
import { logger } from "../../shared/logger/logger";

/**
 * Đăng ký các event listener cho kết nối MongoDB để log rõ ràng trạng thái kết nối, lỗi, ngắt kết nối và tái kết nối. Điều này giúp dev dễ dàng theo dõi và debug trong cả môi trường development và production.
 * Các event được đăng ký bao gồm:
 * - connected: khi kết nối thành công
 * - error: khi có lỗi kết nối
 * disconnected: khi kết nối bị ngắt    
 * - reconnected: khi kết nối được tái thiết lập sau khi bị ngắt
 * Việc đăng ký event này nên được thực hiện ngay sau khi gọi connectDB() để đảm bảo rằng tất cả các trạng thái kết nối đều được log rõ ràng.
 */
export const registerMongoShutdown = () => {
  const shutdown = async () => {
    try {
      // Flush nốt buffer performance log còn kẹt trong RAM (xem
      // `performanceLogBuffer.ts` — log được gom batch, chỉ ghi DB mỗi 10s
      // hoặc khi đủ 50 bản ghi) trước khi đóng kết nối, tránh mất log của
      // vài request cuối cùng trước lúc server tắt.
      await flushPerformanceLogBuffer();
      await mongoose.connection.close();
      logger.info("🛑 MongoDB connection closed");
      process.exit(0);
    } catch (err) {
      logger.error("Error closing MongoDB:", err);
      process.exit(1);
    }
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
};
/** @type {import('ts-jest').JestConfigWithTsJest} */
// MỚI (DEV-048, 2026-09-12) — config RIÊNG cho test HTTP/E2E (supertest +
// mongodb-memory-server), TÁCH KHỎI `jest.config.js` (unit test, mock DB):
//   - `testMatch` chỉ khớp đúng thư mục `__tests__/e2e/`, đuôi `.e2e-test.ts`
//     (KHÔNG phải `.test.ts`) — để `npx jest`/`npm test` (unit, nhanh) không
//     vô tình chạy cả E2E (chậm hơn nhiều — khởi động MongoDB in-memory).
//   - `maxWorkers: 2` + `workerIdleMemoryLimit` (DEV-136, 2026-12-07) — mỗi file E2E
//     tự khởi động 1 MongoMemoryReplSet riêng. Trước đây `maxWorkers: 1` khiến Jest
//     chạy TẤT CẢ trong 1 tiến trình (in-band, không có worker để khởi động lại):
//     heap tăng ~35 MB/bộ (722 MB → 1980 MB sau 40 bộ) rồi tràn "heap out of memory"
//     ở bộ thứ ~41 khi chạy trọn bộ 46 bộ. Dùng 2 worker + giới hạn bộ nhớ khi nhàn
//     rỗi → worker nào vượt ngưỡng sẽ được Jest khởi động lại sau khi xong 1 bộ, heap
//     không tích luỹ nữa. Mỗi bộ có DB in-memory riêng nên chạy song song an toàn
//     (file ghi vào `uploads/` có tiền tố riêng). Đo: 46/46 bộ, 531 test PASS, ~4 phút 20 giây.
//   - `testTimeout` cao hơn hẳn unit test — khởi động MongoDB in-memory +
//     nhiều request HTTP thật/1 test chậm hơn unit test (mock) đáng kể.
// BR-09 (DEV-097): cố định giờ VN cho test — xem `jest.config.js`.
process.env.TZ = "Asia/Ho_Chi_Minh";

module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/src/__tests__/e2e"],
  testMatch: ["**/*.e2e-test.ts"],
  maxWorkers: 2,
  workerIdleMemoryLimit: "900MB",
  testTimeout: 60_000,
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }],
  },
};

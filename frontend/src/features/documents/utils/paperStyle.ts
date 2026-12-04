import type { CSSProperties } from "react";

/**
 * Font giống giấy thật (Times New Roman). KHÔNG dùng `font-serif` của Tailwind: stack mặc định của nó ưu tiên
 * Georgia/Cambria, các font này không hỗ trợ đủ dấu tiếng Việt nên dấu bị lệch khỏi chữ (đã thấy trên ảnh chụp).
 */
export const PAPER_FONT: CSSProperties = { fontFamily: '"Times New Roman", Times, "Liberation Serif", "Tinos", serif' };

/** Thụt đầu dòng theo `indent` của mô hình (0 sát lề, 1 thụt đoạn, 2 thụt mục con, 3 thụt sâu — nơi nhận). */
export const INDENT_STYLE: Record<0 | 1 | 2 | 3, CSSProperties> = {
  0: {},
  1: { textIndent: "2rem" },
  2: { paddingLeft: "2.5rem" },
  3: { paddingLeft: "10rem" },
};

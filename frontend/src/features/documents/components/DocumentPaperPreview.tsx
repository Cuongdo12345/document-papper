import type { ReactNode } from "react";
import type { PaperBlock, PaperModel } from "@/types/document.types";
import { INDENT_STYLE, PAPER_FONT } from "@/features/documents/utils/paperStyle";

/**
 * [DEV-126/FE-49] Vẽ bản giấy theo mẫu giấy của bệnh viện từ `PaperModel` do backend trả về
 * (`GET /documents/:id/paper`). PDF xuất ra dùng CHUNG mô hình đó nên hai bản luôn khớp; frontend KHÔNG
 * giữ câu chữ của mẫu giấy. Tờ giấy luôn nền trắng, chữ đen (cả khi app ở giao diện tối) như giấy thật.
 */

function PaperBlockView({ block }: { block: PaperBlock }) {
  if (block.type === "table") {
    return (
      <table className="my-3 w-full border-collapse text-[0.95em]">
        <thead>
          <tr>
            {block.headers.map((h, i) => (
              <th key={i} className="border border-black px-2 py-1 text-center font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} className={`border border-black px-2 py-1 ${c === 0 || c === 2 ? "text-center" : "text-left"}`}>
                  {cell || " "}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <p style={INDENT_STYLE[block.indent]} className={block.spaceBefore ? "mt-3" : "mt-0.5"}>
      {block.text}
    </p>
  );
}

/**
 * `children` (nếu có) thay phần nội dung giữa tiêu đề và khối ký — dùng cho chế độ sửa trực tiếp
 * (`DocumentPaperEditor`, DEV-128/FE-51) để giữ NGUYÊN khung giấy (đầu trang, tiêu đề, khối ký).
 */
export function DocumentPaperPreview({ paper, children }: { paper: PaperModel; children?: ReactNode }) {
  const { headerLeft, headerRight } = paper;
  return (
    <div
      data-testid="document-paper"
      style={PAPER_FONT}
      className="mx-auto max-w-3xl rounded-md border border-border bg-white px-8 py-8 text-[14px] leading-relaxed text-black shadow-sm"
    >
      <div className="grid grid-cols-[45%_55%] gap-2 text-center">
        <div>
          <p>{headerLeft.org}</p>
          <p className="font-bold underline">{headerLeft.unit}</p>
        </div>
        <div>
          <p className="font-bold">{headerRight.national}</p>
          <p className="font-bold underline">{headerRight.motto}</p>
          {headerRight.placeDate && <p className="mt-1.5 italic">{headerRight.placeDate}</p>}
        </div>
      </div>

      <h3 className="mt-6 text-center text-[15px] font-bold">{paper.title}</h3>
      {paper.subtitle && (
        // Biên bản: một gạch ngắn bên dưới tiêu đề phụ, vị trí theo tỉ lệ do backend tính từ mẫu gốc — DEV-141.
        <div className="relative mx-auto mt-0.5 w-fit text-center font-bold" data-testid="paper-subtitle">
          <p>{paper.subtitle}</p>
          {paper.subtitleRule && (
            <div className="relative mt-0.5 h-0 w-full" aria-hidden="true">
              <div
                data-testid="paper-subtitle-rule"
                className="absolute top-0 border-t border-black"
                style={{ left: `${paper.subtitleRule.from * 100}%`, width: `${(paper.subtitleRule.to - paper.subtitleRule.from) * 100}%` }}
              />
            </div>
          )}
        </div>
      )}

      <div className="mt-5">
        {children ?? paper.blocks.map((b, i) => <PaperBlockView key={i} block={b} />)}
      </div>

      <div className="mt-10 flex">
        {paper.signers.map((s, i) => {
          const signature = paper.signatures?.[i];
          return (
            <div key={i} className="flex-1 text-center">
              <p className={paper.signersBold ? "font-bold" : ""}>{s}</p>
              {signature && (
                // Chữ ký đã chọn từ thư viện (DEV-145/FE-72): ảnh PNG nền trong suốt, in ngay dưới nhãn như trên PDF.
                <img
                  src={signature.dataUri}
                  alt={`Chữ ký: ${signature.signerName}`}
                  data-testid={`paper-signature-${paper.signerSlots?.[i] ?? i}`}
                  className="mx-auto mt-1 max-h-[90px] max-w-[150px] object-contain"
                />
              )}
            </div>
          );
        })}
      </div>
      {!paper.signatures?.some(Boolean) && (
        <p className="mt-16 text-center text-xs italic text-neutral-500">(Khoảng trống để ký tên và đóng dấu khi in)</p>
      )}
    </div>
  );
}

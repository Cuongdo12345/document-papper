import { useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const PRE_CLASS = "mb-3 overflow-x-auto rounded-md border border-border bg-muted p-3 font-mono text-[12px] text-foreground";

/**
 * DEV-075/FE-26 — mapping thủ công heading/table/code/link sang token màu +
 * type scale SẴN CÓ của project (`text-foreground`, `text-muted-foreground`,
 * `border-border`, `bg-muted`, `text-primary`...) — KHÔNG cài thêm
 * `@tailwindcss/typography` (`prose` class) vì đó là dependency thứ 3 ngoài
 * phạm vi đã duyệt (chỉ `react-markdown` + `remark-gfm`, xem `DEV-075.md`).
 */
const components: Components = {
  h1: ({ children }) => <h1 className="mb-4 text-2xl font-bold text-foreground">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-6 mb-3 text-xl font-semibold text-foreground">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-5 mb-2 text-lg font-semibold text-foreground">{children}</h3>,
  h4: ({ children }) => <h4 className="mt-4 mb-2 text-base font-semibold text-foreground">{children}</h4>,
  p: ({ children }) => <p className="mb-3 text-sm leading-relaxed text-foreground">{children}</p>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="mb-3 list-inside list-disc space-y-1 text-sm text-foreground">{children}</ul>,
  ol: ({ children }) => <ol className="mb-3 list-inside list-decimal space-y-1 text-sm text-foreground">{children}</ol>,
  li: ({ children }) => <li className="text-sm text-foreground">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="mb-3 border-l-2 border-border pl-3 text-sm text-muted-foreground italic">{children}</blockquote>
  ),
  hr: () => <hr className="my-6 border-border" />,
  code: ({ children, className }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      // DEV-124: `[overflow-wrap:anywhere]` — đường dẫn dài trong ô bảng được ngắt dòng thay vì bóp các cột khác.
      <code className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[12px] text-foreground [overflow-wrap:anywhere]">{children}</code>
    ),
  pre: ({ children }) => <pre className={PRE_CLASS}>{children}</pre>,
  table: ({ children }) => (
    <div className="mb-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted">{children}</thead>,
  th: ({ children }) => <th className="border border-border px-2 py-1 text-left font-semibold text-foreground">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2 py-1 text-foreground">{children}</td>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
};

/**
 * DEV-124 — nhận ngôn ngữ (VD "mermaid" từ ```mermaid) + nội dung của 1 khối
 * code; trả `null` để dùng hiển thị mặc định.
 */
export type CodeBlockRenderer = (language: string | undefined, code: string) => ReactNode | null;

/** Đủ dùng cho cây hast mà react-markdown truyền qua prop `node` (không cần import gói `hast`). */
interface HastLike {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastLike[];
}

const textOf = (node: HastLike): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("");

/** Đọc ngôn ngữ + nội dung khi `<pre>` bọc đúng 1 `<code>`; ngược lại `null`. */
function readCodeBlock(preNode: unknown): { language: string | undefined; code: string } | null {
  const code = (preNode as HastLike | undefined)?.children?.find((c) => c.type === "element" && c.tagName === "code");
  if (!code) return null;
  const className = code.properties?.className;
  const languageClass = Array.isArray(className)
    ? className.find((c): c is string => typeof c === "string" && c.startsWith("language-"))
    : undefined;
  return { language: languageClass?.slice("language-".length), code: textOf(code).replace(/\n$/, "") };
}

interface ProjectDocMarkdownProps {
  content: string;
  /** DEV-124 — tuỳ chọn: hiển thị riêng một số khối code (VD vẽ sơ đồ Mermaid). Nên truyền hàm ổn định (khai báo ngoài component). */
  renderCodeBlock?: CodeBlockRenderer;
}

/** DEV-075/FE-26 — render markdown thô (GFM: bảng/strikethrough/task-list) từ `GET /api/project-docs/:id`. */
export function ProjectDocMarkdown({ content, renderCodeBlock }: ProjectDocMarkdownProps) {
  const mergedComponents = useMemo<Components>(() => {
    if (!renderCodeBlock) return components;
    return {
      ...components,
      pre: ({ node, children }) => {
        const block = readCodeBlock(node);
        const custom = block ? renderCodeBlock(block.language, block.code) : null;
        return custom ?? <pre className={PRE_CLASS}>{children}</pre>;
      },
    };
  }, [renderCodeBlock]);

  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={mergedComponents}>
      {content}
    </ReactMarkdown>
  );
}

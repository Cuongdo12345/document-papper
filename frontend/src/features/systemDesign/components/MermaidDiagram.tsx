import { useEffect, useId, useState } from "react";
import { useUIStore } from "@/stores/uiStore";

type MermaidApi = (typeof import("mermaid"))["default"];

let mermaidPromise: Promise<MermaidApi> | null = null;

/**
 * Tải `mermaid` (thư viện lớn) MỘT lần, chỉ khi thực sự có sơ đồ cần vẽ — tách
 * chunk riêng qua dynamic import, không vào bundle chính.
 */
function loadMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= import("mermaid").then((m) => m.default);
  return mermaidPromise;
}

interface MermaidDiagramProps {
  /** Nội dung khối ```mermaid trong tài liệu. */
  code: string;
}

/**
 * DEV-124 — vẽ một sơ đồ Mermaid từ `docs/DATA_FLOW_DIAGRAMS.md`.
 * `securityLevel: "strict"`: Mermaid tự lọc HTML trong nhãn và tắt sự kiện
 * click trong sơ đồ, nên SVG trả về an toàn để chèn. Theme theo sáng/tối của
 * app. Vẽ lỗi (sai cú pháp) thì hiện lỗi kèm mã gốc thay vì làm trắng trang.
 */
export function MermaidDiagram({ code }: MermaidDiagramProps) {
  const theme = useUIStore((s) => s.theme);
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // id của Mermaid phải là CSS selector hợp lệ — bỏ ký tự ":" mà useId sinh ra.
    const renderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}-${theme}`;

    loadMermaid()
      .then(async (mermaid) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: theme === "dark" ? "dark" : "default",
          // Sequence diagram rộng: giữ cỡ chữ tự nhiên, cuộn ngang trong khung thay vì thu nhỏ tới khó đọc.
          sequence: { useMaxWidth: false },
        });
        const result = await mermaid.render(renderId, code);
        if (!cancelled) {
          setSvg(result.svg);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [code, theme, reactId]);

  if (error) {
    return (
      <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3">
        <p className="mb-2 text-xs font-medium text-destructive">Không vẽ được sơ đồ: {error}</p>
        <pre className="overflow-x-auto font-mono text-[12px] text-foreground">{code}</pre>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="mb-4 rounded-md border border-border bg-muted p-4 text-xs text-muted-foreground">Đang vẽ sơ đồ...</div>
    );
  }

  return (
    <div
      className="mb-4 overflow-x-auto rounded-md border border-border bg-card p-4 [&_svg]:mx-auto"
      // SVG do Mermaid sinh ở securityLevel "strict" (đã lọc), nguồn là tài liệu trong repo.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

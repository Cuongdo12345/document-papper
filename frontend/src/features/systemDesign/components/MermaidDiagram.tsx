import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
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

const MIN_SCALE = 0.2;
const MAX_SCALE = 3;
/** Lề trong khung; cỡ nhỏ nhất khi thu theo CHIỀU CAO (chiều ngang luôn thu cho vừa khung, kể cả nhỏ hơn mức này). */
const PAD = 16;
const MIN_FIT_SCALE = 0.6;
const clampScale = (v: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, v));

/**
 * Khung xem sơ đồ: tự thu nhỏ cho vừa khung, KÉO bằng chuột để di chuyển, Ctrl + cuộn (hoặc nút +/−) để phóng to/thu nhỏ,
 * nhấp đúp hoặc nút "Vừa khung" để về khung nhìn ban đầu. Cuộn thường vẫn cuộn trang (không chặn). SVG do Mermaid sinh ra
 * (`securityLevel: "strict"`, nguồn là tài liệu trong repo) nên chèn bằng `dangerouslySetInnerHTML`.
 */
function DiagramViewer({ svg }: { svg: string }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const naturalSize = useRef({ w: 0, h: 0 });
  const drag = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const userMoved = useRef(false); // đã tự kéo/phóng thì khung đổi cỡ không tự "vừa khung" lại nữa
  const [view, setView] = useState({ scale: 1, x: PAD, y: PAD });
  const [height, setHeight] = useState(320);
  const [dragging, setDragging] = useState(false);

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    const { w, h } = naturalSize.current;
    if (!viewport || !w || !h) return;
    const maxHeight = Math.max(320, window.innerHeight * 0.7);
    // Luôn vừa chiều NGANG khung (không tràn); chiều cao chỉ thu thêm tới MIN_FIT_SCALE, sơ đồ dài hơn thì kéo dọc để xem tiếp.
    const widthScale = Math.min(1, (viewport.clientWidth - PAD * 2) / w);
    const scale = Math.min(widthScale, Math.max(MIN_FIT_SCALE, (maxHeight - PAD * 2) / h));
    setHeight(Math.min(maxHeight, h * scale + PAD * 2));
    setView({ scale, x: Math.max(PAD, (viewport.clientWidth - w * scale) / 2), y: PAD });
    userMoved.current = false;
  }, []);

  // Mermaid đặt `max-width`/width theo %: cố định về cỡ tự nhiên (theo viewBox) để tính tỉ lệ thu phóng chính xác.
  useLayoutEffect(() => {
    const el = contentRef.current?.querySelector("svg");
    if (!el) return;
    const box = el.viewBox.baseVal;
    const rect = el.getBoundingClientRect();
    const w = box.width || rect.width;
    const h = box.height || rect.height;
    el.setAttribute("width", String(w));
    el.setAttribute("height", String(h));
    el.style.maxWidth = "none";
    naturalSize.current = { w, h };
    fit();
  }, [svg, fit]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!userMoved.current) fit();
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [fit]);

  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    userMoved.current = true;
    setView((v) => {
      const scale = clampScale(v.scale * factor);
      const k = scale / v.scale;
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, []);

  // Ctrl/⌘ + cuộn = phóng/thu quanh con trỏ. Phải gắn tay (passive: false) mới `preventDefault` được zoom của trình duyệt.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - rect.left, e.clientY - rect.top);
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  function zoomFromCenter(factor: number) {
    const viewport = viewportRef.current;
    if (viewport) zoomAt(factor, viewport.clientWidth / 2, height / 2);
  }

  return (
    <div className="mb-4 overflow-hidden rounded-md border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2 py-1">
        <span className="truncate text-xs text-muted-foreground">Kéo chuột để di chuyển · Ctrl + cuộn để phóng/thu · nhấp đúp để vừa khung</span>
        <div className="flex shrink-0 items-center gap-1">
          <Button type="button" variant="ghost" size="sm" aria-label="Thu nhỏ sơ đồ" onClick={() => zoomFromCenter(1 / 1.25)}>
            <ZoomOut />
          </Button>
          <span className="w-10 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {Math.round(view.scale * 100)}%
          </span>
          <Button type="button" variant="ghost" size="sm" aria-label="Phóng to sơ đồ" onClick={() => zoomFromCenter(1.25)}>
            <ZoomIn />
          </Button>
          <Button type="button" variant="ghost" size="sm" aria-label="Vừa khung" title="Vừa khung" onClick={fit}>
            <Maximize2 />
          </Button>
        </div>
      </div>
      <div
        ref={viewportRef}
        style={{ height }}
        role="group"
        aria-label="Khung xem sơ đồ — kéo để di chuyển, Ctrl và cuộn chuột để phóng to hoặc thu nhỏ"
        className={`relative w-full touch-none select-none overflow-hidden ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { startX: e.clientX, startY: e.clientY, originX: view.x, originY: view.y };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          userMoved.current = true;
          setView((v) => ({ ...v, x: d.originX + e.clientX - d.startX, y: d.originY + e.clientY - d.startY }));
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onDoubleClick={fit}
      >
        <div
          ref={contentRef}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: "0 0", width: "max-content" }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </div>
  );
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
          // Sequence diagram rộng: giữ cỡ tự nhiên rồi `DiagramViewer` tự thu cho vừa khung (kéo/phóng được).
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

  return <DiagramViewer svg={svg} />;
}

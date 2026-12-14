import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { AppModal } from "@/components/shared/AppModal";
import { Button } from "@/components/ui/button";
import { renderPageToCanvas } from "@/features/signatures/utils/pdfScan";
import type { NormBox } from "@/features/signatures/utils/scanLayout";

interface CropAdjustModalProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  title: string;
  initialBox: NormBox;
  onApply: (box: NormBox) => void;
  onClose: () => void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Cho người dùng kéo chuột vẽ lại vùng cắt khi dò tự động chưa chuẩn. Toạ độ trả về chuẩn hoá 0–1 theo trang. */
export function CropAdjustModal({ pdf, pageNumber, title, initialBox, onApply, onClose }: CropAdjustModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [box, setBox] = useState<NormBox>(initialBox);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    renderPageToCanvas(pdf, pageNumber, 900).then((canvas) => {
      if (!cancelled) setImageUrl(canvas.toDataURL("image/jpeg", 0.85));
    });
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber]);

  const toNorm = (e: ReactPointerEvent) => {
    const rect = frameRef.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - rect.left) / rect.width), y: clamp01((e.clientY - rect.top) / rect.height) };
  };

  const onDown = (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = toNorm(e);
    const p = dragStart.current;
    setBox({ x: p.x, y: p.y, w: 0, h: 0 });
  };
  const onMove = (e: ReactPointerEvent) => {
    const s = dragStart.current;
    if (!s) return;
    const p = toNorm(e);
    setBox({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const onUp = () => {
    dragStart.current = null;
  };

  const valid = box.w > 0.02 && box.h > 0.01;

  return (
    <AppModal
      open
      onClose={onClose}
      title={title}
      description="Kéo chuột trên ảnh để vẽ lại khung cắt: gồm nét chữ ký và tên in bên dưới."
      size="xl"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="button" size="sm" disabled={!valid} onClick={() => onApply(box)}>
            Cắt lại theo khung này
          </Button>
        </>
      }
    >
      <div className="max-h-[70vh] overflow-auto">
        {imageUrl ? (
          <div
            ref={frameRef}
            className="relative mx-auto w-full max-w-[900px] cursor-crosshair touch-none select-none"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          >
            <img src={imageUrl} alt={`Trang ${pageNumber} của bản scan`} className="block w-full" draggable={false} />
            <div
              data-testid="crop-box"
              className="pointer-events-none absolute border-2 border-primary bg-primary/15"
              style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
            />
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Đang vẽ trang…</p>
        )}
      </div>
    </AppModal>
  );
}

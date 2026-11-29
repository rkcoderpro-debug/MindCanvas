import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

export const PDF_PAGE_SCALE = 1.35;

export function pdfCanvasSize(width: number, height: number, pixelRatio: number) {
  const density = Math.min(pixelRatio, 4096 / Math.max(width, height), Math.sqrt(6000000 / (width * height)));
  return { width: Math.max(1, Math.round(width * density)), height: Math.max(1, Math.round(height * density)) };
}

export default function PdfPageCanvas({ pdf, page, errorLabel }: { pdf: PDFDocumentProxy; page: number; errorLabel: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let active = true;
    let task: RenderTask | undefined;
    void (async () => {
      try {
        const source = await pdf.getPage(page);
        if (!active) return;
        const viewport = source.getViewport({ scale: PDF_PAGE_SCALE });
        const { width, height } = viewport;
        const dpr = window.devicePixelRatio || 1;
        const density = Math.min(dpr, Math.max(1.5, element.clientWidth * dpr / width));
        Object.assign(element, pdfCanvasSize(width, height, density));
        const context = element.getContext("2d");
        if (!context) throw new Error("PDF canvas unavailable");
        task = source.render({ canvas: element, canvasContext: context, viewport,
          transform: [element.width / width, 0, 0, element.height / height, 0, 0] });
        await task.promise;
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
      task?.cancel?.();
      element.width = 0;
      element.height = 0;
    };
  }, [pdf, page]);

  return failed ? <p className="document-error">{errorLabel}</p> : <canvas ref={canvas} aria-hidden="true"/>;
}

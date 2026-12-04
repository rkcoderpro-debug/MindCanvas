import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, MoveHorizontal, Plus, RefreshCw } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { listenCanvasFrameContext, listenCanvasPinch, type CanvasFrameContextHandler, type CanvasFrameZoomHandler } from "../lib/canvasFrameZoom";
import { DOCX_FRAME_HTML, renderDocxView } from "../lib/docxView";

type ZoomAnchor = { x: number; y: number; paperX: number; paperY: number };
const clampZoom = (scale: number) => Math.min(3, Math.max(.1, scale));

export default function DocxViewer({ dataUrl, onReady, onCanvasZoom, onCanvasContext }: {
  dataUrl: string;
  onReady?: () => void;
  onCanvasZoom?: CanvasFrameZoomHandler;
  onCanvasContext?: CanvasFrameContextHandler;
}) {
  const { t } = useLanguage();
  const viewport = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const readyCallback = useRef(onReady); readyCallback.current = onReady;
  const canvasZoom = useRef(onCanvasZoom);
  canvasZoom.current = onCanvasZoom;
  const canZoomCanvas = !!onCanvasZoom;
  const canvasContext = useRef(onCanvasContext);
  canvasContext.current = onCanvasContext;
  const canOpenContext = !!onCanvasContext;
  const pages = useRef<HTMLElement[]>([]);
  const [frameRevision, setFrameRevision] = useState(0);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [oversized, setOversized] = useState(false);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [dimensions, setDimensions] = useState({ width: 1100, height: 100 });
  const [viewportWidth, setViewportWidth] = useState(0);
  const [fit, setFit] = useState(true);
  const [manualZoom, setManualZoom] = useState(1);
  const readingPosition = useRef({ top: 0, left: 0 });
  const renderedZoom = useRef<number | null>(null);
  const pendingAnchor = useRef<ZoomAnchor | null>(null);
  const zoom = fit ? Math.min(2, clampZoom(viewportWidth / dimensions.width || 1)) : manualZoom;

  useLayoutEffect(() => {
    const element = viewport.current;
    const sheet = paper.current;
    if (!element || !sheet || loading || error) return;
    const anchor = pendingAnchor.current;
    if (!anchor && renderedZoom.current === zoom) return;
    pendingAnchor.current = null;
    renderedZoom.current = zoom;
    if (anchor) {
      const bounds = sheet.getBoundingClientRect();
      element.scrollLeft += bounds.left + anchor.paperX * zoom - anchor.x;
      element.scrollTop += bounds.top + anchor.paperY * zoom - anchor.y;
    } else {
      element.scrollLeft = fit ? 0 : readingPosition.current.left * zoom;
      element.scrollTop = readingPosition.current.top * zoom;
    }
  }, [error, fit, loading, zoom]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      setViewportWidth(Math.max(0, element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
    };
    measure(); window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  useEffect(() => {
    const document = frame.current?.contentDocument;
    if (!frameRevision || !document?.body) return;
    let alive = true;
    const stage = document.createElement("div");
    const styles = document.createElement("div");
    document.body.append(styles, stage);
    readingPosition.current = { top: 0, left: 0 };
    pendingAnchor.current = null;
    renderedZoom.current = null;
    pages.current = []; setCount(0); setPage(1); setLoading(true); setError(false); setOversized(false); setFit(true);
    viewport.current?.scrollTo?.({ top: 0, left: 0 });
    void (async () => {
      try {
        const binary = atob(dataUrl.split(",", 2)[1] ?? "");
        if (!binary) throw new Error("Empty DOCX");
        const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
        const result = await renderDocxView(bytes, stage, styles);
        if (!alive) return;
        if (!result.pages.length) throw new Error("No DOCX pages");
        pages.current = result.pages;
        const width = Math.max(...result.pages.map(item => item.getBoundingClientRect().width), 1) + 32;
        setDimensions({ width, height: document.body.scrollHeight });
        setCount(result.pages.length); setOversized(result.oversized); setLoading(false);
        readyCallback.current?.();
      } catch { if (alive) { setLoading(false); setError(true); } }
    })();
    return () => { alive = false; stage.remove(); styles.remove(); };
  }, [dataUrl, frameRevision, retry]);

  useLayoutEffect(() => {
    const iframe = frame.current;
    const innerWindow = iframe?.contentDocument?.defaultView;
    if ((!canZoomCanvas && !canOpenContext) || !frameRevision || !iframe || !innerWindow) return;

    // The DOCX frame is script-disabled, so the viewer binds inside it from the parent.
    const position = (x: number, y: number) => ({
      x: x / Math.max(1, innerWindow.innerWidth),
      y: y / Math.max(1, innerWindow.innerHeight),
    });
    const wheel = (event: WheelEvent) => {
      const zoom = canvasZoom.current;
      if (!zoom || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      zoom(iframe, { ...position(event.clientX, event.clientY), kind: "wheel", deltaY: event.deltaY, deltaMode: event.deltaMode });
    };
    const removePinch = listenCanvasPinch(innerWindow, () => !!canvasZoom.current, (factor, x, y) => {
      canvasZoom.current?.(iframe, { ...position(x, y), kind: "pinch", factor });
    });
    const removeContext = listenCanvasFrameContext(innerWindow, () => !!canvasContext.current,
      point => canvasContext.current?.(iframe, point));
    innerWindow.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => {
      innerWindow.removeEventListener("wheel", wheel, true);
      removePinch();
      removeContext();
    };
  }, [canZoomCanvas, canOpenContext, frameRevision]);

  useEffect(() => {
    const element = viewport.current;
    const sheet = paper.current;
    const iframe = frame.current;
    const innerDocument = iframe?.contentDocument;
    if (!element || !sheet || !iframe || !innerDocument || loading || error) return;

    let pinch: { distance: number; scale: number; paperX: number; paperY: number } | null = null;
    let requestedScale: number | null = null;
    const updatePinch: EventListener = rawEvent => {
      const event = rawEvent as TouchEvent;
      if (event.touches.length !== 2) { pinch = null; return; }
      if (event.cancelable) event.preventDefault();

      const first = event.touches[0], second = event.touches[1];
      const bounds = sheet.getBoundingClientRect();
      // The iframe receives touches in its own, unscaled coordinates.
      const inFrame = event.currentTarget === innerDocument;
      const scale = renderedZoom.current ?? 1;
      const unit = inFrame ? scale : 1;
      const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) * unit;
      if (!distance) return;
      const x = (first.clientX + second.clientX) / 2 * unit + (inFrame ? bounds.left : 0);
      const y = (first.clientY + second.clientY) / 2 * unit + (inFrame ? bounds.top : 0);
      if (!pinch) {
        pinch = { distance, scale, paperX: (x - bounds.left) / scale, paperY: (y - bounds.top) / scale };
        requestedScale = null;
        return;
      }

      const next = clampZoom(pinch.scale * distance / pinch.distance);
      const anchor = { x, y, paperX: pinch.paperX, paperY: pinch.paperY };
      if (next === scale && (requestedScale === null || requestedScale === scale)) {
        // Moving both fingers also pans the sheet at the zoom limit.
        element.scrollLeft += bounds.left + anchor.paperX * scale - x;
        element.scrollTop += bounds.top + anchor.paperY * scale - y;
        return;
      }
      pendingAnchor.current = anchor;
      requestedScale = next;
      setManualZoom(next);
      setFit(false);
    };
    const endPinch = () => { pinch = null; requestedScale = null; };
    const surfaces = [element, innerDocument];
    for (const surface of surfaces) {
      surface.addEventListener("touchstart", updatePinch, { passive: false });
      surface.addEventListener("touchmove", updatePinch, { passive: false });
      surface.addEventListener("touchend", endPinch);
      surface.addEventListener("touchcancel", endPinch);
    }
    return () => {
      for (const surface of surfaces) {
        surface.removeEventListener("touchstart", updatePinch);
        surface.removeEventListener("touchmove", updatePinch);
        surface.removeEventListener("touchend", endPinch);
        surface.removeEventListener("touchcancel", endPinch);
      }
    };
  }, [error, frameRevision, loading]);

  const scrollToPage = (next: number) => {
    const bounded = Math.min(count, Math.max(1, next));
    setPage(bounded);
    readingPosition.current.top = pages.current[bounded - 1]?.offsetTop ?? 0;
    if (viewport.current) viewport.current.scrollTop = readingPosition.current.top * zoom;
  };
  const zoomBy = (factor: number) => { setManualZoom(clampZoom(zoom * factor)); setFit(false); };

  return <div className={`docx-document-viewer${oversized ? " has-layout-notice" : ""}`}>
    <div className="docx-viewer-toolbar">
      <div className="docx-page-control">
        <button type="button" aria-label={t("docxPreviousPage")} disabled={loading || error || page <= 1} onClick={() => scrollToPage(page - 1)}><ChevronLeft size={16}/></button>
        <span>{t("docxPageCounter", { current: count ? page : 0, total: count })}</span>
        <button type="button" aria-label={t("docxNextPage")} disabled={loading || error || page >= count} onClick={() => scrollToPage(page + 1)}><ChevronRight size={16}/></button>
      </div>
      <div className="docx-zoom-control">
        <button type="button" aria-label={t("zoomOut")} disabled={loading || error || zoom <= .1} onClick={() => zoomBy(.8)}><Minus size={15}/></button>
        <button type="button" className="docx-fit-width" aria-label={t("docxFitWidth")} title={t("docxFitWidth")} aria-pressed={fit} disabled={loading || error} onClick={() => setFit(true)}><MoveHorizontal size={15} aria-hidden="true"/><span>{Math.round(zoom * 100)}%</span></button>
        <button type="button" aria-label={t("zoomIn")} disabled={loading || error || zoom >= 3} onClick={() => zoomBy(1.25)}><Plus size={15}/></button>
        <button type="button" className="docx-actual-size" disabled={loading || error} onClick={() => { setManualZoom(1); setFit(false); }}>100%</button>
      </div>
    </div>
    {oversized && <p className="docx-layout-notice" role="status">{t("docxLayoutNotice")}</p>}
    <div ref={viewport} className="docx-document-viewport" onScroll={event => {
      if (loading || error) return;
      const element = event.currentTarget;
      readingPosition.current = { top: element.scrollTop / zoom, left: element.scrollLeft / zoom };
      const position = readingPosition.current.top + 40;
      let current = 1;
      pages.current.forEach((item, index) => { if (item.offsetTop <= position) current = index + 1; });
      setPage(current);
    }}>
      {loading && <p className="document-loading" role="status">{t("docxLoading")}</p>}
      {error && <div className="document-error" role="alert"><p>{t("docxRenderError")}</p><button type="button" className="secondary-button" onClick={() => setRetry(value => value + 1)}><RefreshCw size={15}/>{t("retry")}</button></div>}
      <div ref={paper} className="docx-scaled-paper" style={{ width: dimensions.width * zoom, height: dimensions.height * zoom, visibility: loading || error ? "hidden" : "visible" }}>
        <iframe ref={frame} title={t("documentViewer")} sandbox="allow-same-origin" srcDoc={DOCX_FRAME_HTML} onLoad={() => setFrameRevision(value => value + 1)}
          style={{ width: dimensions.width, height: dimensions.height, transform: `scale(${zoom})`, transformOrigin: "0 0" }}/>
      </div>
    </div>
  </div>;
}

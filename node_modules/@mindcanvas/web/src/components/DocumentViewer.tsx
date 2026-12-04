import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import PdfPageCanvas, { pdfCanvasSize, PDF_PAGE_SCALE } from "./PdfPageCanvas";
import { ChevronLeft, ChevronRight, Download, Eraser, FileSpreadsheet, FileText, Highlighter, Maximize2, Minimize2, Minus, PenLine, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import type { UploadedDocument, DocumentKind } from "../lib/documentStore";
import { useLanguage } from "../lib/i18n";
import { PDFDocument, rgb } from "pdf-lib";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import { annotationMapsEqual, cloneAnnotationMap, eraseAnnotationStrokes, type AnnotationStroke, type AnnotationTool } from "../lib/documentAnnotations";
import { emitGuideAction, GUIDE_REQUEST_EVENT } from "../lib/featureGuides";
import DocxViewer from "./DocxViewer";
import HtmlDocumentViewer from "./HtmlDocumentViewer";
import { textFromDataUrl } from "../lib/htmlDocument";
import { isIOSDevice } from "../lib/canvasInput";
import { useReaderScrollBoundary } from "../hooks/useReaderScrollBoundary";
import DocumentReaderBar, { type ReaderAction } from "./DocumentReaderBar";
import { downloadWorkspaceBlob } from "../lib/workspaceFiles";
import type { CanvasFrameZoomHandler, CanvasFrameContextHandler } from "../lib/canvasFrameZoom";

type Source = Pick<UploadedDocument, "name" | "mimeType" | "dataUrl" | "kind"> & Partial<Pick<UploadedDocument, "id">>;
type ViewerReadyDetail = { sessionId: string; documentId?: string; kind: DocumentKind };
type Point = { x: number; y: number };
type Stroke = AnnotationStroke;
type AnnotationMode = AnnotationTool | "eraser";
type ActiveStroke = Stroke & { page: number };
type PdfViewport = ReturnType<PDFPageProxy["getViewport"]>;
type PdfAnchor = { page: number; offsetX: number; offsetY: number; fractionX: number; fractionY: number };

const defaultPdfSize = { width: 804, height: 1137 };
const limitPdfZoom = (zoom: number) => Math.max(.2, Math.min(4, zoom));

function pdfPageAt(scroller: HTMLElement, y: number) {
  let start = 0;
  let end = scroller.children.length;
  while (start + 1 < end) {
    const middle = (start + end) >>> 1;
    const shell = scroller.children[middle] as HTMLElement;
    if (shell.offsetTop <= y) start = middle;
    else end = middle;
  }
  return start + 1;
}

function getPdfAnchor(scroller: HTMLElement, page: number, x: number, y: number): PdfAnchor | null {
  const shell = scroller.children[page - 1]?.getBoundingClientRect();
  if (!shell?.width || !shell.height) return null;
  const box = scroller.getBoundingClientRect();
  return { page, offsetX: x - box.left, offsetY: y - box.top,
    fractionX: (x - shell.left) / shell.width, fractionY: (y - shell.top) / shell.height };
}

type Props = { source: Source; owner?: string | null; embedded?: boolean; dedicated?: boolean; enableGuide?: boolean; readOnly?: boolean; reader?: { actions: ReaderAction[]; caption?: string }; onClose?: () => void; onReady?: (detail: ViewerReadyDetail) => void; onCanvasZoom?: CanvasFrameZoomHandler; onCanvasContext?: CanvasFrameContextHandler };

function bytesFromDataUrl(dataUrl: string): Uint8Array {
  const raw = dataUrl.split(",", 2)[1] ?? "";
  const binary = atob(raw);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]!)); }
function kindFor(source: Source): DocumentKind { return source.kind; }
export function shouldRequestPdfGuide(kind: DocumentKind, enableGuide = true, dedicated = false, embedded = false) {
  return kind === "pdf" && enableGuide && !dedicated && !embedded;
}
/**
 * Pointer moves from a hovering mouse/pen must never mutate annotations. A
 * move belongs to the stroke only while its pointer id is the one captured by
 * the annotation canvas and the device is still pressed/contacting it.
 */
export function shouldHandleAnnotationMove(activePointerId: number | null, eventPointerId: number, buttons: number, _pointerType: string) {
  // Pointer capture keeps delivery tied to the stroke, but a captured pointer
  // can still emit hover moves after contact ends. Every device must report a
  // pressed/contact button while extending a stroke; pointer type alone is not
  // proof that a pen is touching the page.
  return activePointerId === eventPointerId && buttons > 0;
}
function colorParts(value: string) { const match = /^#([0-9a-f]{6})$/i.exec(value); if (!match) return [0.16, 0.42, 0.82] as const; const number = Number.parseInt(match[1], 16); return [((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255] as const; }
function sanitizeOfficeHtml(value: string): string {
  if (typeof DOMParser === "undefined") return value.replace(/<(?:script|iframe|object|embed|link|style)\b[\s\S]*?<\/[^>]+>/gi, "").replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  const document = new DOMParser().parseFromString(value, "text/html");
  document.querySelectorAll("script,iframe,object,embed,link,style").forEach(node => node.remove());
  document.querySelectorAll("*").forEach(node => {
    for (const attribute of [...node.attributes]) {
      if (/^on/i.test(attribute.name)) node.removeAttribute(attribute.name);
      if (["href", "src", "xlink:href"].includes(attribute.name.toLowerCase()) && !/^data:(?:image|video|audio)\//i.test(attribute.value)) node.removeAttribute(attribute.name);
    }
  });
  return document.body.innerHTML;
}

function OfficeViewer({ source, onReady }: { source: Source; onReady?: () => void }) {
  const { t } = useLanguage();
  const [html, setHtml] = useState("");
  const [sheets, setSheets] = useState<string[]>([]);
  const [sheet, setSheet] = useState(0);
  const [slides, setSlides] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setError(""); setHtml(""); setSheets([]); setSlides([]); setSheet(0);
    void (async () => {
      try {
        const bytes = bytesFromDataUrl(source.dataUrl);
        if (source.kind === "xlsx") {
          const XLSX = await import("xlsx");
          const workbook = XLSX.read(bytes, { type: "array" });
          if (alive) { setSheets(workbook.SheetNames); setHtml(workbook.SheetNames.length ? sanitizeOfficeHtml(XLSX.utils.sheet_to_html(workbook.Sheets[workbook.SheetNames[0]])) : "<p>Không có trang tính.</p>"); onReady?.(); }
        } else {
          const JSZip = (await import("jszip")).default;
          const zip = await JSZip.loadAsync(bytes);
          const names = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name)).sort((a, b) => Number(a.match(/slide(\d+)/i)?.[1] ?? 0) - Number(b.match(/slide(\d+)/i)?.[1] ?? 0));
          const parsed: string[] = [];
          for (const name of names) {
            const xml = await zip.files[name].async("text");
            const texts = [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map(match => match[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
            parsed.push(texts.length ? texts.map(escapeHtml).join("<br/>") : "<em>Trang chiếu không có văn bản.</em>");
          }
          if (alive) { setSlides(parsed); onReady?.(); }
        }
      } catch (cause) { if (alive) setError(cause instanceof Error ? cause.message : "Không thể xem tài liệu."); }
    })();
    return () => { alive = false; };
  }, [source.dataUrl, source.kind]);
  if (error) return <div className="document-error"><FileText size={30}/><p>{error}</p></div>;
  if (source.kind === "xlsx") return <div className="office-sheet-viewer"><div className="office-sheet-tabs">{sheets.map((name, index) => <button key={name} type="button" aria-pressed={sheet === index} className={sheet === index ? "active" : ""} onClick={() => { setSheet(index); void (async () => { const XLSX = await import("xlsx"); const workbook = XLSX.read(bytesFromDataUrl(source.dataUrl), { type: "array" }); setHtml(sanitizeOfficeHtml(XLSX.utils.sheet_to_html(workbook.Sheets[name]))); })(); }}>{name}</button>)}</div><div className="office-html" dangerouslySetInnerHTML={{ __html: html || "<p>Đang đọc bảng tính…</p>" }}/></div>;
  if (source.kind === "pptx") return <div className="pptx-viewer">{slides.length ? <div className="pptx-slide"><div dangerouslySetInnerHTML={{ __html: slides[sheet] }}/></div> : <p>Đang đọc bản trình chiếu…</p>}<div className="document-pager"><button disabled={sheet <= 0} onClick={() => setSheet(value => value - 1)}><ChevronLeft size={16}/></button><span>{slides.length ? `${sheet + 1} / ${slides.length}` : "…"}</span><button disabled={sheet >= slides.length - 1} onClick={() => setSheet(value => value + 1)}><ChevronRight size={16}/></button></div></div>;
  return <div className="office-html" dangerouslySetInnerHTML={{ __html: html || "<p>Đang đọc tài liệu…</p>" }}/>;
}

export default function DocumentViewer({ source, owner = null, embedded = false, dedicated = false, enableGuide = true, readOnly = false, reader, onClose, onReady, onCanvasZoom, onCanvasContext }: Props) {
  const { t, language } = useLanguage();
  const kind = kindFor(source);
  const viewerSessionId = useMemo(() => typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `viewer-${Date.now()}-${Math.random().toString(36).slice(2)}`, [source.dataUrl, source.id]);
  useEffect(() => {
    if (readOnly || !shouldRequestPdfGuide(kind, enableGuide, dedicated, embedded)) return;
    const timer = window.setTimeout(() => window.dispatchEvent(new CustomEvent(GUIDE_REQUEST_EVENT, { detail: { guideId: "pdf-annotation", viewerSessionId, documentId: source.id, kind } })), 0);
    return () => window.clearTimeout(timer);
  }, [dedicated, embedded, enableGuide, kind, readOnly, source.dataUrl, source.id, viewerSessionId]);
  const [readySession, setReadySession] = useState<string>();
  const markReady = () => {
    setReadySession(viewerSessionId);
    onReady?.({ sessionId: viewerSessionId, documentId: source.id, kind });
  };
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState(kind === "pdf");
  const [error, setError] = useState("");
  const [fullscreenMode, setFullscreenMode] = useState<"native" | "fallback" | null>(null);
  const fullscreen = fullscreenMode !== null;
  const guardReaderScroll = fullscreen || Boolean(reader && !embedded);
  const [drawing, setDrawing] = useState(false);
  const [annotationMode, setAnnotationMode] = useState<AnnotationMode>("pen");
  const [heldAnnotationMode, setHeldAnnotationMode] = useState<AnnotationMode | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [color, setColor] = useState("#2563eb");
  const [width, setWidth] = useState(3);
  const [eraserSize, setEraserSize] = useState(20);
  const [manualPdfZoom, setPdfZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(Boolean(reader));
  const [pdfViewports, setPdfViewports] = useState<Record<number, PdfViewport>>({});
  const [pdfBodyWidth, setPdfBodyWidth] = useState(0);
  const [visiblePages, setVisiblePages] = useState({ first: 1, last: 2 });
  const fittedPdf = fitWidth && pdfBodyWidth > 0;
  const pdfPageSize = (pageNumber: number) => pdfViewports[pageNumber] ?? pdfViewports[1] ?? defaultPdfSize;
  const pageZoom = (width: number) => fittedPdf ? Math.min(1, pdfBodyWidth / width) : manualPdfZoom;
  const pdfZoom = pageZoom(pdfPageSize(page).width);
  const [strokes, setStrokes] = useState<Record<number, Stroke[]>>({});
  const [historyRevision, setHistoryRevision] = useState(0);
  const annotationCanvases = useRef(new Map<number, HTMLCanvasElement>());
  const pdfBody = useRef<HTMLDivElement>(null);
  const readingAnchor = useRef<PdfAnchor | null>(null);
  const pendingZoomAnchor = useRef<PdfAnchor | null>(null);
  const pageJump = useRef<{ page: number; top: number } | null>(null);
  const viewer = useRef<HTMLElement>(null);
  useReaderScrollBoundary(viewer, guardReaderScroll && isIOSDevice());
  const currentStroke = useRef<ActiveStroke | null>(null);
  const activeEraser = useRef<{ page: number; before: Record<number, Stroke[]>; changed: boolean } | null>(null);
  const strokesRef = useRef<Record<number, Stroke[]>>({});
  const historyPast = useRef<Record<number, Stroke[]>[]>([]);
  const historyFuture = useRef<Record<number, Stroke[]>[]>([]);
  const eraserCursor = useRef<Point | null>(null);
  const ctrlHeld = useRef(false);
  const spaceHeldRef = useRef(false);
  const heldAnnotationKeys = useRef<string[]>([]);
  const pdfZoomGesture = useRef<{ pointerId: number; startY: number; startZoom: number; anchor: PdfAnchor } | null>(null);
  const pdfPanGesture = useRef<{ pointerId: number; startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const annotationPointer = useRef<{ pointerId: number; page: number } | null>(null);
  const pdfBytes = useMemo(() => kind === "pdf" ? bytesFromDataUrl(source.dataUrl) : null, [kind, source.dataUrl]);
  strokesRef.current = strokes;
  const effectiveAnnotationMode = heldAnnotationMode ?? annotationMode;
  const annotationActive = !readOnly && (fullscreen || dedicated) && (drawing || heldAnnotationMode !== null);

  useEffect(() => {
    if (kind !== "pdf" || !pdfBytes) return;
    let alive = true;
    let task: PDFDocumentLoadingTask | undefined;
    setLoading(true); setError(""); setPage(1); setPdf(null); setPageCount(0); setPdfViewports({});
    setFitWidth(Boolean(reader)); setPdfZoom(1); setVisiblePages({ first: 1, last: 2 });
    readingAnchor.current = null; pendingZoomAnchor.current = null; pageJump.current = null;
    if (pdfBody.current) pdfBody.current.scrollTop = pdfBody.current.scrollLeft = 0;
    strokesRef.current = {}; setStrokes({}); historyPast.current = []; historyFuture.current = []; setHistoryRevision(value => value + 1);
    currentStroke.current = null; activeEraser.current = null; eraserCursor.current = null;
    annotationPointer.current = null;
    void import("pdfjs-dist/legacy/build/pdf.mjs").then(module => {
      if (!alive) return;
      // PDF.js 6 no longer silently falls back to a fake worker in the
      // browser. Point it at Vite's emitted worker asset before opening the
      // document so embedded and manager viewers work in production builds.
      module.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      // Pass a copy because the worker may transfer (and detach) the input
      // buffer; exportPdf still needs the original bytes later.
      task = module.getDocument({ data: pdfBytes.slice() });
      return task.promise.then(document => {
        if (!alive) return;
        setPdf(document); setPageCount(document.numPages);
        markReady();
      });
    }).catch((cause: unknown) => { if (alive) setError(cause instanceof Error ? cause.message : "Không thể mở PDF."); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; void task?.destroy?.().catch(() => {}); };
  }, [kind, pdfBytes, source.id, viewerSessionId, Boolean(reader)]);

  useEffect(() => {
    const body = pdfBody.current;
    if (kind !== "pdf" || !body) return;
    const measure = () => {
      const style = getComputedStyle(body);
      const width = body.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      if (width > 0) setPdfBodyWidth(width);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (observer) observer.observe(body);
    else window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [kind, Boolean(reader)]);

  useEffect(() => {
    if (!pdf) return;
    let active = true;
    const measurePage = async (page: number) => {
      try {
        const source = await pdf.getPage(page);
        return [page, source.getViewport({ scale: PDF_PAGE_SCALE })] as const;
      } catch { return null; }
    };
    void (async () => {
      // Measure the first page independently, then limit concurrent page requests.
      for (let first = 1; active && first <= pdf.numPages;) {
        const count = first === 1 ? 1 : Math.min(16, pdf.numPages - first + 1);
        const measured = await Promise.all(Array.from({ length: count }, (_, index) => measurePage(first + index)));
        if (!active) return;
        setPdfViewports(current => ({ ...current, ...Object.fromEntries(measured.filter(item => item !== null)) }));
        first += count;
      }
    })();
    return () => { active = false; };
  }, [pdf]);

  const trackPdfScroll = (body: HTMLDivElement) => {
    if (!body.clientHeight || !body.children.length) return;
    const { scrollTop, clientHeight, scrollHeight } = body;
    const offset = Math.min(24, clientHeight / 6);
    const atEnd = scrollTop > 1 && scrollTop + clientHeight >= scrollHeight - 1;
    const jump = pageJump.current;
    if (jump && Math.abs(jump.top - scrollTop) > 1) pageJump.current = null;
    const pageNumber = pageJump.current?.page ?? (atEnd ? pageCount : pdfPageAt(body, scrollTop + offset));
    setPage(pageNumber);
    const first = pdfPageAt(body, scrollTop - clientHeight / 2);
    const last = Math.min(pageCount, pdfPageAt(body, scrollTop + clientHeight * 1.5) + 1);
    setVisiblePages(previous => previous.first === first && previous.last === last ? previous : { first, last });
    const box = body.getBoundingClientRect();
    const anchor = getPdfAnchor(body, pageNumber, box.left + body.clientWidth / 2, box.top + offset);
    if (anchor) anchor.fractionY = Math.min(1, Math.max(0, anchor.fractionY));
    readingAnchor.current = anchor;
  };

  useLayoutEffect(() => {
    const body = pdfBody.current;
    if (!pdf || !body || loading || error) return;
    const anchor = pendingZoomAnchor.current ?? readingAnchor.current;
    pendingZoomAnchor.current = null;
    const shell = anchor && body.children[anchor.page - 1]?.getBoundingClientRect();
    if (anchor && shell) {
      const box = body.getBoundingClientRect();
      body.scrollTop += shell.top + shell.height * anchor.fractionY - box.top - anchor.offsetY;
      body.scrollLeft = fittedPdf ? 0 : body.scrollLeft + shell.left + shell.width * anchor.fractionX - box.left - anchor.offsetX;
    }
    if (pageJump.current) pageJump.current.top = body.scrollTop;
    trackPdfScroll(body);
  }, [pdf, pdfViewports, pdfBodyWidth, manualPdfZoom, fitWidth, fullscreen, loading, error]);

  const jumpPdfPage = (pageNumber: number) => {
    const body = pdfBody.current;
    const shell = body?.children[pageNumber - 1] as HTMLElement | undefined;
    if (!body || !shell) return;
    body.scrollTop = pageNumber === 1 ? 0 : shell.offsetTop;
    pageJump.current = { page: pageNumber, top: body.scrollTop };
    setPage(pageNumber);
    trackPdfScroll(body);
  };

  const drawStroke = (context: CanvasRenderingContext2D, stroke: Stroke) => {
    if (!stroke.points.length) return;
    context.save();
    context.strokeStyle = stroke.color;
    context.fillStyle = stroke.color;
    context.globalAlpha = stroke.tool === "highlight" ? 0.34 : 1;
    context.lineWidth = stroke.width;
    context.lineCap = "round";
    context.lineJoin = "round";
    if (stroke.points.length === 1) {
      context.beginPath();
      context.arc(stroke.points[0].x, stroke.points[0].y, Math.max(0.5, stroke.width / 2), 0, Math.PI * 2);
      context.fill();
    } else {
      context.beginPath();
      stroke.points.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
      context.stroke();
    }
    context.restore();
  };
  const redraw = (targetPage = page) => {
    const canvas = annotationCanvases.current.get(targetPage); const context = canvas?.getContext("2d"); const size = pdfViewports[targetPage];
    if (!canvas || !context || !size) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save(); context.scale(canvas.width / size.width, canvas.height / size.height);
    for (const stroke of strokesRef.current[targetPage] ?? []) drawStroke(context, stroke);
    const active = currentStroke.current;
    if (active?.page === targetPage && active.tool !== undefined) drawStroke(context, active);
    if (effectiveAnnotationMode === "eraser" && activeEraser.current?.page === targetPage && eraserCursor.current) {
      context.save();
      context.strokeStyle = "rgba(239, 68, 68, .9)";
      context.lineWidth = 1;
      context.setLineDash([4, 3]);
      context.beginPath();
      context.arc(eraserCursor.current.x, eraserCursor.current.y, eraserSize / 2, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
    context.restore();
  };
  useLayoutEffect(() => {
    for (const pageNumber of annotationCanvases.current.keys()) redraw(pageNumber);
  }, [strokes, annotationMode, historyRevision, visiblePages, pdfViewports, annotationActive]);

  const setStrokesImmediately = (next: Record<number, Stroke[]>) => {
    strokesRef.current = next;
    setStrokes(next);
  };
  const recordStrokes = (next: Record<number, Stroke[]>) => {
    if (annotationMapsEqual(strokesRef.current, next)) return;
    historyPast.current.push(cloneAnnotationMap(strokesRef.current));
    historyFuture.current = [];
    setStrokesImmediately(next);
    setHistoryRevision(value => value + 1);
  };
  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>, targetPage: number): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    const size = pdfViewports[targetPage];
    return { x: (event.clientX - rect.left) * size.width / rect.width, y: (event.clientY - rect.top) * size.height / rect.height };
  };
  const applyEraser = (point: Point, targetPage: number) => {
    const active = activeEraser.current;
    if (!active || active.page !== targetPage) return;
    const currentPage = strokesRef.current[targetPage] ?? [];
    const nextPage = eraseAnnotationStrokes(currentPage, point, eraserSize / 2);
    const next = { ...strokesRef.current, [targetPage]: nextPage };
    if (annotationMapsEqual(strokesRef.current, next)) return;
    active.changed = true;
    setStrokesImmediately(next);
    redraw(targetPage);
  };
  const beginStroke = (event: React.PointerEvent<HTMLCanvasElement>, page: number) => {
    if (!annotationActive || event.ctrlKey || event.metaKey || ctrlHeld.current || spaceHeldRef.current) return;
    if (event.isPrimary === false || (event.pointerType === "mouse" && event.button !== 0) || annotationPointer.current) return;
    annotationPointer.current = { pointerId: event.pointerId, page };
    const point = pointFromEvent(event, page);
    setPage(page);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (effectiveAnnotationMode === "eraser") {
      activeEraser.current = { page, before: cloneAnnotationMap(strokesRef.current), changed: false };
      eraserCursor.current = point;
      applyEraser(point, page);
      redraw(page);
      return;
    }
    currentStroke.current = { page, points: [point], color, width: effectiveAnnotationMode === "highlight" ? Math.max(10, width * 3) : width, tool: effectiveAnnotationMode };
    redraw(page);
  };
  const moveStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const activePointer = annotationPointer.current;
    if (!activePointer || !shouldHandleAnnotationMove(activePointer.pointerId, event.pointerId, event.buttons, event.pointerType)) return;
    const point = pointFromEvent(event, activePointer.page);
    if (activeEraser.current) {
      eraserCursor.current = point;
      applyEraser(point, activeEraser.current.page);
      redraw(activeEraser.current.page);
      return;
    }
    const stroke = currentStroke.current;
    if (!stroke) return;
    stroke.points.push(point);
    redraw(stroke.page);
  };
  const finishStroke = (event?: { pointerId: number }) => {
    const activePointer = annotationPointer.current;
    if (!activePointer || (event && event.pointerId !== activePointer.pointerId)) return;
    annotationPointer.current = null;
    const canvas = annotationCanvases.current.get(activePointer.page);
    if (canvas?.hasPointerCapture?.(activePointer.pointerId)) canvas.releasePointerCapture(activePointer.pointerId);
    const stroke = currentStroke.current;
    currentStroke.current = null;
    const eraser = activeEraser.current;
    activeEraser.current = null;
    eraserCursor.current = null;
    if (eraser?.changed) {
      historyPast.current.push(eraser.before);
      historyFuture.current = [];
      setHistoryRevision(value => value + 1);
    }
    if (stroke && stroke.points.length >= 2) {
      const committedStroke: Stroke = { points: stroke.points, color: stroke.color, width: stroke.width, tool: stroke.tool };
      const next = { ...strokesRef.current, [stroke.page]: [...(strokesRef.current[stroke.page] ?? []), committedStroke] };
      recordStrokes(next);
      emitGuideAction("pdf:draw", { documentId: source.id, viewerSessionId, kind });
    }
    redraw(activePointer.page);
  };
  useEffect(() => {
    if (kind !== "pdf") return;
    const finishFromWindow = (event: PointerEvent) => {
      if (annotationPointer.current?.pointerId === event.pointerId) finishStroke(event);
    };
    window.addEventListener("pointerup", finishFromWindow, true);
    window.addEventListener("pointercancel", finishFromWindow, true);
    return () => {
      window.removeEventListener("pointerup", finishFromWindow, true);
      window.removeEventListener("pointercancel", finishFromWindow, true);
    };
  }, [kind, pdfViewports]);
  const clearPage = () => {
    const currentPage = strokesRef.current[page] ?? [];
    if (!currentPage.length) return;
    recordStrokes({ ...strokesRef.current, [page]: [] });
  };
  const undoStroke = () => {
    const previous = historyPast.current.pop();
    if (!previous) return;
    historyFuture.current.push(cloneAnnotationMap(strokesRef.current));
    setStrokesImmediately(previous);
    setHistoryRevision(value => value + 1);
  };
  const redoStroke = () => {
    const next = historyFuture.current.pop();
    if (!next) return;
    historyPast.current.push(cloneAnnotationMap(strokesRef.current));
    setStrokesImmediately(next);
    setHistoryRevision(value => value + 1);
  };
  const chooseAnnotationMode = (mode: AnnotationMode) => {
    setAnnotationMode(mode);
    emitGuideAction(`pdf:tool:${mode}`, { documentId: source.id, viewerSessionId, kind });
    if (mode !== "eraser") eraserCursor.current = null;
    redraw(page);
  };
  const beginPdfPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("button, input, label, .document-pager")) return;
    const body = pdfBody.current;
    if (!body || !body.children.length || loading || error) return;
    if (event.ctrlKey || event.metaKey || ctrlHeld.current) {
      const target = pdfPageAt(body, body.scrollTop + event.clientY - body.getBoundingClientRect().top);
      const anchor = getPdfAnchor(body, target, event.clientX, event.clientY);
      if (!anchor) return;
      pdfZoomGesture.current = { pointerId: event.pointerId, startY: event.clientY, startZoom: pageZoom(pdfPageSize(target).width), anchor };
      body.setPointerCapture?.(event.pointerId);
      event.preventDefault();
      return;
    }
    if (spaceHeldRef.current) {
      pdfPanGesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, scrollLeft: body.scrollLeft, scrollTop: body.scrollTop };
      body.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    }
  };
  const movePdfPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const body = pdfBody.current;
    const zoomGesture = pdfZoomGesture.current;
    const panGesture = pdfPanGesture.current;
    if (!body) return;
    if (zoomGesture?.pointerId === event.pointerId) {
      const nextZoom = limitPdfZoom(zoomGesture.startZoom * Math.exp((zoomGesture.startY - event.clientY) * .004));
      if (nextZoom !== manualPdfZoom || fitWidth) {
        pendingZoomAnchor.current = zoomGesture.anchor;
        setFitWidth(false);
        setPdfZoom(nextZoom);
      }
      event.preventDefault();
      return;
    }
    if (panGesture?.pointerId === event.pointerId) {
      body.scrollLeft = panGesture.scrollLeft - (event.clientX - panGesture.startX);
      body.scrollTop = panGesture.scrollTop - (event.clientY - panGesture.startY);
      event.preventDefault();
    }
  };
  const finishPdfPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const body = pdfBody.current;
    if (pdfZoomGesture.current?.pointerId === event.pointerId) pdfZoomGesture.current = null;
    if (pdfPanGesture.current?.pointerId === event.pointerId) pdfPanGesture.current = null;
    if (body?.hasPointerCapture?.(event.pointerId)) body.releasePointerCapture(event.pointerId);
  };
  const zoomPdfAt = (factor: number, clientX: number, clientY: number) => {
    const body = pdfBody.current;
    if (!body || !pdf || loading || error) return;
    const target = pdfPageAt(body, body.scrollTop + clientY - body.getBoundingClientRect().top);
    const next = limitPdfZoom(pageZoom(pdfPageSize(target).width) * factor);
    if (!fitWidth && next === manualPdfZoom) return;
    pendingZoomAnchor.current = getPdfAnchor(body, target, clientX, clientY);
    setFitWidth(false);
    setPdfZoom(next);
  };
  const zoomPdfAtCenter = (factor: number) => {
    const body = pdfBody.current;
    if (!body) return;
    const rect = body.getBoundingClientRect();
    zoomPdfAt(factor, rect.left + body.clientWidth / 2, rect.top + body.clientHeight / 2);
  };
  const zoomPdfWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if ((onCanvasZoom && !fullscreen) || !(event.ctrlKey || event.metaKey) || !pdf) return;
    event.preventDefault();
    zoomPdfAt(Math.exp(-event.deltaY * .0015), event.clientX, event.clientY);
  };
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!fullscreen) return;
      if (event.key === "Control" || event.key === "Meta") { ctrlHeld.current = true; return; }
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (event.code === "Space") {
        if (target?.closest("button, a[href], summary, [role=button]")) return;
        event.preventDefault(); spaceHeldRef.current = true; setSpaceHeld(true); return;
      }
      if (readOnly) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        const key = event.key.toLowerCase();
        if (!event.repeat && (key === "e" || key === "h")) {
          event.preventDefault();
          heldAnnotationKeys.current = heldAnnotationKeys.current.filter(item => item !== key);
          heldAnnotationKeys.current.push(key);
          setHeldAnnotationMode(key === "e" ? "eraser" : "highlight");
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.shiftKey) redoStroke(); else undoStroke();
      } else if (key === "y") {
        event.preventDefault();
        event.stopImmediatePropagation();
        redoStroke();
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Control" || event.key === "Meta") { ctrlHeld.current = false; return; }
      if (event.code === "Space") { spaceHeldRef.current = false; setSpaceHeld(false); return; }
      const key = event.key.toLowerCase();
      if (key !== "e" && key !== "h") return;
      heldAnnotationKeys.current = heldAnnotationKeys.current.filter(item => item !== key);
      const active = heldAnnotationKeys.current.at(-1);
      setHeldAnnotationMode(active === "e" ? "eraser" : active === "h" ? "highlight" : null);
    };
    const handleBlur = () => { ctrlHeld.current = false; spaceHeldRef.current = false; heldAnnotationKeys.current = []; setSpaceHeld(false); setHeldAnnotationMode(null); pdfZoomGesture.current = null; pdfPanGesture.current = null; };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleBlur);
    return () => { window.removeEventListener("keydown", handleKeyDown, true); window.removeEventListener("keyup", handleKeyUp, true); window.removeEventListener("blur", handleBlur); handleBlur(); };
  }, [fullscreen, readOnly]);
  const exportPdf = async () => {
    if (!pdfBytes) return;
    try {
      const pdfDocument = await PDFDocument.load(pdfBytes);
      for (const [pageKey, pageStrokes] of Object.entries(strokes)) {
        const pdfPage = pdfDocument.getPage(Number(pageKey) - 1);
        const viewport = pdfViewports[Number(pageKey)];
        if (!viewport) continue;
        for (const stroke of pageStrokes) for (let index = 1; index < stroke.points.length; index += 1) {
          const from = stroke.points[index - 1], to = stroke.points[index], [r, g, b] = colorParts(stroke.color);
          const [startX, startY] = viewport.convertToPdfPoint(from.x, from.y);
          const [endX, endY] = viewport.convertToPdfPoint(to.x, to.y);
          pdfPage.drawLine({ start: { x: startX, y: startY }, end: { x: endX, y: endY },
            thickness: Math.max(.5, stroke.width / viewport.scale), color: rgb(r, g, b), opacity: stroke.tool === "highlight" ? .34 : 1 });
        }
      }
      const savedBytes = await pdfDocument.save();
      downloadWorkspaceBlob(new Blob([new Uint8Array(savedBytes)], { type: "application/pdf" }), `${source.name.replace(/\.pdf$/i, "")}-annotated.pdf`);
      emitGuideAction("pdf:export", { documentId: source.id, viewerSessionId, kind });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không thể xuất PDF mới."); }
  };
  const toggleFullscreen = async () => {
    const element = viewer.current;
    if (!element) return;
    if (document.fullscreenElement === element) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (fullscreenMode === "fallback") {
      setFullscreenMode(null);
      return;
    }
    try {
      const mobileReader = reader && window.matchMedia("(pointer: coarse), (max-width: 620px)").matches;
      if (mobileReader || isIOSDevice() || !element.requestFullscreen) { setFullscreenMode("fallback"); return; }
      await element.requestFullscreen();
      if (document.fullscreenElement !== element) setFullscreenMode("fallback");
    } catch { setFullscreenMode("fallback"); }
  };
  useEffect(() => {
    const sync = () => {
      const native = document.fullscreenElement === viewer.current;
      setFullscreenMode(current => native ? "native" : current === "native" ? null : current);
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    if (fullscreenMode !== "fallback") return;
    const exitFallback = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) setFullscreenMode(null);
    };
    window.addEventListener("keydown", exitFallback);
    return () => window.removeEventListener("keydown", exitFallback);
  }, [fullscreenMode]);

  const zoomControls = (
    <div className="document-pdf-zoom-control" role="group" aria-label={language === "vi" ? "Thu phóng PDF" : "PDF zoom"}>
      <button type="button" title={t("zoomOut")} aria-label={t("zoomOut")} onClick={() => zoomPdfAtCenter(.8)} disabled={pdfZoom <= .2}><Minus size={14}/></button>
      {reader ? <button type="button" className="pdf-fit-width" title={t("docxFitWidth")} aria-label={t("docxFitWidth")}
        aria-pressed={fitWidth} onClick={() => setFitWidth(true)}>{Math.round(pdfZoom * 100)}%</button> : <span>{Math.round(pdfZoom * 100)}%</span>}
      <button type="button" title={t("zoomIn")} aria-label={t("zoomIn")} onClick={() => zoomPdfAtCenter(1.25)} disabled={pdfZoom >= 4}><Plus size={14}/></button>
    </div>
  );
  const annotationControls = (<>
      <div className="document-annotation-tools" role="toolbar" aria-label={t("pdfAnnotationTools")}>
        <button type="button" data-guide-target="pdf-pen" className={annotationMode === "pen" ? "active" : ""} aria-pressed={annotationMode === "pen"} title={t("pdfPen")} onClick={() => chooseAnnotationMode("pen")}><PenLine size={14} /><span>{t("pdfPen")}</span></button>
        <button type="button" className={annotationMode === "highlight" ? "active" : ""} aria-pressed={annotationMode === "highlight"} title={t("pdfHighlight")} onClick={() => chooseAnnotationMode("highlight")}><Highlighter size={14} /><span>{t("pdfHighlight")}</span></button>
        <button type="button" className={annotationMode === "eraser" ? "active" : ""} aria-pressed={annotationMode === "eraser"} title={t("pdfEraser")} onClick={() => chooseAnnotationMode("eraser")}><Eraser size={14} /><span>{t("pdfEraser")}</span></button>
      </div>
      <input aria-label={t("penColor")} disabled={annotationMode === "eraser"} type="color" value={color} onChange={event => setColor(event.target.value)} />
      <label className="document-width">
        {annotationMode === "eraser" ? <Eraser size={13} /> : annotationMode === "highlight" ? <Highlighter size={13} /> : <PenLine size={13} />}
        <input aria-label={annotationMode === "eraser" ? t("eraserSize") : t("penWidth")} type="range" min={annotationMode === "eraser" ? 8 : 1} max={annotationMode === "eraser" ? 48 : 16} value={annotationMode === "eraser" ? eraserSize : width} onChange={event => annotationMode === "eraser" ? setEraserSize(Number(event.target.value)) : setWidth(Number(event.target.value))} />
      </label>
      <button type="button" title={t("undoDrawing")} disabled={historyRevision >= 0 && !historyPast.current.length} onClick={undoStroke}><RotateCcw size={15} /></button>
      <button type="button" title={t("redoDrawing")} disabled={historyRevision >= 0 && !historyFuture.current.length} onClick={redoStroke}><RotateCw size={15} /></button>
      <button type="button" title={t("clearDrawing")} disabled={!strokesRef.current[page]?.length} onClick={clearPage}><Eraser size={15} /></button>
  </>);
  const exportControl = (
    <button type="button" className={(reader ? "secondary-button" : "primary-button") + " document-export-pdf"} title={t("exportAnnotatedPdf")} onClick={() => void exportPdf()}>
      <Download size={15}/>{t("exportPdf")}
    </button>
  );
  const fullscreenLabel = fullscreen ? t("exitFullscreen") : language === "vi" ? "Mở rộng trình đọc" : "Expand document reader";
  const fullscreenControl = (
    <button type="button" className="document-fullscreen-toggle reader-icon" aria-label={fullscreenLabel} title={fullscreenLabel} onClick={() => void toggleFullscreen()}>
      {fullscreen ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
    </button>
  );
  const pager = <div className="document-pager">
    <button type="button" title={t("docxPreviousPage")} aria-label={t("docxPreviousPage")} disabled={page <= 1} onClick={() => jumpPdfPage(page - 1)}><ChevronLeft size={17}/></button>
    <span aria-live="polite">{reader ? t("docxPageCounter", { current: page, total: pageCount }) : `${page} / ${pageCount} · ${Math.round(pdfZoom * 100)}%`}</span>
    <button type="button" title={t("docxNextPage")} aria-label={t("docxNextPage")} disabled={page >= pageCount} onClick={() => jumpPdfPage(page + 1)}><ChevronRight size={17}/></button>
  </div>;
  const pencilLabel = fullscreen || dedicated ? t("drawOnPdf") : t("pdfDrawFullscreenOnly");
  const readerActions: ReaderAction[] = [
    ...(reader?.actions ?? []),
    ...(kind === "pdf" && !readOnly ? [{ id: "export-pdf", label: t("exportAnnotatedPdf"), icon: Download, run: () => void exportPdf(), disabled: loading || !pdf }]
      : kind === "html" && !reader?.actions.some(action => action.id === "download") ? [{ id: "download", label: t("downloadOriginal"), icon: Download, href: source.dataUrl, download: source.name }] : []),
  ];
  return (
    <section ref={viewer} className={`document-viewer ${reader ? "document-reader" : ""} ${embedded ? "document-viewer-embedded" : ""} ${fullscreen ? "is-fullscreen" : ""}`}
      data-guide-viewer={error && readySession !== viewerSessionId ? "error" : readySession === viewerSessionId ? "ready" : "loading"}
      data-guide-read-only={readOnly || undefined}
      data-guide-pdf-tools={kind === "pdf" && (fullscreen || dedicated) || undefined}
      data-guide-pdf-drawing={kind === "pdf" && annotationActive || undefined}
      data-reader-scroll-guard={guardReaderScroll || undefined}
      data-reader-overlay={fullscreenMode === "fallback" || undefined}
      data-fullscreen-fallback={fullscreenMode === "fallback" || undefined} data-document-id={source.id} data-document-kind={kind} data-viewer-session-id={viewerSessionId} aria-label={`${t("documentViewer")} ${source.name}`}>
      {reader ? <DocumentReaderBar title={source.name} kind={kind} caption={reader.caption} actions={readerActions}>
        {kind === "pdf" && <>{zoomControls}{!readOnly && <button type="button" className="reader-icon document-draw-toggle"
          aria-label={pencilLabel} title={pencilLabel} aria-pressed={drawing && (fullscreen || dedicated)}
          onClick={() => {
            if (!fullscreen && !dedicated) { setDrawing(true); void toggleFullscreen(); }
            else setDrawing(value => !value);
          }}><PenLine size={17}/></button>}</>}
        {fullscreenControl}
      </DocumentReaderBar> :
      <header className="document-viewer-header">
        <div className="document-viewer-title">
          {kind === "xlsx" ? <FileSpreadsheet size={16} /> : <FileText size={16} />}
          <strong title={source.name}>{source.name}</strong>
          <small>{kind.toUpperCase()}</small>
        </div>
        <div className="document-viewer-actions">
          {kind === "pdf" && (
            <>
              {zoomControls}
              <label className="document-draw-toggle">
                <input type="checkbox" checked={drawing} disabled={!fullscreen && !dedicated} onChange={event => setDrawing(event.target.checked)} />
                <PenLine size={15} />
                {fullscreen || dedicated ? t("drawOnPdf") : t("pdfDrawFullscreenOnly")}
              </label>
              {drawing && (fullscreen || dedicated) && (
                <>
                  {annotationControls}
                </>
              )}
              {exportControl}
            </>
          )}
          {kind === "html" && <a className="secondary-button" href={source.dataUrl} download={source.name}><Download size={15}/>Tải HTML</a>}
          {fullscreenControl}
          {onClose && <button data-guide-target="document-close" title={t("close")} onClick={onClose}><X size={16} /></button>}
        </div>
      </header>}
      {reader && kind === "pdf" && drawing && (fullscreen || dedicated) && <div className="document-reader-annotation">
        {annotationControls}
        {exportControl}
      </div>}
      {kind === "pdf" ? (
        <div className="document-reader-pdf">
          <div ref={pdfBody} className={`document-pdf-body ${spaceHeld ? "pdf-hand-active" : ""}`}
            tabIndex={0} role="region" aria-label={language === "vi" ? "Nội dung PDF" : "PDF pages"}
            onScroll={event => { if (pdf && !loading && !error) trackPdfScroll(event.currentTarget); }}
            onWheel={zoomPdfWheel} onPointerDown={beginPdfPointer} onPointerMove={movePdfPointer}
            onPointerUp={finishPdfPointer} onPointerCancel={finishPdfPointer} style={{ touchAction: annotationActive ? "none" : "auto" }}>
            {loading && <div className="document-loading">Đang render PDF…</div>}
            {error && <div className="document-error">{error}</div>}
            {pdf && !loading && !error && Array.from({ length: pageCount }, (_, index) => {
              const pageNumber = index + 1;
              const size = pdfPageSize(pageNumber);
              const zoom = pageZoom(size.width);
              const visible = (pageNumber >= visiblePages.first && pageNumber <= visiblePages.last) ||
                pageNumber === annotationPointer.current?.page;
              return <div key={pageNumber} className="pdf-page-shell" data-pdf-page={pageNumber} data-fit={fittedPdf || undefined}
                style={{ width: size.width * zoom, height: size.height * zoom }}>
                {visible && <PdfPageCanvas key={viewerSessionId} pdf={pdf} page={pageNumber}
                  errorLabel={language === "vi" ? "Không thể hiển thị trang PDF này." : "Could not display this PDF page."}/>}
                {visible && (annotationActive || strokes[pageNumber]?.length > 0) && pdfViewports[pageNumber] && <canvas
                  ref={element => {
                    if (element) annotationCanvases.current.set(pageNumber, element);
                    else annotationCanvases.current.delete(pageNumber);
                  }}
                  {...pdfCanvasSize(size.width, size.height, 1)}
                  className={`pdf-annotation-canvas annotation-${effectiveAnnotationMode} ${annotationActive ? "annotation-active" : "annotation-inactive"}`}
                  aria-hidden="true" onPointerDown={event => beginStroke(event, pageNumber)}
                  onPointerMove={moveStroke} onPointerUp={finishStroke} onPointerCancel={finishStroke}
                  onPointerLeave={() => { eraserCursor.current = null; redraw(pageNumber); }}/>}
              </div>;
            })}
          </div>
          {!loading && !error && pageCount > 0 && <footer className="document-reader-footer">{pager}</footer>}
        </div>
      ) : kind === "docx" ? <DocxViewer dataUrl={source.dataUrl} onReady={markReady} onCanvasZoom={fullscreen ? undefined : onCanvasZoom} onCanvasContext={fullscreen ? undefined : onCanvasContext}/>
        : kind === "html" ? <StoredHtmlViewer source={source} owner={owner} onReady={markReady} onCanvasZoom={onCanvasZoom} onCanvasContext={onCanvasContext} canvasZoomActive={!fullscreen}/>
        : <OfficeViewer source={source} onReady={markReady} />}
    </section>
  );
}

function StoredHtmlViewer({ source, onReady, owner, onCanvasZoom, onCanvasContext, canvasZoomActive }: {
  source: Source; onReady: () => void; owner: string | null; onCanvasZoom?: CanvasFrameZoomHandler; onCanvasContext?: CanvasFrameContextHandler; canvasZoomActive: boolean;
}) {
  const content = useMemo(() => { try { return { html: textFromDataUrl(source.dataUrl), error: "" }; } catch { return { html: "", error: "Không đọc được nội dung HTML. Hãy nhập lại file UTF-8." }; } }, [source.dataUrl]);
  return content.error ? <p role="alert" className="form-error">{content.error}</p> : <HtmlDocumentViewer controls={false} html={content.html} title={source.name} owner={owner} onReady={onReady} onCanvasZoom={onCanvasZoom} onCanvasContext={onCanvasContext} canvasZoomActive={canvasZoomActive}/>;
}

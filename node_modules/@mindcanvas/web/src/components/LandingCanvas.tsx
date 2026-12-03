import { useLayoutEffect, useRef, useState } from "react";
import { FileText, Layers2, Maximize2, MousePointer2, Network, Pencil, Redo2, RotateCcw, Undo2, X } from "lucide-react";
import type { BoardState, ToolMode, Viewport } from "@mindcanvas/shared";
import CanvasBoard from "./CanvasBoard";
import { canvasContentBounds, fittedViewport } from "../lib/editorCommands";
import type { UploadedDocument } from "../lib/documentStore";
import { sameBoardContent } from "../lib/boardEquality";
import { demoRegions, makeLandingBoard, type DemoRegion } from "../lib/landingLesson";

const shortcuts = [
  {id:"canvas", label:"Toàn cảnh", icon:Layers2, hint:"Kéo để sắp xếp tài liệu. Dùng công cụ bàn tay để di chuyển canvas."},
  {id:"sources", label:"Tài liệu", icon:FileText, hint:"Đọc hai tài liệu cạnh nhau hoặc bấm Chèn media để chọn nhiều tệp."},
  {id:"capture", label:"Vẽ và ghi âm", icon:Pencil, hint:"Dùng bút khoanh một điểm trên đồ thị hoặc bấm mic để ghi lại lời giải thích."},
  {id:"mindmap", label:"Mind map", icon:Network, hint:"Chọn một nút rồi bấm dấu + trên thanh công cụ để thêm nhánh. Bấm đúp để sửa tên."},
] as const;
const tools: ToolMode[] = ["select","hand","text","pen","highlighter","eraser","connector"];
type History = { board: BoardState; past: BoardState[]; future: BoardState[] };
type RegionBounds = typeof demoRegions[DemoRegion];
const monochrome = {
  light:{ ink:"#111111", fill:"#E2E2E2", highlighter:"#A6A6A6" },
  dark:{ ink:"#F5F5F5", fill:"#474747", highlighter:"#ADADAD" },
};
export default function LandingCanvas({ initialBoard, documents, regions, initialView, visible = true, neutral, dark }: {
  initialBoard?: BoardState; documents?: UploadedDocument[]; regions?: Partial<Record<DemoRegion, RegionBounds>>;
  initialView?: RegionBounds; visible?: boolean; neutral?: boolean; dark?: boolean;
} = {}) {
  const start = (): History => ({ board:structuredClone(initialBoard ?? makeLandingBoard()), past:[], future:[] });
  const [history, setHistory] = useState(start);
  const [region, setRegion] = useState<DemoRegion | "start">(initialView ? "start" : "canvas");
  const [interacted, setInteracted] = useState(false);
  const interact = () => { if (!interacted) setInteracted(true); };
  const [expanded, setExpanded] = useState(false);
  const [touch, setTouch] = useState(() => window.matchMedia?.("(pointer: coarse), (max-width: 640px)")?.matches ?? false);
  const shell = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);

  const fit = (target: DemoRegion | "start"): Viewport => {
    const { width, height } = (surface.current?.querySelector(".editor-frame") ?? surface.current)?.getBoundingClientRect() ?? {width:1000,height:600};
    const complete = initialBoard ? canvasContentBounds(initialBoard) ?? demoRegions.canvas : demoRegions.canvas;
    const bounds = target === "start" ? initialView ?? complete : regions?.[target] ?? (initialBoard ? complete : demoRegions[target]);
    return fittedViewport(bounds, width || 1000, height || 600);
  };
  const frameTo = (target: DemoRegion | "start") => {
    const viewport = fit(target);
    setRegion(target);
    setHistory(current => ({...current, board:{...current.board, viewport}}));
  };
  useLayoutEffect(() => {
    const query = window.matchMedia?.("(pointer: coarse), (max-width: 640px)");
    const onChange = (event: MediaQueryListEvent) => setTouch(event.matches);
    query?.addEventListener?.("change", onChange);
    const fromHash = () => {
      const hash = window.location.hash.slice(1);
      if (hash === "sources" || hash === "capture" || hash === "mindmap") frameTo(hash);
    };
    const frame = requestAnimationFrame(() => {
      const hash = window.location.hash.slice(1);
      if (hash === "sources" || hash === "capture" || hash === "mindmap") fromHash();
      else frameTo(initialView ? "start" : "canvas");
    });
    window.addEventListener("hashchange", fromHash);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", fromHash);
      query?.removeEventListener?.("change", onChange);
    };
  }, []);

  useLayoutEffect(() => {
    if (!expanded || !shell.current) return;
    const active = shell.current;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    const hidden: HTMLElement[] = [];
    for (let current: HTMLElement | null = active; current && current !== document.body; current = current.parentElement) {
      for (const sibling of current.parentElement?.children ?? []) {
        if (sibling instanceof HTMLElement && sibling !== current && !sibling.inert && current.parentElement !== document.body) {
          sibling.inert = true;
          hidden.push(sibling);
        }
      }
    }
    document.body.style.overflow = "hidden";
    expandButton.current?.focus({preventScroll:true});
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open], .document-viewer.is-fullscreen")) {
        setExpanded(false);
      }
    }
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("keydown", onEscape);
      document.body.style.overflow = previousOverflow;
      hidden.forEach(element => { element.inert = false; });
      if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
    };
  }, [expanded]);

  const commit = (next: BoardState) => setHistory(current => sameBoardContent(current.board, next) ? current
    : {board:next, past:[...current.past.slice(-19),current.board], future:[]});
  const viewportChange = (next: BoardState) => setHistory(current => ({...current, board:{...current.board, viewport:next.viewport}}));
  const undo = () => setHistory(current => {
    const previous = current.past.at(-1);
    return previous ? {board:{...previous, viewport:current.board.viewport}, past:current.past.slice(0,-1), future:[current.board,...current.future]} : current;
  });
  const redo = () => setHistory(current => {
    const next = current.future[0];
    return next ? {board:{...next, viewport:current.board.viewport}, past:[...current.past,current.board], future:current.future.slice(1)} : current;
  });
  const reset = () => {
    if (history.past.length && !window.confirm("Đặt lại canvas thử và bỏ các chỉnh sửa hiện tại?")) return;
    const fresh = start();
    fresh.board.viewport = fit("canvas");
    setRegion("canvas");
    setHistory(fresh);
  };

  return <div className="landing-board-placeholder" data-engaged={interacted || expanded}
    onPointerDownCapture={interact} onWheelCapture={interact} onKeyDownCapture={interact}>
    <div className={`landing-board-shell${expanded ? " is-expanded" : touch ? " is-touch-preview" : ""}`} ref={shell} role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined} aria-label="Canvas dùng thử">
      <div className="landing-board-header">
        <div className="landing-demo-views" role="group" aria-label="Vùng canvas">
          {shortcuts.map(({id, label, icon:Icon}) => <button type="button" key={id} aria-pressed={region === id} onClick={() => frameTo(id)}><Icon size={16}/>{label}</button>)}
        </div>
        <div className="landing-board-actions" role="group" aria-label="Thao tác canvas">
          <button type="button" className="landing-surface-icon" title="Hoàn tác" aria-label="Hoàn tác" disabled={!history.past.length} onClick={undo}><Undo2 size={17}/></button>
          <button type="button" className="landing-surface-icon" title="Làm lại" aria-label="Làm lại" disabled={!history.future.length} onClick={redo}><Redo2 size={17}/></button>
          <button type="button" className="landing-surface-icon" title="Đặt lại bản mẫu" aria-label="Đặt lại bản mẫu" onClick={reset}><RotateCcw size={16}/></button>
          <button type="button" className="landing-expand" ref={expandButton} onClick={() => setExpanded(value => !value)}>
            {expanded ? <><X size={17}/> Đóng</> : <><Maximize2 size={16}/> Mở rộng</>}
          </button>
        </div>
      </div>
      <div className="landing-board-surface" ref={surface}>
        <div className="landing-board-editor" inert={touch && !expanded}>
          <CanvasBoard key={history.board.id} embeddedDemo demoPalette={neutral ? monochrome[dark ? "dark" : "light"] : undefined} board={history.board} documents={documents} onChange={commit} onViewportChange={viewportChange}
            onUndo={undo} onRedo={redo} canUndo={!!history.past.length} canRedo={!!history.future.length}
            onSave={() => {}} isFullscreen={expanded} onToggleFullscreen={expanded ? () => setExpanded(false) : undefined}
            visibleToolIds={tools} showMobileZoomControls/>
        </div>
        {touch && !expanded && <div className="landing-touch-cover"><button type="button" className="landing-cta" onClick={() => setExpanded(true)}><Maximize2 size={16}/> Mở rộng để thao tác</button></div>}
      </div>
      <p className="landing-board-hint" data-guide={visible && !interacted && !expanded}>
        <MousePointer2 size={15} aria-hidden="true"/>{region === "start" ? "Kéo một tài liệu hoặc mở Toàn cảnh để khám phá cả bảng." : shortcuts.find(item => item.id === region)?.hint}
      </p>
    </div>
  </div>;
}

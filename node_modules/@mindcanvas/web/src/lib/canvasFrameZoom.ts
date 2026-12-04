import type { ViewportAnchor } from "./canvasViewport";

type WheelZoom = { kind: "wheel"; deltaY: number; deltaMode: number };
type PinchZoom = { kind: "pinch"; factor: number };
export type CanvasFrameZoom = (WheelZoom | PinchZoom) & { x: number; y: number };
export type CanvasFrameZoomHandler = (frame: HTMLIFrameElement, zoom: CanvasFrameZoom) => void;
export type CanvasFrameContextHandler = (frame: HTMLIFrameElement, point: ViewportAnchor) => void;

type NativePinch = Event & { scale: number; clientX: number; clientY: number };

// Safari reports a scale from the beginning of the gesture.
export function listenCanvasPinch(
  target: EventTarget,
  accepts: (event: Event) => boolean,
  zoomAt: (scale: number, x: number, y: number) => void,
) {
  let previousScale = 1;
  let active = false;
  let pointer: ViewportAnchor | undefined;
  const trackPointer = (event: Event) => {
    const {clientX, clientY} = event as MouseEvent;
    pointer = {x:clientX, y:clientY};
  };
  const start = (event: Event) => {
    active = accepts(event);
    if (!active) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    previousScale = 1;
  };
  const change = (event: Event) => {
    if (!active || !accepts(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const {scale, clientX, clientY} = event as NativePinch;
    if (!Number.isFinite(scale) || scale <= 0) return;
    const factor = scale / previousScale;
    previousScale = scale;
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) zoomAt(factor, clientX, clientY);
    else if (pointer) zoomAt(factor, pointer.x, pointer.y);
  };
  const end = (event: Event) => {
    if (active && accepts(event)) event.preventDefault();
    active = false;
  };
  const options = { capture: true, passive: false };
  target.addEventListener("gesturestart", start, options);
  target.addEventListener("gesturechange", change, options);
  target.addEventListener("gestureend", end, options);
  target.addEventListener("mousemove", trackPointer, {passive:true});
  return () => {
    target.removeEventListener("gesturestart", start, true);
    target.removeEventListener("gesturechange", change, true);
    target.removeEventListener("gestureend", end, true);
    target.removeEventListener("mousemove", trackPointer);
  };
}

function frameContextTarget(event: MouseEvent, scope: Window) {
  const target = event.target as Element | null;
  const selection = scope.getSelection();
  return !event.defaultPrevented && !target?.closest?.("a,button,input,textarea,select,label,summary,[role=button],[contenteditable],video,audio")
    && (!selection || selection.isCollapsed);
}

export function listenCanvasFrameContext(scope: Window, enabled: () => boolean, show: (point: ViewportAnchor) => void,
  accepts = frameContextTarget) {
  const context = (event: MouseEvent) => {
    if (!enabled() || !accepts(event, scope)) return;
    event.preventDefault();
    show({ x: event.clientX / Math.max(1, scope.innerWidth), y: event.clientY / Math.max(1, scope.innerHeight) });
  };
  scope.addEventListener("contextmenu", context);
  return () => scope.removeEventListener("contextmenu", context);
}

function wireFrameZoom(token: string, listenPinch: typeof listenCanvasPinch, listenContext: typeof listenCanvasFrameContext,
  acceptsContext: typeof frameContextTarget) {
  let active = true;
  let contextActive = false;
  window.addEventListener("message", event => {
    if (event.source === window.parent && event.data?.type === "mindcanvas-frame-zoom-mode" && event.data.token === token) {
      active = event.data.active === true;
      contextActive = event.data.contextActive === true;
    }
  });
  const send = (x: number, y: number, movement: WheelZoom | PinchZoom) => {
    window.parent.postMessage({
      type: "mindcanvas-frame-zoom",
      token,
      x: x / Math.max(1, window.innerWidth),
      y: y / Math.max(1, window.innerHeight),
      ...movement,
    }, "*");
  };
  window.addEventListener("wheel", event => {
    if (!active || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    send(event.clientX, event.clientY, {kind:"wheel", deltaY:event.deltaY, deltaMode:event.deltaMode});
  }, {capture:true, passive:false});
  listenPinch(window, () => active, (factor, x, y) => send(x, y, {kind:"pinch", factor}));
  listenContext(window, () => contextActive, point => {
    window.parent.postMessage({ type: "mindcanvas-frame-context", token, ...point }, "*");
  }, acceptsContext);
}

export function canvasFrameZoomScript(token: string) {
  return `(${wireFrameZoom.toString()})(${JSON.stringify(token).replaceAll("<", "\\u003c")}, ${listenCanvasPinch.toString()}, ${listenCanvasFrameContext.toString()}, ${frameContextTarget.toString()});`;
}

export function readCanvasFrameZoom(event: MessageEvent, frame: HTMLIFrameElement, token: string): CanvasFrameZoom | null {
  const data = event.data;
  if (!frame.contentWindow || event.source !== frame.contentWindow || data?.type !== "mindcanvas-frame-zoom" || data.token !== token) return null;
  const {x, y} = data;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null;
  if (data.kind === "wheel" && Number.isFinite(data.deltaY) && [0, 1, 2].includes(data.deltaMode)) {
    return { x, y, kind:"wheel", deltaY:data.deltaY, deltaMode:data.deltaMode };
  }
  if (data.kind === "pinch" && Number.isFinite(data.factor) && data.factor > 0) {
    return { x, y, kind:"pinch", factor:data.factor };
  }
  return null;
}

export function readCanvasFrameContext(event: MessageEvent, frame: HTMLIFrameElement, token: string): ViewportAnchor | null {
  const data = event.data;
  if (!frame.contentWindow || event.source !== frame.contentWindow || data?.type !== "mindcanvas-frame-context" || data.token !== token) return null;
  const { x, y } = data;
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export function canvasFrameClientPoint(frame: HTMLIFrameElement, zoom: ViewportAnchor, rotation: number): ViewportAnchor {
  const rect = frame.getBoundingClientRect();
  if (!rotation) return { x:rect.left + zoom.x * rect.width, y:rect.top + zoom.y * rect.height };
  const angle = rotation * Math.PI / 180;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const width = frame.clientWidth, height = frame.clientHeight;
  const scale = rect.width / Math.max(1, Math.abs(width * cos) + Math.abs(height * sin));
  const x = (zoom.x - .5) * width * scale, y = (zoom.y - .5) * height * scale;
  return { x:rect.left + rect.width / 2 + x * cos - y * sin, y:rect.top + rect.height / 2 + x * sin + y * cos };
}

import { useEffect, type RefObject } from "react";

const edgeTolerance = 1;

function readerScrollContainers(start: Element, reader: HTMLElement) {
  const containers: Element[] = [];
  for (let node: Element | null = start; node && reader.contains(node); node = node.parentElement) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)) containers.push(node);
  }
  return containers;
}

/** Older WebKit can pass an exhausted reader gesture to the viewport. */
export function useReaderScrollBoundary(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const reader = ref.current;
    if (!reader || !enabled) return;
    let origin: { containers: Element[]; x: number; y: number } | null = null;

    const reset = () => { origin = null; };
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      const target = event.target;
      origin = event.touches.length === 1 && target instanceof Element &&
        !target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")
        ? { containers: readerScrollContainers(target, reader), x: touch.clientX, y: touch.clientY }
        : null;
    };
    const move = (event: TouchEvent) => {
      if (event.touches.length !== 1) { reset(); return; }
      if (!origin || event.defaultPrevented || !event.cancelable) return;
      const touch = event.touches[0];
      const deltaY = touch.clientY - origin.y;
      if (Math.abs(deltaY) < 4 || Math.abs(deltaY) <= Math.abs(touch.clientX - origin.x)) return;
      origin.x = touch.clientX;
      origin.y = touch.clientY;
      const canScroll = origin.containers.some(node => {
        const extent = node.scrollHeight - node.clientHeight;
        return extent > edgeTolerance && (deltaY > 0
          ? node.scrollTop > edgeTolerance
          : node.scrollTop < extent - edgeTolerance);
      });
      if (!canScroll) event.preventDefault();
    };

    reader.addEventListener("touchstart", start, { passive: true });
    reader.addEventListener("touchmove", move, { passive: false });
    reader.addEventListener("touchend", reset);
    reader.addEventListener("touchcancel", reset);
    return () => {
      reader.removeEventListener("touchstart", start);
      reader.removeEventListener("touchmove", move);
      reader.removeEventListener("touchend", reset);
      reader.removeEventListener("touchcancel", reset);
    };
  }, [enabled, ref]);
}

import { useEffect, type RefObject } from "react";

const keepsNativeWheel = [
  "dialog", ".landing-board-shell", ".document-viewer", ".lab-player", ".music-link-frame",
  "iframe", "textarea", "select", "input", "[contenteditable=true]", "[data-reader-scroll-guard]",
].join(",");

function wheelPixels(event: WheelEvent, height: number) {
  const mode = event.deltaMode;
  if (mode === 1) return event.deltaY * 32;
  if (mode === 2) return event.deltaY * height;
  const amount = Math.abs(event.deltaY);
  const legacyDelta = Math.abs((event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0);
  const discrete = amount >= 36 && (amount % 100 === 0 || amount % 120 === 0 || legacyDelta > 0 && legacyDelta % 120 === 0);
  return discrete ? event.deltaY : 0;
}

export function useLandingScroll(root: RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    const page = root.current;
    if (!page || !enabled || !window.matchMedia) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse)");
    let frame = 0;
    let scroller: Element | null = null;
    let goal = 0, position = 0, written = 0, direction = 0, lastFrame = 0, lastWheel = 0;

    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      scroller = null;
    };
    const tick = (now: number) => {
      if (!scroller || !scroller.isConnected || Math.abs(scroller.scrollTop - written) > 2) { stop(); return; }
      const elapsed = Math.max(1, Math.min(32, now - lastFrame));
      lastFrame = now;
      goal = Math.min(goal, scroller.scrollHeight - scroller.clientHeight);
      const finished = Math.abs(goal - position) < 1 || now - lastWheel >= 235;
      position = finished ? goal : position + (goal - position) * (1 - Math.exp(-elapsed / 56));
      scroller.scrollTo({ top:position, behavior:"instant" });
      written = scroller.scrollTop;
      if (finished) stop(); else frame = requestAnimationFrame(tick);
    };
    const wheel = (event: WheelEvent) => {
      const eventTarget = event.target;
      if (!(eventTarget instanceof Element) || preference.matches || event.defaultPrevented ||
          !event.cancelable || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
          Math.abs(event.deltaX) >= Math.abs(event.deltaY) || eventTarget.closest(keepsNativeWheel)) {
        stop(); return;
      }
      const viewport = document.scrollingElement;
      if (!viewport) return;
      const delta = wheelPixels(event, viewport.clientHeight);
      if (!delta) { stop(); return; }

      let target = viewport;
      for (let node: Element | null = eventTarget; node && node !== page; node = node.parentElement) {
        if (node.scrollHeight <= node.clientHeight + 1) continue;
        const style = getComputedStyle(node);
        if (!/auto|scroll/.test(style.overflowY)) continue;
        const canScroll = delta < 0 ? node.scrollTop > 1 : node.scrollTop + node.clientHeight < node.scrollHeight - 1;
        if (node.matches(".intro-file-list") && canScroll) { target = node; break; }
        if (canScroll || style.overscrollBehaviorY !== "auto") { stop(); return; }
      }

      const limit = target.scrollHeight - target.clientHeight;
      const current = target.scrollTop;
      if (delta < 0 ? current <= 1 : current >= limit - 1) { stop(); return; }
      event.preventDefault();
      const now = performance.now();
      const nextDirection = Math.sign(delta);
      if (scroller !== target || direction !== nextDirection || Math.abs(current - written) > 2) {
        stop();
        scroller = target;
        position = goal = written = current;
        direction = nextDirection;
        lastFrame = now;
      }
      const maximumLead = Math.max(160, Math.min(440, target.clientHeight * .75));
      goal = Math.max(0, Math.min(limit, current + maximumLead, Math.max(current - maximumLead, goal + delta)));
      lastWheel = now;
      if (!frame) frame = requestAnimationFrame(tick);
    };

    page.addEventListener("wheel", wheel, { passive:false });
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("keydown", stop, true);
    window.addEventListener("hashchange", stop);
    window.addEventListener("resize", stop);
    preference.addEventListener?.("change", stop);
    return () => {
      stop();
      page.removeEventListener("wheel", wheel);
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("keydown", stop, true);
      window.removeEventListener("hashchange", stop);
      window.removeEventListener("resize", stop);
      preference.removeEventListener?.("change", stop);
    };
  }, [root, enabled]);
}

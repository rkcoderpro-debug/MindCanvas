import { useEffect, useState } from "react";

export function useLandingTyping(sample: string, delay: number, pauseOnHover = false) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [edited, setEdited] = useState<string>();
  useEffect(() => {
    if (edited !== undefined || paused || index >= sample.length) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) { setIndex(sample.length); return; }
    const timer = window.setTimeout(() => setIndex(old => Math.min(sample.length, old + 1)), index ? delay + (sample[index - 1] === "." ? 75 : 0) : 220);
    return () => window.clearTimeout(timer);
  }, [index, edited, paused, delay, sample]);
  return {
    value: edited ?? sample.slice(0, index),
    complete: edited !== undefined || index >= sample.length,
    input: {
      value: edited ?? sample.slice(0, index),
      onChange: (event: { target: { value: string } }) => setEdited(event.target.value),
      onFocus: () => setPaused(true),
      onBlur: () => setPaused(false),
      onPointerEnter: () => { if (pauseOnHover) setPaused(true); },
      onPointerLeave: (event: { currentTarget: HTMLElement }) => {
        if (pauseOnHover && document.activeElement !== event.currentTarget) setPaused(false);
      },
    },
    fill: () => { setEdited(undefined); setIndex(sample.length); },
  };
}

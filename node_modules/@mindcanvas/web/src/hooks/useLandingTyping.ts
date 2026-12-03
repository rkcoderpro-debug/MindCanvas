import { useEffect, useState } from "react";

export function useLandingTyping(sample: string, delay: number, inView = true, pauseOnHover = false) {
  const [index, setIndex] = useState(0);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [edited, setEdited] = useState<string>();
  const complete = edited !== undefined || index >= sample.length;
  const typing = inView && !complete && !focused && !(pauseOnHover && hovered);

  useEffect(() => {
    if (!typing) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const finish = () => { if (reduce?.matches) setIndex(sample.length); };
    if (reduce?.matches) { finish(); return; }
    const punctuation = /[.,;!?]/.test(sample[index - 1] ?? "");
    const timer = window.setTimeout(() => setIndex(old => Math.min(sample.length, old + 1)), index ? delay + (punctuation ? 115 : index % 6 * 2) : 260);
    reduce?.addEventListener?.("change", finish);
    return () => { window.clearTimeout(timer); reduce?.removeEventListener?.("change", finish); };
  }, [typing, index, delay, sample]);

  const value = edited ?? sample.slice(0, index);
  return {
    value, complete, typing,
    input: {
      value,
      onChange: (event: { target: { value: string } }) => setEdited(event.target.value),
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      onPointerEnter: () => { if (pauseOnHover) setHovered(true); },
      onPointerLeave: () => { if (pauseOnHover) setHovered(false); },
    },
    fill: () => { setEdited(undefined); setIndex(sample.length); },
  };
}

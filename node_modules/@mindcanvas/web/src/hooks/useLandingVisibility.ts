import { useEffect, useRef, useState } from "react";

export function useLandingVisibility<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || !window.IntersectionObserver) {
      setNear(true);
      setVisible(true);
      setRevealed(true);
      return;
    }
    const root = node.closest(".dialog-scroll");
    const preload = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setNear(true);
      preload.disconnect();
    }, { root, rootMargin:"240px 0px" });
    const onScreen = new IntersectionObserver(([entry]) => {
      const active = Boolean(entry?.isIntersecting && entry.intersectionRect.height >= Math.min(70, entry.boundingClientRect.height * .15));
      setVisible(active);
      if (active) {
        setNear(true);
        setRevealed(true);
      }
    }, { root, rootMargin:root ? "0px 0px -12px" : "-56px 0px -12px", threshold:[0,.08,.15] });
    preload.observe(node);
    onScreen.observe(node);
    return () => { preload.disconnect(); onScreen.disconnect(); };
  }, []);

  return { ref, near, visible, revealed };
}

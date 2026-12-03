import { useEffect, useRef } from "react";
import { ArrowDown, AudioLines, FileText, Network } from "lucide-react";
import { useLandingVisibility } from "../hooks/useLandingVisibility";
import LandingTheme, { type LandingThemeId } from "./LandingTheme";

export default function LandingHero({ title, description, label, selected, themes, setSelected, setHover }: {
  title: string; description: string; label: string; selected: LandingThemeId; themes: string[];
  setSelected: (theme: LandingThemeId) => void; setHover: (theme: LandingThemeId | null) => void;
}) {
  const { ref, visible } = useLandingVisibility<HTMLElement>();
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const section = ref.current;
    const art = scene.current;
    if (!section || !art || !visible) return;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce), (pointer: coarse)");
    const scroller = section.closest(".dialog-scroll");
    const scrollTarget = scroller ?? window;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const rect = section.getBoundingClientRect();
      const top = scroller?.getBoundingClientRect().top ?? 0;
      const distance = Math.min(1, Math.max(0, (top - rect.top) / Math.max(1, rect.height * .8)));
      const travel = media?.matches ? 0 : distance;
      art.style.setProperty("--intro-travel", travel.toFixed(3));
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(apply); };
    queue();
    scrollTarget.addEventListener("scroll", queue, { passive:true });
    window.addEventListener("resize", queue, { passive:true });
    media?.addEventListener?.("change", queue);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      scrollTarget.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      media?.removeEventListener?.("change", queue);
    };
  }, [ref, visible]);

  return <section id="intro" className="intro-masthead" ref={ref} data-in-view={visible}>
    <div className="intro-scene" aria-hidden="true" ref={scene}>
      <div className="intro-scene-grid"/>
      <div className="intro-float-anchor intro-float-anchor-doc"><div className="intro-float intro-float-doc">
        <FileText size={22}/><span>Ghi chú buổi học</span><strong>Học cách<br/>tự học.</strong><i/><i/><i/>
      </div></div>
      <div className="intro-float-anchor intro-float-anchor-map"><div className="intro-float intro-float-map">
        <Network size={21}/><span>Mindmap</span><div><b>Hiểu</b><b>Nhớ</b><b>Ôn</b></div>
      </div></div>
      <div className="intro-float-anchor intro-float-anchor-audio"><div className="intro-float intro-float-audio">
        <AudioLines size={20}/><span>Tự giải thích</span><i/><i/><i/><i/><i/>
      </div></div>
    </div>
    <div className="intro-masthead-copy">
      <p className="landing-kicker">{label}</p>
      <h1>{title.split("\n").map((line, index) => <span className="intro-hero-line" key={index}><span>{line}</span></span>)}</h1>
      <p>{description}</p>
      <div className="intro-hero-actions">
        <a className="intro-jump" href="#canvas">Thử canvas <ArrowDown size={17}/></a>
        <LandingTheme selected={selected} onSelect={setSelected} onPreview={setHover} themes={themes}/>
      </div>
    </div>
  </section>;
}

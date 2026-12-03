import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, MousePointer2, Palette } from "lucide-react";
import { THEME_OPTIONS, isTheme, type Theme } from "../lib/theme";
import { useLanguage } from "../lib/i18n";

export type LandingThemeId = "pure" | "black" | Theme;
const neutral = {
  pure: { label:"Trắng tinh", background:"#FFFFFF", ink:"#111111" },
  black: { label:"Đen thuần", background:"#0D0D0D", ink:"#F5F5F5" },
} as const;
function palette(id: LandingThemeId) {
  if (id === "pure" || id === "black") {
    const value = neutral[id];
    return { background:value.background, hue:value.ink, hueB:value.ink };
  }
  const value = THEME_OPTIONS.find(option => option.id === id);
  return { background:value?.browserColor ?? "#FFFFFF", hue:value?.gradient[0] ?? "#111111", hueB:value?.gradient[1] ?? "#111111" };
}
export function landingThemeStyle(id: LandingThemeId): CSSProperties {
  const { background, hue, hueB } = palette(id);
  return { "--intro-bg":background, "--intro-hue":hue, "--intro-hue-b":hueB } as CSSProperties;
}
export const isLandingDark = (id: LandingThemeId) => id === "black" || THEME_OPTIONS.some(option => option.id === id && option.tone === "dark");

export default function LandingTheme({ selected, onSelect, onPreview, themes }: {
  selected: LandingThemeId; onSelect: (theme: LandingThemeId) => void; onPreview: (theme: LandingThemeId | null) => void; themes?: string[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const clearFrame = useRef(0);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [all, setAll] = useState(false);
  const [above, setAbove] = useState(false);
  const { t } = useLanguage();
  const configured = [...new Set(themes?.filter(isTheme) ?? [])];
  const colors = configured.length ? configured : THEME_OPTIONS.map(option => option.id);
  const cancelClear = () => {
    if (clearFrame.current) cancelAnimationFrame(clearFrame.current);
    clearFrame.current = 0;
  };
  const preview = (next: LandingThemeId) => { cancelClear(); onPreview(next); };
  const clear = () => {
    cancelClear();
    clearFrame.current = requestAnimationFrame(() => { clearFrame.current = 0; onPreview(null); });
  };
  useEffect(() => () => cancelClear(), []);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const anchor = button.current?.getBoundingClientRect();
      const panel = picker.current;
      if (!anchor || !panel) return;
      const scrollport = root.current?.closest(".dialog-scroll")?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = Math.max(scrollport?.top ?? 0, viewport?.offsetTop ?? 0);
      const bottom = Math.min(scrollport?.bottom ?? window.innerHeight, (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight));
      const below = bottom - anchor.bottom - 14;
      const spaceAbove = anchor.top - top - 16;
      const placeAbove = below < Math.min(350, panel.scrollHeight + 2) + 5 && spaceAbove > below;
      setAbove(placeAbove);
      panel.style.setProperty("--intro-picker-room", Math.max(90, placeAbove ? spaceAbove : below) + "px");
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, { passive:true, capture:true });
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.visualViewport?.removeEventListener("resize", position);
    };
  }, [open, all]);

  useEffect(() => {
    if (!open) return;
    const close = () => { cancelClear(); setOpen(false); onPreview(null); };
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
      button.current?.focus({preventScroll:true});
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open, onPreview]);

  function tile(optionId: LandingThemeId, index: number) {
    const option = THEME_OPTIONS.find(candidate => candidate.id === optionId);
    const isNeutral = optionId === "pure" || optionId === "black";
    const label = option ? t(option.labelKey) : isNeutral ? neutral[optionId].label : optionId;
    const { background, hue } = palette(optionId);
    return <button key={optionId} type="button" aria-pressed={selected === optionId} data-theme-option={optionId} className="intro-theme-tile"
      style={{ "--intro-tile-index":Math.min(index, 6) } as CSSProperties}
      onPointerEnter={event => { if (event.pointerType !== "touch") preview(optionId); }}
      onPointerLeave={clear}
      onFocus={event => { if (event.currentTarget.matches(":focus-visible")) preview(optionId); }} onBlur={clear}
      onClick={() => {
        cancelClear();
        onSelect(optionId);
        onPreview(null);
        setOpen(false);
        button.current?.focus({preventScroll:true});
      }}>
      <span className="intro-theme-swatch" style={{ background, color:hue }}>
        <span></span><span></span><span></span>{selected === optionId && <Check size={16}/>}
      </span>
      <span>{label}</span>
    </button>;
  }

  return <div className="landing-theme-control" ref={root}>
    <button className="intro-theme-toggle" type="button" ref={button} aria-expanded={open} aria-controls={id} onClick={() => {
      cancelClear(); setHint(false); setOpen(!open); onPreview(null);
    }}><Palette size={17}/> Chọn màu giao diện <ChevronDown size={15}/></button>
    {hint && <span className="intro-theme-cursor" aria-hidden="true"><MousePointer2 size={22} fill="currentColor"/></span>}
    <div className="intro-theme-picker" id={id} ref={picker} data-open={open} data-above={above} inert={!open}>
      <div className="intro-theme-grid intro-theme-grid-neutral" role="group" aria-label="Theme trắng và đen">
        {tile("pure", 0)}{tile("black", 1)}
      </div>
      <button type="button" className="intro-theme-more" aria-expanded={all} onClick={() => { setAll(!all); clear(); }}>
        {all ? "Thu gọn màu" : "Thêm màu"}<ChevronDown size={14}/>
      </button>
      {all && <div className="intro-theme-grid" role="group" aria-label="Màu từ Workspace">{colors.map(tile)}</div>}
    </div>
  </div>;
}

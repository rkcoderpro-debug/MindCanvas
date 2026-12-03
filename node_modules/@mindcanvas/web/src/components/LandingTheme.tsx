import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, MousePointer2, Palette } from "lucide-react";
import { THEME_OPTIONS, isTheme, type Theme } from "../lib/theme";
import { useLanguage } from "../lib/i18n";

export type LandingThemeId = "pure" | Theme;
const picks: LandingThemeId[] = ["pure", "ocean", "mint", "sunset", "lavender", "forest", "cobalt", "arcticBlue"];
export function landingThemeStyle(id: LandingThemeId): CSSProperties {
  const current = THEME_OPTIONS.find(option => option.id === id);
  if (!current) return {};
  return {
    "--intro-bg": current.browserColor,
    "--intro-hue": current.gradient[0],
    "--intro-hue-b": current.gradient[1],
  } as CSSProperties;
}
export const isLandingDark = (id: LandingThemeId) => THEME_OPTIONS.some(option => option.id === id && option.tone === "dark");

export default function LandingTheme({ selected, onSelect, onPreview, themes }: {
  selected: LandingThemeId; onSelect: (theme: LandingThemeId) => void; onPreview: (theme: LandingThemeId | null) => void; themes?: string[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [all, setAll] = useState(false);
  const { t } = useLanguage();
  const configured = themes?.filter(isTheme) ?? [];
  const visible: LandingThemeId[] = configured.length ? ["pure", ...new Set(configured)] : all ? ["pure", ...THEME_OPTIONS.map(option => option.id)] : picks;
  useEffect(() => {
    if (!open) return;
    const close = () => { setOpen(false); onPreview(null); };
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { close(); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open, onPreview]);
  function select(id: LandingThemeId) {
    onSelect(id);
    onPreview(null);
    setOpen(false);
    button.current?.focus({ preventScroll:true });
  }
  return <div className="landing-theme-control" ref={root}>
    <button className="intro-theme-toggle" type="button" ref={button} aria-expanded={open} aria-controls="intro-themes" onClick={() => {
      setHint(false); setOpen(!open); onPreview(null);
    }}><Palette size={18}/> Chọn màu giao diện <ChevronDown size={16}/></button>
    {hint && <span className="intro-theme-cursor" aria-hidden="true"><MousePointer2 size={26} fill="currentColor"/></span>}
    {open && <div className="intro-theme-picker" id="intro-themes">
      <div className="intro-theme-grid" role="group" aria-label="Màu giao diện">
        {visible.map(id => {
          const option = THEME_OPTIONS.find(candidate => candidate.id === id);
          return <button key={id} type="button" aria-pressed={selected === id} className="intro-theme-tile"
            onPointerEnter={event => { if (event.pointerType !== "touch") onPreview(id); }}
            onPointerLeave={() => onPreview(null)} onFocus={() => onPreview(id)} onBlur={() => onPreview(null)}
            onClick={() => select(id)}>
            <span className="intro-theme-swatch" style={{ background:option?.browserColor ?? "#fff", color:option?.gradient[0] ?? "#19362c" }}>
              <span></span><span></span><span></span>{selected === id && <Check size={16}/>}
            </span>
            <span>{option ? t(option.labelKey) : "Trắng tinh"}</span>
          </button>;
        })}
      </div>
      {!configured.length && !all && <button type="button" className="intro-text-button" onClick={() => setAll(true)}>Xem tất cả màu</button>}
    </div>}
  </div>;
}

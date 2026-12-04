import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Check, Crown, Moon, Sun } from "lucide-react";
import { useLanguage, useTheme } from "../lib/i18n";
import { THEME_OPTIONS, isNeutralTheme, type Theme } from "../lib/theme";

type Tone = "light" | "dark";
type Props = {
  theme: Theme;
  onChange: (theme: Theme) => void;
  canUsePremium?: boolean;
  onLocked?: () => void;
};

const collections = [
  { tone: "light", label: "themeLightCollection", Icon: Sun },
  { tone: "dark", label: "themeDarkCollection", Icon: Moon },
] as const;

export default function ThemePicker({ theme, onChange, canUsePremium = false, onLocked }: Props) {
  const { t } = useLanguage();
  const { previewTheme, preview, clearPreview } = useTheme();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const tiles = useRef<HTMLDivElement>(null);
  const [tone, setTone] = useState<Tone>(() => THEME_OPTIONS.find(option => option.id === theme)?.tone ?? "light");

  useEffect(() => () => clearPreview(), [clearPreview]);

  return <div ref={root} className="theme-picker" role="group" aria-label={t("themeChoose")}
    onPointerLeave={clearPreview} onBlur={event => {
      if (!(event.relatedTarget instanceof Node) || !root.current?.contains(event.relatedTarget)) clearPreview();
    }}>
    <div className="theme-collection-switch" role="group" aria-label={t("themeChoose")}>
      {collections.map(({ tone: next, label, Icon }) => <button key={next} type="button" aria-controls={`${id}-${next}`}
        aria-pressed={tone === next} onFocus={clearPreview} onClick={() => {
          clearPreview();
          setTone(next);
          if (tiles.current) tiles.current.scrollTop = 0;
        }}>
        <Icon size={16} aria-hidden="true"/>{t(label)}
      </button>)}
    </div>
    <div ref={tiles} className="theme-collections" data-tone={tone}>
      {collections.map(({ tone: group, label, Icon }) => <section className="theme-group" key={group} data-theme-group={group}
        id={`${id}-${group}`} aria-labelledby={`${id}-${group}-label`}>
        <h3 className="theme-group-heading" id={`${id}-${group}-label`} onPointerEnter={clearPreview}>
          <Icon size={17} aria-hidden="true"/>{t(label)}
        </h3>
        <div className="theme-options-grid">{THEME_OPTIONS.filter(option => option.tone === group).map(option => {
          const selected = option.id === theme;
          const locked = option.access === "plus" && !canUsePremium;
          const previewStyle = { "--swatch-bg": option.browserColor, "--swatch-accent": option.gradient[0], "--swatch-accent-2": option.gradient[1] } as CSSProperties;
          return <button key={option.id} type="button" className="theme-option" data-theme-option={option.id}
            data-neutral={isNeutralTheme(option.id) || undefined} data-previewing={previewTheme === option.id || undefined}
            aria-pressed={selected} aria-disabled={locked} title={t(locked ? "themeLockedHint" : option.descriptionKey)}
            onPointerEnter={event => { if (event.pointerType !== "touch") preview(option.id); }}
            onFocus={() => preview(option.id)} onClick={() => {
              clearPreview();
              if (locked) onLocked?.();
              else { onChange(option.id); setTone(group); }
            }}>
            <span className="theme-preview" data-preview-theme={option.id} style={previewStyle} aria-hidden="true">
              <span className="theme-preview-sidebar"/>
              <span className="theme-preview-card"/>
              <span className="theme-preview-accent"/>
              {selected && <span className="theme-check"><Check size={12}/></span>}
            </span>
            <span className="theme-option-copy">
              <strong>{t(option.labelKey)}</strong>
              {option.access === "plus" && <span className="theme-access-badge"><Crown size={11} aria-hidden="true"/>Plus<span className="sr-only"> · {t("themePremium")}</span></span>}
            </span>
          </button>;
        })}</div>
      </section>)}
    </div>
  </div>;
}

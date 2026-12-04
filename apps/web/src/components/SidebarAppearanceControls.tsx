import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Globe2, Sparkles, X } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { THEME_OPTIONS, type Theme } from "../lib/theme";
import ThemePicker from "./ThemePicker";

type AppearancePanel = "language" | "theme" | null;

type Props = {
  collapsed: boolean;
  language: "vi" | "en";
  selectedTheme: Theme;
  onLanguageChange: (language: "vi" | "en") => void;
  onThemeChange: (theme: Theme) => void;
  canUsePremium?: boolean;
  onLockedTheme?: () => void;
};

export default function SidebarAppearanceControls({ collapsed, language, selectedTheme, onLanguageChange, onThemeChange, canUsePremium = false, onLockedTheme }: Props) {
  const { t } = useLanguage();
  const [open, setOpen] = useState<AppearancePanel>(null);
  const root = useRef<HTMLDivElement>(null);
  const themeButton = useRef<HTMLButtonElement>(null);
  const languageButton = useRef<HTMLButtonElement>(null);
  const themePanelId = useId();
  const themePanel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const shell = root.current?.closest(".app-shell");
  const selected = THEME_OPTIONS.find(option => option.id === selectedTheme) ?? THEME_OPTIONS[0];

  useLayoutEffect(() => {
    if (open !== "theme") return;
    const sidebar = root.current?.closest(".sidebar");
    if (!sidebar) return;
    const position = () => themePanel.current?.style.setProperty("--theme-rail-edge", sidebar.getBoundingClientRect().right + "px");
    position();
    closeButton.current?.focus({ preventScroll: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(position) : null;
    observer?.observe(sidebar);
    window.addEventListener("resize", position);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const pointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !themePanel.current?.contains(event.target)) setOpen(null);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      setOpen(null);
      (open === "theme" ? themeButton : languageButton).current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", pointerDown);
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("pointerdown", pointerDown);
      document.removeEventListener("keydown", keydown);
    };
  }, [open]);

  const toggle = (panel: Exclude<AppearancePanel, null>) => setOpen(current => current === panel ? null : panel);
  const chooseLanguage = (next: "vi" | "en") => {
    onLanguageChange(next);
    setOpen(null);
    languageButton.current?.focus({ preventScroll: true });
  };
  const closeTheme = () => {
    setOpen(null);
    themeButton.current?.focus({ preventScroll: true });
  };
  const chooseTheme = (next: Theme) => {
    onThemeChange(next);
    closeTheme();
  };

  return <div ref={root} className={`sidebar-appearance ${collapsed ? "appearance-collapsed" : ""}`}>
    <button ref={languageButton} className="sidebar-control-button" aria-label={t("language")} aria-expanded={open === "language"} title={t("language")} onClick={() => toggle("language")}>
      <Globe2 size={17}/><span className="sidebar-control-value">{language === "vi" ? "VI" : "EN"}</span><ChevronRight className="sidebar-control-chevron" size={15}/>
    </button>
    {open === "language" && <div className="sidebar-appearance-popover language-popover" role="dialog" aria-label={t("language")}>
      <strong>{t("language")}</strong>
      <button className={language === "vi" ? "selected" : ""} aria-pressed={language === "vi"} onClick={() => chooseLanguage("vi")}><span>Tiếng Việt</span>{language === "vi" && <Check size={15}/>}</button>
      <button className={language === "en" ? "selected" : ""} aria-pressed={language === "en"} onClick={() => chooseLanguage("en")}><span>English</span>{language === "en" && <Check size={15}/>}</button>
    </div>}

    <button ref={themeButton} className="sidebar-control-button" aria-controls={open === "theme" ? themePanelId : undefined} aria-label={t("theme")} aria-expanded={open === "theme"} title={t("theme")} onClick={() => toggle("theme")}>
      <Sparkles size={17}/><span className="sidebar-control-value">{t(selected.labelKey)}</span><ChevronRight className="sidebar-control-chevron" size={15}/>
    </button>
    {open === "theme" && createPortal(<div ref={themePanel} id={themePanelId} className="sidebar-appearance-popover theme-popover" role="dialog" aria-label={t("theme")}>
      <header className="theme-popover-heading">
        <h2><Sparkles size={17} aria-hidden="true"/>{t("theme")}</h2>
        <button ref={closeButton} type="button" className="icon-button" aria-label={t("close")} onClick={closeTheme}><X size={17}/></button>
      </header>
      <div className="theme-popover-scroll">
        <ThemePicker theme={selectedTheme} onChange={chooseTheme} canUsePremium={canUsePremium} onLocked={onLockedTheme}/>
      </div>
    </div>, shell ?? document.body)}
  </div>;
}

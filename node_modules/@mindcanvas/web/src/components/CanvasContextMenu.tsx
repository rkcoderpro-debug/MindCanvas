import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import type { Vec2 } from "@mindcanvas/shared";
import "./canvasMenus.css";

export type CanvasMenuItem = {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
} & ({ run: () => void; items?: never } | { items: CanvasMenuItem[]; run?: never });

export default function CanvasContextMenu({ anchor, title, groups, onClose }: {
  anchor: Vec2; title: string; groups: CanvasMenuItem[][]; onClose: () => void;
}) {
  const { language, t } = useLanguage();
  const root = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [submenu, setSubmenu] = useState<string | null>(null);
  const previousBranch = useRef<string | null>(null);
  const branch = groups.flat().find(item => item.label === submenu)?.items;
  const shown = branch ? [branch] : groups;

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const place = () => {
      const viewport = window.visualViewport;
      const left = (viewport?.offsetLeft ?? 0) + 8, top = (viewport?.offsetTop ?? 0) + 8;
      const width = Math.max(0, (viewport?.width ?? window.innerWidth) - 16);
      const height = Math.max(0, (viewport?.height ?? window.innerHeight) - 16);
      node.style.maxWidth = width + "px";
      node.style.maxHeight = height + "px";
      const { offsetWidth, offsetHeight } = node;
      node.style.left = Math.max(left, Math.min(anchor.x, left + width - offsetWidth)) + "px";
      node.style.top = Math.max(top, Math.min(anchor.y, top + height - offsetHeight)) + "px";
    };
    place();
    const remembered = Array.from(node.querySelectorAll<HTMLButtonElement>("[role=menuitem]")).find(item => item.getAttribute("data-command") === previousBranch.current);
    (remembered ?? node.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? node).focus({ preventScroll: true });
    previousBranch.current = null;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !node.contains(event.target)) close.current(); };
    const moved = (event: Event) => { if (!(event.target instanceof Node) || !node.contains(event.target)) close.current(); };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [anchor, submenu]);

  const back = () => { previousBranch.current = submenu; setSubmenu(null); };
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      if (submenu && event.key === "Escape") back();
      else onClose();
      return;
    }
    const items = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? []);
    const selected = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowLeft" && submenu) { event.preventDefault(); back(); return; }
    if (event.key === "ArrowRight" && items[selected]?.hasAttribute("aria-haspopup")) { event.preventDefault(); items[selected].click(); return; }
    if (!items.length) return;
    const next = { ArrowDown: (selected + 1) % items.length,
      ArrowUp: selected <= 0 ? items.length - 1 : selected - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next !== undefined) { event.preventDefault(); items[next]?.focus(); }
  };
  return createPortal(<div className="canvas-context-menu" ref={root} role="menu" aria-label={submenu ?? title} tabIndex={-1} onKeyDown={keyboard}
    onContextMenu={event => event.preventDefault()}>
    <div className="canvas-menu-heading" role="presentation">
      {submenu && <button type="button" aria-label={language === "vi" ? "Quay lại" : "Back"} onClick={back}><ArrowLeft size={16}/></button>}
      <strong title={submenu ?? title}>{submenu ?? title}</strong>
      <button type="button" aria-label={t("close")} onClick={onClose}><X size={16}/></button>
    </div>
    {shown.filter(group => group.length).map((group, index) => <div role="group" key={index}>
      {group.map(item => <button type="button" key={item.label} data-command={item.label} role="menuitem" disabled={item.disabled} tabIndex={-1}
        aria-haspopup={item.items ? "menu" : undefined} className={item.danger ? "canvas-menu-danger" : undefined}
        onClick={() => {
          if (item.items) { setSubmenu(item.label); return; }
          onClose();
          item.run();
        }}>
        <span className="canvas-menu-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span>
        {item.shortcut && <kbd>{item.shortcut}</kbd>}{item.items && <ChevronRight size={15} aria-hidden="true"/>}
      </button>)}
    </div>)}
  </div>, document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body);
}

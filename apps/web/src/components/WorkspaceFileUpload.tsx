import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { addWorkspaceFile } from "../lib/workspaceFiles";
import type { useWorkspaceFiles } from "../hooks/useWorkspaceFiles";
import type { ProjectFolder } from "../lib/projectStore";
import Dialog from "./Dialog";
import FilePicker from "./FilePicker";
import FolderTreePicker, { folderAncestors } from "./FolderTreePicker";

type Entry = { index: number; file: File; status: "queued" | "uploading" | "done" | "failed"; error?: string };
type Props = {
  owner: string | null;
  repository: ReturnType<typeof useWorkspaceFiles>;
  folders: ProjectFolder[];
  folderId?: string | null;
  disabled?: boolean;
  menu?: ReactNode;
};

export default function WorkspaceFileUpload({ owner, repository, folders, folderId, disabled, menu }: Props) {
  const { language, t } = useLanguage();
  const label = (vi: string, en: string) => language === "vi" ? vi : en;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [destination, setDestination] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const batchFolder = useRef<string | null>(null);
  const locked = useRef(false);
  const active = useRef(false);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useLayoutEffect(() => {
    const details = menuRef.current;
    const panel = panelRef.current;
    const trigger = details?.querySelector("summary");
    if (!menuOpen || !details || !details.open || !panel || !trigger) return;
    const viewport = window.visualViewport;
    const scrollArea = details.closest<HTMLElement>(".main-area");
    const topbar = scrollArea?.querySelector<HTMLElement>(":scope > .topbar");
    const dock = details.closest(".app-shell")?.querySelector<HTMLElement>(".mobile-compact-nav");
    const inset = 8, gap = 6;
    let frame = 0;

    const measure = () => {
      if (!details.open) return;
      const anchor = trigger.getBoundingClientRect();
      const origin = details.getBoundingClientRect();
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportRight = viewportLeft + (viewport?.width || document.documentElement.clientWidth);
      const viewportBottom = viewportTop + (viewport?.height || window.innerHeight);
      const area = scrollArea?.getBoundingClientRect();
      const bar = topbar?.getBoundingClientRect();
      const bottomNav = dock?.getBoundingClientRect();
      const areaTop = (area?.top ?? viewportTop) + (scrollArea?.clientTop ?? 0);
      const areaLeft = (area?.left ?? viewportLeft) + (scrollArea?.clientLeft ?? 0);
      const stickyBottom = topbar && bar?.height && /sticky|fixed/.test(getComputedStyle(topbar).position) ? bar.bottom : viewportTop;
      const left = Math.max(viewportLeft, areaLeft) + inset;
      const right = Math.min(viewportRight, areaLeft + (scrollArea?.clientWidth ?? viewportRight - viewportLeft)) - inset;
      const top = Math.max(viewportTop, areaTop, stickyBottom) + inset;
      const bottom = Math.min(viewportBottom, areaTop + (scrollArea?.clientHeight ?? viewportBottom - viewportTop),
        bottomNav?.height ? bottomNav.top : viewportBottom) - inset;

      if (anchor.bottom <= top || anchor.top >= bottom || right <= left || bottom <= top) {
        details.open = false;
        return;
      }

      panel.style.setProperty("--files-menu-width", (right - left) + "px");
      panel.dataset.positioned = "";
      const width = panel.offsetWidth;
      const naturalHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const below = Math.max(0, bottom - anchor.bottom - gap);
      const above = Math.max(0, anchor.top - gap - top);
      const openAbove = below < naturalHeight && above > below;
      const room = openAbove ? above : below;
      // Very shallow viewports can use the whole visible area and scroll the menu itself.
      const useVisibleArea = room < Math.min(132, bottom - top);
      const height = useVisibleArea ? bottom - top : room;
      const x = Math.max(left, Math.min(anchor.right - width, right - width));
      const y = useVisibleArea ? top : openAbove ? anchor.top - gap - Math.min(height, naturalHeight) : anchor.bottom + gap;
      panel.style.setProperty("--files-menu-left", (x - origin.left) + "px");
      panel.style.setProperty("--files-menu-top", (y - origin.top) + "px");
      panel.style.setProperty("--files-menu-height", height + "px");
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; measure(); });
    };
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(trigger);
    if (scrollArea) observer?.observe(scrollArea);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("pointerdown", dismiss, true);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("pointerdown", dismiss, true);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      delete panel.dataset.positioned;
    };
  }, [menuOpen, language]);

  const destinationName = (id: string | null) => folderAncestors(folders, id).map(folder => folder.name).join(" › ") ||
    label("Thư mục gốc", "Root folder");
  const available = (id: string | null) => !id || folders.some(folder => folder.id === id);
  const errorMessage = (cause: unknown) => {
    const message = cause instanceof Error ? cause.message : "";
    if (message === "WORKSPACE_FILE_SIZE") return label("Vượt quá 40 MB.", "Exceeds 40 MB.");
    if (message === "WORKSPACE_FILE_NAME") return label("Tên tệp cần có 1–255 ký tự.", "File names need 1–255 characters.");
    return label("Tải lên thất bại.", "Upload failed.");
  };

  const run = async (items: Entry[], target: string | null) => {
    if (locked.current || disabled || !available(target)) return;
    locked.current = true;
    batchFolder.current = target;
    setBusy(true);
    setChoosing(false);
    const update = (index: number, status: Entry["status"], error?: string) => {
      if (active.current) setEntries(rows => rows.map(row => row.index === index ? { ...row, status, error } : row));
    };
    try {
      for (const entry of items) {
        update(entry.index, "uploading");
        try {
          const added = await addWorkspaceFile(owner, target, entry.file);
          if (active.current) repository.setFiles(rows => [added, ...rows.filter(row => row.id !== added.id)]);
          update(entry.index, "done");
        } catch (cause) {
          update(entry.index, "failed", errorMessage(cause));
        }
      }
    } finally {
      repository.refresh();
      locked.current = false;
      if (active.current) setBusy(false);
    }
  };

  const select = (files: File[]) => {
    if (locked.current || disabled || !files.length) return;
    menuRef.current?.removeAttribute("open");
    const items = files.map((file, index) => ({ file, index, status: "queued" as const }));
    setEntries(items);
    if (folderId === undefined) {
      setDestination(null);
      setChoosing(true);
    } else {
      void run(items, folderId);
    }
  };
  const picker = <FilePicker layout="inline" className="workspace-folder-picker" multiple disabled={disabled || busy}
    aria-label={label("Thêm tài liệu", "Add files")} buttonLabel={label("Tải tệp lên", "Upload files")}
    fileNames={[]} description={label("Mọi định dạng · tối đa 40 MB mỗi tệp", "Any format · up to 40 MB per file")}
    onChange={event => select(Array.from(event.currentTarget.files ?? []))} onDropFiles={select}/>;

  return <div className="workspace-upload" data-dragging={dragging || undefined}
    onDragOver={event => {
      if (event.defaultPrevented || !Array.from(event.dataTransfer.types).includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = busy || disabled || choosing ? "none" : "copy";
      setDragging(!busy && !disabled && !choosing);
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    }}
    onDrop={event => {
      setDragging(false);
      if (event.defaultPrevented || !event.dataTransfer.files.length) return;
      event.preventDefault();
      if (!choosing) select(Array.from(event.dataTransfer.files));
    }}>
    {menu ? <details ref={menuRef} className="files-new-menu" onToggle={event => setMenuOpen(event.currentTarget.open)} onKeyDown={event => {
      if (event.key !== "Escape" || !event.currentTarget.open) return;
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus({ preventScroll: true });
    }}>
      <summary className="primary-button document-tools-upload" data-help-id="tools-upload" aria-controls={menuId}><Plus size={16} aria-hidden="true"/>{label("Mới", "New")}</summary>
      <div ref={panelRef} id={menuId} className="files-new-menu-panel" onClick={event => {
        const command = event.target instanceof Element && event.target.closest("button");
        const details = menuRef.current;
        if (!command || !details) return;
        details.open = false;
        details.querySelector("summary")?.focus({ preventScroll: true });
      }}>{picker}{menu}</div>
    </details> : picker}
    {choosing && <Dialog title={label("Tải tệp lên", "Upload files")} onClose={() => { setChoosing(false); setEntries([]); }}>
      <p>{label(`Đã chọn ${entries.length} tệp · tối đa 40 MB mỗi tệp.`, `${entries.length} selected · up to 40 MB each.`)}</p>
      <FolderTreePicker folders={folders} selected={destination} onSelect={setDestination}
        label={label("Nơi lưu", "Save to")} rootLabel={label("Thư mục gốc", "Root folder")}/>
      <footer className="actions">
        <button type="button" className="secondary-button" onClick={() => { setChoosing(false); setEntries([]); }}>{t("cancel")}</button>
        <button type="button" className="primary-button" disabled={disabled || !available(destination)} onClick={() => void run(entries, destination)}>
          {label("Tải lên", "Upload")}
        </button>
      </footer>
    </Dialog>}
    {!choosing && entries.length > 0 && <section className="workspace-upload-results" aria-label={label("Trạng thái tải lên", "Upload status")}>
      <div className="workspace-upload-summary">
        <p role="status">{entries.filter(entry => entry.status === "done").length}/{entries.length} {label("đã tải lên", "uploaded")} · {destinationName(batchFolder.current)}</p>
        {!busy && <button type="button" className="text-button" onClick={() => setEntries([])}>{t("close")}</button>}
      </div>
      <ul>{entries.map(entry => <li key={entry.index} data-upload-status={entry.status}>
        <span title={entry.file.name}>{entry.file.name}</span>
        <small>{entry.error || (entry.status === "done" ? label("Đã xong", "Done")
          : entry.status === "uploading" ? label("Đang tải", "Uploading") : label("Đang chờ", "Queued"))}</small>
        {entry.status === "failed" && <button type="button" className="text-button"
          disabled={busy || disabled || !available(batchFolder.current)} onClick={() => void run([entry], batchFolder.current)}>{t("retry")}</button>}
      </li>)}</ul>
    </section>}
  </div>;
}

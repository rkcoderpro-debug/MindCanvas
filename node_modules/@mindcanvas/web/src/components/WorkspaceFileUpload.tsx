import { useEffect, useRef, useState, type ReactNode } from "react";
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
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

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
    {menu ? <details ref={menuRef} className="files-new-menu" onKeyDown={event => {
      if (event.key !== "Escape" || !event.currentTarget.open) return;
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
      <summary className="primary-button document-tools-upload" data-help-id="tools-upload"><Plus size={16} aria-hidden="true"/>{label("Mới", "New")}</summary>
      <div onClick={event => {
        if (event.target instanceof Element && !event.target.closest(".file-picker")) menuRef.current?.removeAttribute("open");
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

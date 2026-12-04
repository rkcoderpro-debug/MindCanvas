import { useEffect, useMemo, useState } from "react";
import { Check, FileSpreadsheet, FolderOpen, Search } from "lucide-react";
import type { CanvasMediaKind } from "@mindcanvas/shared";
import type { DocumentKind, UploadedDocument } from "../lib/documentStore";
import { documentKindFor } from "../lib/documentStore";
import { useLanguage } from "../lib/i18n";
import type { ProjectFolder } from "../lib/projectStore";
import { useDocumentLibrary } from "../hooks/useDocumentLibrary";
import { useWorkspaceFiles } from "../hooks/useWorkspaceFiles";
import type { WorkspaceFile } from "../lib/workspaceFiles";
import { folderAncestors } from "./FolderTreePicker";
import Dialog from "./Dialog";

export type CanvasFileEntry =
  | { source: "workspace"; file: WorkspaceFile; kind: DocumentKind | CanvasMediaKind }
  | { source: "document"; file: UploadedDocument; kind: DocumentKind };
export type CanvasFileSource = { source: CanvasFileEntry["source"]; id: string };
export type CanvasFileFailure = { entry: CanvasFileEntry; message: string };
type Props = {
  owner: string | null; folders: ProjectFolder[]; documents: UploadedDocument[];
  mediaKind: (name: string) => CanvasMediaKind | null;
  maxBytes: (entry: CanvasFileEntry) => number;
  onInsert: (entries: CanvasFileEntry[]) => Promise<CanvasFileFailure[]>;
  onClose: () => void;
  initialSource?: CanvasFileSource;
};
const media = ["image", "video", "audio"] as const;
const formats = ["pdf", "docx", "html", "pptx", "xlsx", ...media] as const;
const keyFor = (entry: CanvasFileEntry) => entry.source + ":" + entry.file.id;
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("đ", "d").trim();

export default function CanvasFilePicker({ owner, folders, documents, mediaKind, maxBytes, onInsert, onClose, initialSource }: Props) {
  const { language, t } = useLanguage();
  const label = (vi: string, en: string) => language === "vi" ? vi : en;
  const rootName = label("Tệp của tôi", "My files");
  const repository = useWorkspaceFiles(owner, true);
  const catalog = useDocumentLibrary(owner, documents.filter(file => file.owner === (owner ?? "guest")));
  const [folder, setFolder] = useState<string | null | undefined>(undefined);
  const [locatedKey, setLocatedKey] = useState<string | null>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof formats[number] | "all" | "documents">("all");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const paths = useMemo(() => new Map(folders.map(item => [item.id, folderAncestors(folders, item.id)])), [folders]);
  const resolvedFolder = (id: string | null) => id && paths.has(id) ? id : null;
  const openFolder = (id: string | null | undefined) => { setFolder(id); setQuery(""); setLocatedKey(null); };
  const workspaceEntries = repository.files.flatMap<CanvasFileEntry>(file => {
    const kind = documentKindFor(file.name) ?? mediaKind(file.name);
    return file.ready && kind ? [{ source: "workspace", file, kind }] : [];
  });
  const workspaceIds = new Set(workspaceEntries.map(entry => entry.file.id));
  const entries: CanvasFileEntry[] = [
    ...workspaceEntries,
    ...catalog.files.filter(file => !workspaceIds.has(file.id)).map(file => ({ source: "document" as const, file, kind: file.kind })),
  ];
  const sourceEntry = initialSource && (
    entries.find(entry => entry.source === initialSource.source && entry.file.id === initialSource.id)
    ?? entries.find(entry => entry.file.id === initialSource.id)
  );
  const sourceFile = sourceEntry && sourceEntry.file;
  const sourceKey = sourceEntry ? keyFor(sourceEntry) : null;
  useEffect(() => {
    if (!sourceFile || !sourceKey || locatedKey !== undefined) return;
    setFolder(sourceFile.folderId && folders.some(item => item.id === sourceFile.folderId) ? sourceFile.folderId : null);
    setQuery(sourceFile.name);
    setLocatedKey(sourceKey);
  }, [sourceFile, sourceKey, folders, locatedKey]);

  const normalizedQuery = normalize(query);
  const visible = entries.filter(entry => {
    if (locatedKey && keyFor(entry) !== locatedKey) return false;
    if (!normalizedQuery && folder !== undefined && resolvedFolder(entry.file.folderId) !== folder) return false;
    const isDocument = entry.kind !== "image" && entry.kind !== "audio" && entry.kind !== "video";
    const matchesType = filter === "all" || (filter === "documents" ? isDocument : entry.kind === filter);
    return matchesType && normalize(entry.file.name).includes(normalizedQuery);
  }).sort((a, b) => (b.source === "workspace" ? b.file.createdAt : b.file.updatedAt).localeCompare(a.source === "workspace" ? a.file.createdAt : a.file.updatedAt));
  const children = query.trim() ? [] : folders.filter(item => resolvedFolder(item.parentId ?? null) === (folder ?? null));
  const trail = folder ? paths.get(folder) ?? [] : [];
  const availableByKey = new Map(entries.map(entry => [keyFor(entry), entry]));
  const selected = chosen.flatMap(key => {
    const entry = availableByKey.get(key);
    return entry && entry.file.size <= maxBytes(entry) ? [entry] : [];
  });
  const loading = repository.loading || catalog.loading;
  const insert = async (files: CanvasFileEntry[]) => {
    if (!files.length || busy) return;
    setBusy(true); setErrors([]);
    try {
      const failed = await onInsert(files);
      if (!failed.length) { onClose(); return; }
      setErrors(failed.map(({ message }) => message));
      const failedKeys = failed.map(({ entry }) => keyFor(entry));
      const attempted = new Set(files.map(keyFor));
      setChosen(current => [...current.filter(key => !attempted.has(key)), ...failedKeys]);
    } catch { setErrors([label("Không thể chèn tệp. Hãy thử lại.", "Could not insert the files. Try again.")]); }
    finally { setBusy(false); }
  };
  return <Dialog title={label("Chèn từ Tệp của tôi", "Insert from My files")} onClose={onClose} dismissible={!busy}>
    <div className="canvas-file-picker canvas-document-picker" aria-busy={busy}>
      <nav aria-label={label("Đường dẫn thư mục", "Folder path")}>
        <button type="button" disabled={busy} onClick={() => openFolder(null)}>{rootName}</button>
        {trail.map(item => <button type="button" key={item.id} disabled={busy} onClick={() => openFolder(item.id)}>› {item.name}</button>)}
      </nav>
      <div className="canvas-file-picker-tools">
        <button type="button" className={folder === undefined ? "primary-button" : "secondary-button"} disabled={busy} onClick={() => openFolder(undefined)}>
          {label("Tất cả thư mục", "All folders")}
        </button>
        <label className="document-search"><Search size={16} aria-hidden="true"/><input autoFocus value={query} disabled={busy}
          onChange={event => { setQuery(event.target.value); setLocatedKey(null); }}
          placeholder={label("Tìm trong mọi thư mục…", "Search all folders…")} aria-label={label("Tìm tệp", "Find a file")}/></label>
        <select value={filter} disabled={busy} aria-label={label("Loại tệp", "File type")} onChange={event => setFilter(event.target.value as typeof filter)}>
          <option value="all">{label("Mọi định dạng hỗ trợ", "All supported formats")}</option>
          <option value="documents">{label("Tài liệu", "Documents")}</option>
          {formats.map(kind => <option key={kind} value={kind}>{kind === "image" || kind === "video" || kind === "audio" ? t(kind) : kind.toUpperCase()}</option>)}
        </select>
      </div>
      {initialSource && !sourceFile && !loading && !repository.error && !catalog.error && <p role="status">{label("Tệp nguồn không còn khả dụng.", "The source file is no longer available.")}</p>}
      {(repository.error != null || catalog.error != null) && <p role="alert" className="canvas-file-picker-status">{label("Chưa tải được một phần danh mục.", "Some files could not be listed.")} <button type="button" onClick={() => { repository.refresh(); catalog.refresh(); }}>{t("retry")}</button></p>}
      <div className="canvas-document-list">
        {children.map(item => <button type="button" className="canvas-document-option canvas-file-folder" key={item.id} disabled={busy} onClick={() => openFolder(item.id)}>
          <FolderOpen size={17}/><span><strong>{item.name}</strong></span>
        </button>)}
        {visible.map(entry => {
          const key = keyFor(entry), active = chosen.includes(key);
          const limit = maxBytes(entry), tooLarge = entry.file.size > limit;
          const path = paths.get(entry.file.folderId ?? "")?.map(item => item.name) ?? [];
          return <button type="button" className="canvas-document-option" key={key} disabled={busy || tooLarge} aria-pressed={active}
            onClick={() => setChosen(current => active ? current.filter(id => id !== key) : [...current, key])}
            onDoubleClick={() => void insert([entry])}>
            <FileSpreadsheet size={17}/><span><strong>{entry.file.name}</strong>
              <small>{[rootName, ...path].join(" › ")} · {entry.kind.toUpperCase()}{tooLarge ? " · " + label("Quá", "Over") + " " + Math.round(limit / 1048576) + " MB" : ""}</small>
            </span>{active && <Check size={17}/>}
          </button>;
        })}
        {loading && <p className="canvas-file-picker-status" role="status">{t("loading")}</p>}
        {!loading && !visible.length && !children.length && <p className="canvas-file-picker-status">{label("Không có tệp phù hợp ở đây.", "No matching supported files here.")}</p>}
      </div>
      {!!errors.length && <ul role="alert" className="canvas-file-picker-status">{errors.map((failure, index) => <li key={index}>{failure}</li>)}</ul>}
      <footer className="actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>{t("cancel")}</button>
        <button type="button" className="primary-button" disabled={busy || !selected.length} onClick={() => void insert(selected)}>
          {busy ? label("Đang chèn…", "Inserting…") : label("Chèn", "Insert") + (selected.length ? " " + selected.length + " " + label("tệp", "files") : "")}
        </button>
      </footer>
    </div>
  </Dialog>;
}

import FolderTreePicker, { folderAncestors } from "./FolderTreePicker";
import { formatStorage, type AccountPlan } from "../lib/account";
import { WorkspaceShareButton } from "./WorkspaceShareDialog";
import { ensureFolderAttachments } from "../lib/shareAttachments";
import { lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownUp, ChevronRight, Download, File, FilePlus2, Folder, FolderPlus, Link2, MoreHorizontal, Move, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import Dialog from "./Dialog";
import type { useWorkspaceFiles } from "../hooks/useWorkspaceFiles";
import WorkspaceFileUpload from "./WorkspaceFileUpload";
import { useLanguage } from "../lib/i18n";
import { folderPermalink } from "../lib/folderLinks";
import { copyTextWithFallback } from "../lib/share";
import { type ProjectFolder } from "../lib/projectStore";
import { deleteWorkspaceFile, downloadWorkspaceBlob, moveWorkspaceFile, readWorkspaceFile, type WorkspaceFile } from "../lib/workspaceFiles";
import { useDocumentLibrary } from "../hooks/useDocumentLibrary";
import { downloadOwnedCloudDocument } from "../lib/documentCloud";
import { documentKindFor, type DocumentKind, type UploadedDocument } from "../lib/documentStore";
import { emitGuideAction } from "../lib/featureGuides";

type FileFilter = "all" | "folder" | "project" | "other" | DocumentKind;
export type FileSort = "newest" | "oldest" | "name" | "name-desc" | "size";
export type FilesView = "folder" | "all" | "recent";
export type FilesBrowseState = { query: string; filter: FileFilter; sort: FileSort; returnTo?: { id: string; top: number } };

const documentTypes: DocumentKind[] = ["pdf", "docx", "html", "pptx", "xlsx"];

function time(date: string) { return Date.parse(date) || 0; }


const DocumentToolsPage = lazy(() => import("./DocumentToolsPage"));

type Props = {
  owner: string | null;
  accountPlan?: AccountPlan;
  current: ProjectFolder | null;
  folders: ProjectFolder[];
  onFolder: (id: string) => void;
  onRoot: () => void;
  onNewFolder: () => void;
  onNewProject: () => void;
  onImportProject: () => void;
  view: FilesView;
  onView: (view: FilesView) => void;
  browseState: FilesBrowseState;
  onOpenFile: (id: string) => void;
  repository: ReturnType<typeof useWorkspaceFiles>;
  documents: UploadedDocument[];
  onDocumentsChanged: () => void;
  projectList: (query: string, sort: FileSort) => ReactNode;
};
export default function WorkspaceFolderArea({ owner, accountPlan, current, folders, onFolder, onRoot, onNewFolder, onNewProject,
  onImportProject, onView, view, browseState, onOpenFile, repository, documents, onDocumentsChanged, projectList }: Props) {
  const { language,t } = useLanguage();
  const vn = language === "vi";
  const label = (vi: string, en: string) => vn ? vi : en;
  const currentId = current?.id ?? null;
  const folderPaths = useMemo(() => new Map(folders.map(folder => [folder.id, folderAncestors(folders, folder.id).map(item => item.name).join(" › ")])), [folders]);

  const trail = folderAncestors(folders,currentId);
  const { files,setFiles,loading,refresh,error: readError } = repository;
  const [query, setQuery] = useState(browseState.query);
  const [filter, setFilter] = useState(browseState.filter);
  const [sort, setSort] = useState(browseState.sort);
  useEffect(() => {
    Object.assign(browseState, { query, filter, sort });
  }, [browseState, query, filter, sort]);
  const [status,setStatus] = useState("");
  const [error,setError] = useState("");
  const [working,setWorking] = useState(false);
  const [action,setAction] = useState<{ file: WorkspaceFile; kind: "move" | "delete" } | null>(null);
  const [destination,setDestination] = useState("");
  const [reading, setReading] = useState<{ file: UploadedDocument; cloud: boolean } | null>(null);
  const root = useRef<HTMLElement>(null);

  const locked = useRef(false);
  const alive = useRef(false);
  const ownedDocuments = useMemo(() => documents.filter(file => file.owner === (owner ?? "guest")), [documents, owner]);
  const catalog = useDocumentLibrary(owner, ownedDocuments);
  const inScope = (folderId: string | null) => view !== "folder" || (folderId ?? null) === currentId;
  const rootName = label("Tệp của tôi", "My files");
  const location = (folderId: string | null) => (folderId && folderPaths.get(folderId)) || label("Thư mục gốc", "Root folder");
  const workspaceIds = new Set(files.map(file => file.id));
  const libraryItems = [
    ...files.filter(file => inScope(file.folderId)).map(file => ({ source: "workspace" as const, file, date: file.createdAt, kind: documentKindFor(file.name) })),
    ...catalog.files.filter(file => !workspaceIds.has(file.id) && inScope(file.folderId))
      .map(file => ({ source: "document" as const, file, date: file.updatedAt, kind: file.kind })),
  ];
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(normalizedQuery);
  const compareName = (a: string, b: string) => a.localeCompare(b, language, { numeric: true, sensitivity: "base" });
  const ordering = view === "recent" ? "newest" : sort;
  const children = view === "folder" && (filter === "all" || filter === "folder")
    ? folders.filter(folder => (folder.parentId ?? null) === currentId && matches(folder.name))
      .sort((a, b) => compareName(a.name, b.name) * (ordering === "name-desc" ? -1 : 1)) : [];
  const shownFiles = libraryItems.filter(({ file, kind }) => matches(file.name) &&
    (filter === "all" || (filter === "other" ? !kind : filter === kind)))
    .sort((a, b) => {
      const newest = time(b.date) - time(a.date);
      const byName = compareName(a.file.name, b.file.name);
      switch (ordering) {
        case "oldest": return -newest || byName;
        case "name": return byName || newest;
        case "name-desc": return -byName || newest;
        case "size": return b.file.size - a.file.size || newest || byName;
        default: return newest || byName;
      }
    });
  const filterTypes: [FileFilter, string][] = [
    ["all", label("Tất cả", "All")],
    ...documentTypes.map((type): [FileFilter, string] => [type, type.toUpperCase()]),
    ["other", label("Tệp khác", "Other files")],
    ...(view === "folder" ? [["folder", label("Thư mục", "Folders")], ["project", "Project"]] as [FileFilter, string][] : []),
  ];
  const issue = (cause: unknown) => {
    const details = cause as { message?: string; code?: string } | null;
    if (details?.message === "WORKSPACE_FILE_SIZE") return label("vượt giới hạn 40 MB", "exceeds the 40 MB limit");
    if (details?.message === "WORKSPACE_FILE_NAME") return label("tên tệp phải có từ 1 đến 255 ký tự", "file names must contain 1–255 characters");
    if (details?.code === "PGRST205" || details?.code === "42P01") return label("Kho tệp chưa được bật trên máy chủ.", "File storage is not set up on this server.");
    return label("Không thể truy cập tệp. Hãy thử lại.", "Could not access the file. Try again.");
  };

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useLayoutEffect(() => {
    if (reading || !root.current || !browseState.returnTo || loading || catalog.loading) return;
    const { id, top } = browseState.returnTo;
    browseState.returnTo = undefined;
    const area = root.current.closest<HTMLElement>(".main-area");
    if (area) area.scrollTop = top;
    [...root.current.querySelectorAll<HTMLButtonElement>("[data-document-id]")]
      .find(button => button.dataset.documentId === id)?.focus({ preventScroll: true });
  }, [reading, browseState, loading, catalog.loading]);

  const remember = (id: string) => {
    browseState.returnTo = { id, top: root.current?.closest(".main-area")?.scrollTop ?? 0 };
  };

  const copy = async () => {
    const href = folderPermalink(currentId);
    const copied = await copyTextWithFallback(href);
    setStatus(copied ? label("Đã sao chép liên kết. Chỉ tài khoản có quyền mới mở được.", "Link copied. Only an authorized account can open it.") : href);
  };

  const download = async (file: WorkspaceFile) => {
    if (locked.current) return;
    locked.current = true; setWorking(true); setError("");
    try {
      const blob = await readWorkspaceFile(owner,file.id);
      if (alive.current) downloadWorkspaceBlob(blob,file.name);
    }
    catch (cause) { if (alive.current) setError(issue(cause)); }
    finally { locked.current = false; if (alive.current) setWorking(false); }
  };

  const openDocument = async (file: UploadedDocument) => {
    if (locked.current) return;
    locked.current = true; setWorking(true); setError("");
    try {
      const loaded = file.dataUrl ? file : owner ? await downloadOwnedCloudDocument(owner, file.id) : null;
      if (!loaded) throw new Error("DOCUMENT_UNAVAILABLE");
      if (!alive.current) return;
      remember(file.id);
      setReading({ file: { ...loaded, savedFrom: file.savedFrom }, cloud: catalog.cloudIds.has(file.id) });
      if (!file.dataUrl) onDocumentsChanged();
    } catch (cause) { if (alive.current) setError(issue(cause)); }
    finally { locked.current = false; if (alive.current) setWorking(false); }
  };

  const commit = async () => {
    if (!action || locked.current) return;
    locked.current = true; setWorking(true); setError(""); setStatus("");
    try {
      if (action.kind === "delete") {
        await deleteWorkspaceFile(owner,action.file.id);
        setFiles(rows => rows.filter(row => row.id !== action.file.id));
      } else {
        const moved = await moveWorkspaceFile(owner,action.file.id,destination || null);
        setFiles(rows => rows.map(row => row.id === moved.id ? moved : row));
      }
      setStatus(action.kind === "delete" ? label("Đã xóa tệp.", "File deleted.") : label("Đã chuyển tệp.", "File moved."));
      setAction(null);
    } catch (cause) { setError(issue(cause)); }
    finally { locked.current = false; setWorking(false); }
  };
  const enabled = !working;
  const originalFolder = action?.file.folderId && folderPaths.has(action.file.folderId) ? action.file.folderId : "";
  if (reading) return <DocumentToolsPage owner={owner} documents={documents} onDocumentsChanged={onDocumentsChanged} accountPlan={accountPlan}
    workspace={{ repository, folders, openFolder: id => id ? onFolder(id) : onRoot() }} fromWorkspace initialDocument={reading} onBack={() => setReading(null)}/>;

  return <section ref={root} className="workspace-home workspace-folder-area" data-guide-files-view={view} aria-label={current?.name ?? t("manageFolders")}>
    <nav className="workspace-folder-crumbs" aria-label={label("Đường dẫn thư mục", "Folder path")}>
      {current ? <button type="button" onClick={onRoot}>{label("Tất cả thư mục", "All folders")}</button>
        : <span aria-current="page">{rootName}</span>}
      {trail.map((folder,index) => <span key={folder.id}><ChevronRight size={14} aria-hidden="true"/>{index === trail.length-1 ? <strong aria-current="page">{folder.name}</strong> : <button type="button" onClick={() => onFolder(folder.id)}>{folder.name}</button>}</span>)}
    </nav>
    <header className="workspace-folder-header">
      <div className="files-heading">
        <h1>{current?.name ?? rootName}</h1>
        {view === "folder" && <div className="actions">
          <button type="button" className="secondary-button" onClick={() => void copy()}><Link2 size={17}/>{label("Sao chép link thư mục", "Copy folder link")}</button>
          {current && <WorkspaceShareButton item={{kind:"folder",id:current.id,title:current.name}} friends={{plan:accountPlan}} available={!!owner}
            prepare={owner ? () => ensureFolderAttachments(owner, current.id) : undefined}/>}
        </div>}
      </div>
      <div className="files-views" role="group" aria-label={label("Chế độ xem tệp", "File views")}>
        <button type="button" className="secondary-button" aria-pressed={view === "folder"} onClick={() => onView("folder")}>{label("Thư mục", "Folders")}</button>
        <button type="button" className="secondary-button manager-documents" aria-pressed={view === "all"} onClick={() => {
          onView("all");
        }}>{label("Tất cả tài liệu", "All documents")}</button>
        <button type="button" className="secondary-button" aria-pressed={view === "recent"} onClick={() => onView("recent")}>{label("Gần đây", "Recent")}</button>
      </div>
      <WorkspaceFileUpload owner={owner} repository={repository} folders={folders} folderId={view === "folder" ? currentId : undefined} disabled={!enabled}
        menu={<>
          <button type="button" className="secondary-button folder-manager-new-folder" disabled={trail.length >= 16} onClick={onNewFolder}><FolderPlus size={17}/>{current ? label("Tạo thư mục con", "New subfolder") : t("newFolder")}</button>
          <button type="button" className="secondary-button" onClick={onNewProject}><FilePlus2 size={17}/>{t("newProject")}</button>
          <button type="button" className="secondary-button" onClick={onImportProject}><Upload size={17}/>{label("Nhập Project", "Import project")}</button>
        </>}/>
    </header>
    {status && <p role="status" className="workspace-file-status">{status}</p>}
    <section className="workspace-file-box workspace-library-box document-browse-surface" aria-label={rootName}>
      <div className="workspace-file-search">
        <label className="search-field"><Search size={16} aria-hidden="true"/>
          <input type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder={label("Tìm theo tên…", "Search by name…")} aria-label={label("Tìm tên tệp", "Search file names")}/>
        </label>
        <button type="button" className="icon-button" disabled={!enabled || loading || catalog.loading}
          aria-label={label("Làm mới tài liệu", "Refresh files")} title={label("Làm mới tài liệu", "Refresh files")}
          onClick={() => { setError(""); refresh(); catalog.refresh(); onDocumentsChanged(); }}><RefreshCw size={17}/></button>
      </div>
      <div className="document-browse-filters-end files-filters">
        <div className="document-tools-tabs" role="group" aria-label={label("Loại tệp", "File type")}>
          {filterTypes.map(([type, name]) => <button key={type} type="button" aria-pressed={filter === type}
            className={filter === type ? "active" : ""} data-tool-tab={type} onClick={() => {
              setFilter(type); emitGuideAction("tools:filter:" + type);
            }}>{name}</button>)}
        </div>
        {view !== "recent" && <label className="document-browse-sort"><ArrowDownUp size={16} aria-hidden="true"/>
          <select aria-label={label("Sắp xếp tài liệu", "Sort documents")} value={sort} onChange={event => setSort(event.target.value as FileSort)}>
            <option value="newest">{label("Mới thêm", "Newest")}</option>
            <option value="oldest">{label("Cũ nhất", "Oldest")}</option>
            <option value="name">{label("Tên A–Z", "Name A–Z")}</option>
            <option value="name-desc">{label("Tên Z–A", "Name Z–A")}</option>
            <option value="size">{label("Dung lượng lớn nhất", "Largest first")}</option>
          </select>
        </label>}
      </div>
      {children.length > 0 && <ul className="workspace-file-list workspace-child-folders">
        {children.map(folder => <li key={folder.id}><Folder size={18} aria-hidden="true"/>
          <button type="button" className="workspace-file-open workspace-file-name" onClick={() => onFolder(folder.id)}>
            <strong>{folder.name}</strong>
          </button><ChevronRight size={16} aria-hidden="true"/>
        </li>)}
      </ul>}
        {(error || readError != null) && !action && <p className="form-error" role="alert">{error || issue(readError)}</p>}
        {catalog.error != null && <p className="form-error" role="alert">{label("Chưa tải được tài liệu Cloud.", "Could not load Cloud documents.")}</p>}
        {(loading || catalog.loading || working && !action) && <p role="status">{t("loading")}</p>}
        {!shownFiles.length && !children.length && filter !== "project" && filter !== "folder" && !loading && !catalog.loading &&
          <p className="files-empty">{normalizedQuery || filter !== "all" ? label("Không tìm thấy tệp phù hợp.", "No matching files.")
            : label("Chưa có tài liệu ở đây.", "No documents here yet.")}</p>}
        {!children.length && filter === "folder" && <p>{label("Không tìm thấy thư mục.", "No matching folders.")}</p>}
        {shownFiles.length > 0 && <ul className="workspace-file-list workspace-document-list document-library-list">{shownFiles.map(entry => {
          const workspaceFile = entry.source === "workspace" ? entry.file : null;
          const date = new Date(entry.date).toLocaleDateString(vn ? "vi-VN" : "en-US");
          const description = workspaceFile && !workspaceFile.ready ? label("Tải lên chưa hoàn tất", "Upload incomplete")
            : [formatStorage(entry.file.size), date].join(" · ");
          return <li key={entry.source + ":" + entry.file.id}>
            <File size={18} aria-hidden="true"/>
            <div className="files-row-body"><button type="button" className="workspace-file-open workspace-file-name" disabled={!enabled}
              data-document-id={entry.file.id} data-document-kind={entry.kind ?? "file"}
              onClick={() => {
                if (entry.kind) emitGuideAction("tools:document-open", { documentId: entry.file.id, kind: entry.kind });
                if (entry.kind === "pdf") emitGuideAction("documents:open:pdf", { documentId: entry.file.id, kind: entry.kind });
                if (entry.source === "workspace") { remember(entry.file.id); onOpenFile(entry.file.id); }
                else void openDocument(entry.file);
              }}>
              <strong title={entry.file.name}>{entry.file.name}</strong>
              <small title={description}>{description}</small>
            </button>
            {view !== "folder" && <button type="button" className="text-button files-location" title={location(entry.file.folderId)}
              onClick={() => entry.file.folderId ? onFolder(entry.file.folderId) : onRoot()}>{location(entry.file.folderId)}</button>}
            </div>
            <span className="document-browse-type">{entry.kind?.toUpperCase() ?? label("Tệp", "File")}</span>
            {workspaceFile && <details className="folder-more-menu files-row-menu">
              <summary className="icon-button" aria-label={label("Thao tác tệp", "File actions") + ": " + workspaceFile.name}><MoreHorizontal size={18}/></summary>
              <div>
                {workspaceFile.ready && <WorkspaceShareButton item={{ kind: "file", id: workspaceFile.id, title: workspaceFile.name }} friends={{ plan: accountPlan }} available={!!owner}/>}
                <button type="button" disabled={!enabled || !workspaceFile.ready}
                  onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); void download(workspaceFile); }}>
                  <Download size={17}/>{label("Tải xuống", "Download")}
                </button>
                <button type="button" disabled={!enabled || !workspaceFile.ready} onClick={event => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  setError("");
                  setDestination(workspaceFile.folderId && folderPaths.has(workspaceFile.folderId) ? workspaceFile.folderId : "");
                  setAction({ file: workspaceFile, kind: "move" });
                }}><Move size={17}/>{t("move")}</button>
                <button type="button" className="workspace-file-danger" disabled={!enabled} onClick={event => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  setError(""); setAction({ file: workspaceFile, kind: "delete" });
                }}><Trash2 size={17}/>{t("delete")}</button>
              </div>
            </details>}
          </li>;
        })}</ul>}
        {view === "folder" && (filter === "all" || filter === "project") && projectList(normalizedQuery, ordering)}
    </section>
    {action && <Dialog title={action.kind === "move" ? label("Chuyển tài liệu", "Move file") : label("Xóa tài liệu?", "Delete file?")} dismissible={!working} onClose={() => setAction(null)}>
      <p className="workspace-file-status">{action.file.name}</p>
      {action.kind === "move" && <FolderTreePicker folders={folders} selected={destination || null}
        onSelect={id => setDestination(id ?? "")} label={t("folders")} disabled={working}/>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="actions">
        <button className="secondary-button" disabled={working} onClick={() => setAction(null)}>{t("cancel")}</button>
        <button className={action.kind === "delete" ? "danger-button" : "primary-button"} disabled={working || (action.kind === "move" && destination === originalFolder)} onClick={() => void commit()}>{working ? t("loading") : action.kind === "delete" ? t("delete") : t("move")}</button>
      </footer>
    </Dialog>}
  </section>;
}

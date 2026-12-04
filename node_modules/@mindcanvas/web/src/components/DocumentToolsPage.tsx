import FolderTreePicker, { folderAncestors } from "./FolderTreePicker";
import { PageBack } from "./PageNavigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, ChevronRight, Download, FileSpreadsheet, FileText, FileType2, Folder, FolderOpen, LibraryBig, Search, Share2, Trash2, Upload } from "lucide-react";
import DocumentViewer from "./DocumentViewer";
import WorkspaceFilePreview from "./WorkspaceFilePreview";
import WorkspaceFileUpload from "./WorkspaceFileUpload";
import Dialog from "./Dialog";
import { validateHtmlDocument, textFromDataUrl } from "../lib/htmlDocument";
import { useLearningTool } from "../lib/learningNavigation";
import { deleteDocument, documentKindFor, fileToDataUrl, MAX_DOCUMENT_BYTES, saveDocument, DOCUMENT_ACCEPT, type DocumentKind, type UploadedDocument } from "../lib/documentStore";
import { downloadOwnedCloudDocument } from "../lib/documentCloud";
import { saveDocumentToStorage } from "../lib/supabase";
import { useDocumentLibrary } from "../hooks/useDocumentLibrary";
import type { AccountPlan } from "../lib/account";
import { emitGuideAction, requestFeatureGuide } from "../lib/featureGuides";
import { buildDocxPackage } from "../lib/docxModel";
import { LearningShareDialog } from "./LearningShareDialog";
import type { ReaderAction } from "./DocumentReaderBar";
import { useLanguage } from "../lib/i18n";
import { FOLDER_ROOT } from "../lib/folderLinks";
import type { useWorkspaceFiles } from "../hooks/useWorkspaceFiles";
import type { ProjectFolder } from "../lib/projectStore";
import { addWorkspaceFile, type WorkspaceFile } from "../lib/workspaceFiles";

export type LibraryWorkspace = {
  repository: ReturnType<typeof useWorkspaceFiles>;
  folders: ProjectFolder[];
  scope?: string | null;
  onScope?: (scope: string | null) => void;
  openFolder: (id: string | null) => void;
};

type Props = { owner: string | null; documents: UploadedDocument[]; onDocumentsChanged: () => void; accountPlan?: AccountPlan; onBack?: () => void; workspace?: LibraryWorkspace; fromWorkspace?: boolean; initialDocument?: { file: UploadedDocument; cloud: boolean } };
type ToolTab = "all" | DocumentKind;
type DocumentSort = "newest" | "oldest" | "name" | "name-desc" | "size";

/** Backward-compatible test/API name retained for existing callers. */
export async function buildDocx(html: string) {
  return buildDocxPackage(html);
}

const filterTabs: Array<{ id: ToolTab; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "html", label: "HTML" },
  { id: "pdf", label: "PDF" },
  { id: "docx", label: "DOCX" },
  { id: "pptx", label: "PPTX" },
  { id: "xlsx", label: "XLSX" },
];

function documentIcon(kind: DocumentKind | null) {
  return kind === "xlsx" ? FileSpreadsheet : kind === "docx" ? FileType2 : FileText;
}

/**
 * The Tools tab is intentionally a viewer hub. DOCX remains importable and
 * viewable, but the old editor route is no longer exposed from the product UI.
 * Existing stored documents are untouched and DocumentViewer remains the one
 * viewer/annotation surface for every supported file type.
 */
export default function DocumentToolsPage({ owner, documents, onDocumentsChanged, accountPlan, onBack, workspace, fromWorkspace, initialDocument }: Props) {
  const { language, t } = useLanguage();
  const label = (vi: string, en: string) => language === "vi" ? vi : en;
  const [tab, setTab] = useState<ToolTab>("all");
  const [sort, setSort] = useState<DocumentSort>("newest");
  const navigation = useLearningTool();
  const [selected, setSelected] = useState<UploadedDocument | null>(initialDocument?.file ?? null);
  const [workspaceSelection, setWorkspaceSelection] = useState<string | null>(null);
  const [localScope, setLocalScope] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const catalog = useDocumentLibrary(owner, documents, !initialDocument);
  const { setCloudFiles } = catalog;
  const [syncingSelected, setSyncingSelected] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sharing, setSharing] = useState(false);
  const [copyTarget, setCopyTarget] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const input = useRef<HTMLInputElement>(null), root = useRef<HTMLElement>(null);
  const returnTo = useRef<{ id?: string; scrollTop: number } | null>(null);
  const guideDocumentIntent = useRef<string | null>(null);
  const onViewerReady: NonNullable<Parameters<typeof DocumentViewer>[0]["onReady"]> = detail => {
    emitGuideAction("tools:viewer-ready", detail);
    if (!detail.documentId || guideDocumentIntent.current !== detail.documentId) return;
    guideDocumentIntent.current = null;
    if (detail.kind === "pdf") requestFeatureGuide("pdf-annotation", { documentId: detail.documentId, viewerSessionId: detail.sessionId, kind: detail.kind });
  };
  const rememberBrowse = (id?: string) => {
    returnTo.current = { id, scrollTop: root.current?.closest(".main-area")?.scrollTop ?? 0 };
  };
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const scope = workspace?.scope === undefined ? localScope : workspace.scope;
  const folders = workspace?.folders ?? [];
  const selectedFile = workspace?.repository.files.find(file => file.id === workspaceSelection);
  const folderTrail = folderAncestors(folders, scope ?? null);
  const currentFolder = folderTrail.at(-1);
  const scopeExists = scope === FOLDER_ROOT || !!currentFolder;
  const childFolders = folders.filter(folder => currentFolder ? folder.parentId === currentFolder.id
    : (!scope || scope === FOLDER_ROOT) && !folders.some(parent => parent.id === folder.parentId))
    .sort((a, b) => a.name.localeCompare(b.name, language));
  const allLocations = label("Tất cả vị trí", "All locations");
  const workspaceRoot = label("Workspace · Ngoài thư mục", "Workspace · No folder");
  const fromFolder = (file: WorkspaceFile) => folders.some(folder => folder.id === file.folderId) ? file.folderId : null;
  const clearPreview = () => { guideDocumentIntent.current = null; setWorkspaceSelection(null); setSelected(null); setSharing(false); setCopyTarget(null); };
  const showDocument = (file: UploadedDocument) => {
    const show = () => { setWorkspaceSelection(null); setSelected(file); };
    if (navigation) navigation.open("document-viewer", show, clearPreview);
    else show();
  };
  const showWorkspaceFile = (file: WorkspaceFile) => {
    setError(""); setNotice("");
    const show = () => { setSelected(null); setWorkspaceSelection(file.id); };
    if (navigation) navigation.open("document-viewer", show, clearPreview);
    else show();
  };
  const closeDocument = () => {
    if (initialDocument) { onBack?.(); return; }
    clearPreview(); navigation?.back();
    if (fromWorkspace) emitGuideAction("documents:back");
  };
  const changeScope = (value: string | null) => {
    if (scope === value) return;
    setTab("all"); setQuery(""); setError(""); setNotice("");
    if (workspace?.onScope) workspace.onScope(value); else setLocalScope(value);
  };
  useEffect(() => {
    if (initialDocument) return;
    guideDocumentIntent.current = null;
    setWorkspaceSelection(null); setSelected(null); setSharing(false); setCopyTarget(null);
  }, [scope, initialDocument]);
  const openDocument = async (file: UploadedDocument) => {
    setError(""); setNotice("");
    if (file.dataUrl) { showDocument(file); return; }
    if (!owner) { setError("Tài liệu này cần đăng nhập để tải từ cloud."); return; }
    setUploading(true);
    try {
      const loaded = await downloadOwnedCloudDocument(owner, file.id);
      showDocument({ ...loaded, savedFrom: file.savedFrom });
      onDocumentsChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không thể tải tài liệu từ cloud."); }
    finally { setUploading(false); }
  };

  const publishSelected = async () => {
    if (!owner || !selected || !selected.dataUrl || syncingSelected) return;
    setSyncingSelected(true); setError(""); setNotice("");
    try {
      const blob = await fetch(selected.dataUrl).then(response => response.blob());
      const file = new File([blob], selected.name, { type: selected.mimeType || blob.type });
      await saveDocumentToStorage(file, selected.id, "");
      setCloudFiles(current => [{ id: selected.id, name: selected.name, mimeType: selected.mimeType, kind: selected.kind, size: selected.size, updatedAt: selected.updatedAt }, ...current.filter(row => row.id !== selected.id)]);
      setNotice("Đã lưu tài liệu lên cloud. Bạn có thể chia sẻ tài liệu này với người khác.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không thể lưu tài liệu lên cloud."); }
    finally { setSyncingSelected(false); }
  };

  const upload = async (file?: File) => {
    if (!file || uploading) return;
    rememberBrowse();
    const kind = documentKindFor(file.name, file.type);
    if (!kind) { setError("Chỉ hỗ trợ HTML, PDF, DOCX, PPTX và XLSX."); return; }
    if (file.size > MAX_DOCUMENT_BYTES) { setError("Tài liệu vượt quá 40 MB."); return; }
    setUploading(true); setError(""); setNotice("");
    try {
      const dataUrl = await fileToDataUrl(file);
      if (kind === "html") validateHtmlDocument(textFromDataUrl(dataUrl));
      const saved = await saveDocument(owner, { name: file.name, mimeType: file.type || "application/octet-stream", kind, size: file.size, dataUrl, folderId: null });
      onDocumentsChanged();
      showDocument(saved);
      setTab(kind);
      if (owner) {
        try {
          await saveDocumentToStorage(file, saved.id, "");
          setCloudFiles(current => [{ id: saved.id, name: saved.name, mimeType: saved.mimeType, kind: saved.kind, size: saved.size, updatedAt: saved.updatedAt }, ...current.filter(row => row.id !== saved.id)]);
        } catch { setNotice("Đã lưu trên thiết bị; chưa thể tải lên cloud nên chưa chia sẻ được."); }
      }
      emitGuideAction("tools:document-open", { documentId: saved.id, kind });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không thể lưu tài liệu."); }
    finally { setUploading(false); }
  };

  const folderItems = (workspace?.repository.files ?? []).filter(file => {
    const kind = documentKindFor(file.name);
    return file.ready && (!scope || (fromFolder(file) ?? FOLDER_ROOT) === scope) && (tab === "all" || kind === tab) &&
      (!normalizedQuery || file.name.toLocaleLowerCase().includes(normalizedQuery));
  });
  const legacyItems = catalog.files.filter(file => (!scope || (file.folderId ?? FOLDER_ROOT) === scope) &&
    (tab === "all" || file.kind === tab) && (!normalizedQuery || file.name.toLocaleLowerCase().includes(normalizedQuery)));
  const collator = useMemo(() => new Intl.Collator(language, { numeric: true, sensitivity: "base" }), [language]);
  const listing = [
    ...folderItems.map(file => ({ source: "workspace" as const, file, kind: documentKindFor(file.name), date: file.createdAt })),
    ...legacyItems.map(file => ({ source: "library" as const, file, kind: file.kind, date: file.updatedAt })),
  ].sort((a, b) => {
    const newest = (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0);
    const name = collator.compare(a.file.name, b.file.name);
    switch (sort) {
      case "oldest": return -newest || name;
      case "name": return name || newest;
      case "name-desc": return -name || newest;
      case "size": return b.file.size - a.file.size || newest || name;
      default: return newest || name;
    }
  });
  const hasPreview = !!(selected || selectedFile);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || element.closest("[hidden]")) return;
    const area = element.closest<HTMLElement>(".main-area");
    if (hasPreview) {
      if (area) area.scrollTop = 0;
      element.querySelector<HTMLElement>(".document-reader-title h2")?.focus({ preventScroll: true });
    } else if (returnTo.current) {
      const previous = returnTo.current;
      returnTo.current = null;
      if (area) area.scrollTop = previous.scrollTop;
      const row = [...element.querySelectorAll<HTMLButtonElement>(".document-library-list button")]
        .find(button => button.dataset.documentId === previous.id);
      (row ?? element.querySelector<HTMLButtonElement>(".document-tools-upload"))?.focus({ preventScroll: true });
    }
  }, [hasPreview]);
  const noteOpen = (id: string, kind: DocumentKind | null) => {
    emitGuideAction("tools:document-open", { documentId: id, kind });
    if (fromWorkspace) emitGuideAction(kind === "pdf" ? "documents:open:pdf" : "documents:open", { documentId: id, kind });
  };
  const removeLocal = async (file: UploadedDocument) => {
    if (!window.confirm(label(`Xóa bản lưu trên thiết bị của “${file.name}”?`, `Remove the copy of “${file.name}” stored on this device?`))) return;
    try { await deleteDocument(owner, file.id); closeDocument(); onDocumentsChanged(); }
    catch { setError(label("Không thể xóa bản lưu trên thiết bị.", "Could not remove the local copy.")); }
  };
  const copyToFolder = async () => {
    if (!workspace || !selected || !copyTarget || copying || (copyTarget !== FOLDER_ROOT && !folders.some(folder => folder.id === copyTarget))) return;
    setCopying(true); setCopyError(false);
    try {
      const blob = await fetch(selected.dataUrl).then(response => response.blob());
      const saved = await addWorkspaceFile(owner, copyTarget === FOLDER_ROOT ? null : copyTarget, new File([blob], selected.name));
      workspace.repository.setFiles(files => [saved, ...files.filter(file => file.id !== saved.id)]);
      workspace.repository.refresh();
      setCopyTarget(null);
      setNotice(label("Đã lưu bản sao vào thư mục đã chọn.", "Saved a copy in the selected folder."));
    } catch { setCopyError(true); }
    finally { setCopying(false); }
  };
  const selectedIsCloud = selected && (initialDocument?.cloud || catalog.cloudIds.has(selected.id));
  const readerActions: ReaderAction[] = selected ? [
    { id: "download", label: label("Tải tệp gốc", "Download original"), icon: Download, href: selected.dataUrl, download: selected.name },
    ...(owner ? [selectedIsCloud
      ? { id: "share", label: label("Chia sẻ", "Share"), icon: Share2, run: () => setSharing(true) }
      : { id: "sync", label: label("Lưu lên cloud để chia sẻ", "Save to cloud to share"), icon: Upload, disabled: syncingSelected, run: () => void publishSelected() }] : []),
    ...(workspace ? [{ id: "copy", label: label("Lưu bản sao vào thư mục", "Save a copy to folder"), icon: FolderOpen, run: () => { setCopyError(false); setCopyTarget(""); } }] : []),
    ...(fromWorkspace ? [{ id: "remove", label: label("Xóa bản trên thiết bị", "Remove local copy"), icon: Trash2, danger: true, run: () => void removeLocal(selected) }] : []),
  ] : [];
  const where = selected?.savedFrom ? label("Bản sao từ ", "Copied from ") + selected.savedFrom.ownerName
    : selectedIsCloud ? "Cloud" : label("Trên thiết bị", "On this device");
  const noMatches = normalizedQuery || tab !== "all";
  const formattedDate = useMemo(() => new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en", { day: "numeric", month: "short", year: "numeric" }), [language]);
  const uploadLabel = uploading ? label("Đang tải…", "Uploading…")
    : scope ? label("Tải vào thư mục này", "Upload to this folder") : label("Tải tài liệu", "Upload document");

  return <section ref={root} className={"document-tools-page " + (hasPreview ? "document-reading-view" : "document-browse-view")}>
    {hasPreview ? <>
      <PageBack className="reader-back" guideTarget="document-back" onBack={closeDocument}>{initialDocument ? t("manageFolders") : currentFolder?.name ?? label("Danh sách tài liệu", "Document list")}</PageBack>
      <div className="document-reader-notices">
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="lab-notice" role="status">{notice}</p>}
      </div>
      <div className="document-tool-workspace">
        {selectedFile && workspace
          ? <WorkspaceFilePreview key={selectedFile.id} owner={owner} accountPlan={accountPlan} file={selectedFile} onFolder={() => {
              closeDocument();
              changeScope(fromFolder(selectedFile) ?? FOLDER_ROOT);
            }}
              dedicated={!fromWorkspace} onReady={onViewerReady}/>
          : selected && <DocumentViewer key={selected.id} owner={owner} source={selected} dedicated={!fromWorkspace && selected.kind === "pdf"}
              reader={{ actions: readerActions, caption: where }} onReady={onViewerReady}/>}
      </div>
      {sharing && selected && <LearningShareDialog kind="document" id={selected.id} title={selected.name} plan={accountPlan} available onClose={() => setSharing(false)}/>}
    </> : <>
      {onBack && <PageBack className="reader-back" onBack={onBack}>{fromWorkspace ? t("manageFolders") : t("learningHub")}</PageBack>}
      <div className="document-browse-surface">
        <header className="document-browse-header">
          <div className="document-tools-heading-inline"><span className="document-browse-symbol"><LibraryBig size={23} aria-hidden="true"/></span>
            <div><h2>{label("Thư viện tài liệu", "Document library")}</h2><small>{label("Tìm và mở tài liệu để đọc.", "Find and open a document to read.")}</small></div>
          </div>
          {workspace ? <WorkspaceFileUpload owner={owner} repository={workspace.repository} folders={folders}
            folderId={scope === FOLDER_ROOT ? null : scope ?? undefined} disabled={uploading || (!!scope && !scopeExists)}/> : <>
            <input ref={input} hidden type="file" accept={DOCUMENT_ACCEPT} onChange={event => { void upload(event.target.files?.[0]); event.currentTarget.value = ""; }}/>
            <button className="primary-button document-tools-upload" data-help-id="tools-upload" disabled={uploading}
              onClick={() => input.current?.click()}><Upload size={16}/>{uploadLabel}</button>
          </>}
        </header>
        <div className="document-browse-filters">
          <div className="document-search-area"><label className="search-field tool-document-search"><Search size={17} aria-hidden="true"/>
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder={label("Tìm theo tên tài liệu…", "Search by title…")} aria-label={label("Tìm tài liệu trong thư viện", "Search the document library")}/>
          </label>
          {workspace && <div className="document-browse-scope">
            <FolderTreePicker folders={[...folders, { id: FOLDER_ROOT, name: workspaceRoot }]}
              selected={scope && !scopeExists ? undefined : scope} onSelect={changeScope}
              label={label("Vị trí", "Location")} rootLabel={allLocations} disabled={uploading} hideLabel/>
            <button type="button" className="secondary-button" onClick={() => workspace.openFolder(currentFolder?.id ?? null)}>
              <FolderOpen size={16}/><span>{t("manageFolders")}</span>
            </button>
          </div>}
          </div>
          <div className="document-browse-filters-end">
            <div className="document-tools-tabs" role="group" aria-label={label("Loại tài liệu", "Document type")}>
              {filterTabs.map(({ id, label: name }) => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? "active" : ""} data-tool-tab={id}
                onClick={() => { setTab(id); emitGuideAction("tools:filter:" + id); }}>{id === "all" ? label("Tất cả", "All") : name}</button>)}
            </div>
            <label className="document-browse-sort"><ArrowDownUp size={16} aria-hidden="true"/>
              <select aria-label={label("Sắp xếp tài liệu", "Sort documents")} value={sort} onChange={event => setSort(event.target.value as DocumentSort)}>
                <option value="newest">{label("Mới thêm", "Recently added")}</option>
                <option value="oldest">{label("Cũ nhất", "Oldest first")}</option>
                <option value="name">{label("Tên A–Z", "Name A–Z")}</option>
                <option value="name-desc">{label("Tên Z–A", "Name Z–A")}</option>
                <option value="size">{label("Dung lượng lớn nhất", "Largest first")}</option>
              </select>
            </label>
          </div>
        </div>
        {workspace && (scope || childFolders.length > 0) && <section className="document-library-folders">
          {scope && <nav className="document-library-crumbs" aria-label={label("Đường dẫn thư mục", "Folder path")}>
            <button type="button" disabled={uploading} onClick={() => changeScope(null)}>{allLocations}</button>
            {scope === FOLDER_ROOT && <><ChevronRight size={14}/><span aria-current="page">{workspaceRoot}</span></>}
            {folderTrail.map(folder => <span key={folder.id}><ChevronRight size={14}/>
              {folder.id === scope ? <strong aria-current="page">{folder.name}</strong>
                : <button type="button" disabled={uploading} onClick={() => changeScope(folder.id)}>{folder.name}</button>}
            </span>)}
          </nav>}
          {childFolders.length > 0 && <ul className="document-library-folder-list" aria-label={label("Thư mục", "Folders")}>
            {childFolders.map(folder => <li key={folder.id}><button type="button" disabled={uploading} onClick={() => changeScope(folder.id)}>
              <Folder size={18} aria-hidden="true"/><span>{folder.name}</span><ChevronRight size={15} aria-hidden="true"/>
            </button></li>)}
          </ul>}
        </section>}
        <div className="document-reader-notices">
          {scope && !scopeExists && <p className="form-error" role="alert">{label("Không mở được thư mục đã chọn.", "The selected folder could not be opened.")}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="lab-notice" role="status">{notice}</p>}
          {workspace?.repository.error != null && <div className="form-error" role="alert">{label("Chưa tải được tài liệu Workspace.", "Could not load Workspace files.")} <button type="button" className="secondary-button" onClick={workspace.repository.refresh}>{t("retry")}</button></div>}
          {catalog.error != null && <div className="form-error" role="alert">{label("Chưa tải được tài liệu Cloud.", "Could not load Cloud documents.")} <button type="button" className="secondary-button" onClick={catalog.refresh}>{t("retry")}</button></div>}
        </div>
        <div className="document-tool-list document-browse-files" aria-label={label("Tài liệu trong thư viện", "Library documents")}>
          <div className="document-browse-list-heading"><h3>{!noMatches && sort === "newest" ? label("Tài liệu mới thêm", "Recently added") : label("Tài liệu", "Documents")}</h3>
            <small className="document-browse-count">{listing.length} {label("tài liệu", listing.length === 1 ? "document" : "documents")}</small>
          </div>
          <div className="document-library-list">
            {listing.map(entry => {
              const { file, kind } = entry, Icon = documentIcon(kind);
              const location = entry.source === "workspace" ? folderAncestors(folders, entry.file.folderId).map(folder => folder.name).join(" › ") || "Workspace"
                : entry.file.savedFrom ? label("Từ ", "From ") + entry.file.savedFrom.ownerName : catalog.cloudIds.has(file.id) ? "Cloud" : label("Thiết bị", "Device");
              const date = new Date(entry.date);
              return <button key={entry.source + ":" + file.id} type="button" data-document-id={file.id} data-document-kind={kind ?? "file"} title={file.name}
                disabled={uploading} onClick={() => {
                  guideDocumentIntent.current = file.id;
                  rememberBrowse(file.id);
                  if (entry.source === "workspace") showWorkspaceFile(entry.file); else void openDocument(entry.file);
                  noteOpen(file.id, kind);
                }}>
                <span className="document-library-file-icon"><Icon size={18} aria-hidden="true"/></span>
                <span className="document-browse-file-name"><strong>{file.name}</strong><small>{location}</small></span>
                {!Number.isNaN(date.getTime()) && <time dateTime={entry.date}>{formattedDate.format(date)}</time>}
                <span className="document-browse-type">{kind?.toUpperCase() ?? label("Tệp", "File")}</span>
                <ChevronRight size={15} aria-hidden="true"/>
              </button>;
            })}
          </div>
          {(workspace?.repository.loading || catalog.loading) && <p role="status" className="field-hint document-library-empty">{t("loading")}</p>}
          {!listing.length && !workspace?.repository.loading && !catalog.loading && <div className="document-browse-empty">
            <FileText size={30} aria-hidden="true"/><h3>{noMatches ? label("Không có tài liệu phù hợp", "No matching documents")
              : scope ? label("Vị trí này chưa có tài liệu", "No documents in this location") : label("Thư viện chưa có tài liệu", "No documents yet")}</h3>
            <p>{noMatches ? label("Thử đổi bộ lọc hoặc nhập tên khác.", "Try a different filter or search term.")
              : childFolders.length ? label("Mở một thư mục ở trên để xem tài liệu bên trong.", "Open a folder above to see its documents.")
              : scope && !scopeExists ? label("Chọn vị trí khác để tiếp tục.", "Choose another location to continue.")
              : label("Tải một tệp lên để bắt đầu đọc.", "Upload a file to start reading.")}</p>
          </div>}
        </div>
      </div>
    </>}
    {copyTarget !== null && selected && <Dialog title={label("Lưu bản sao vào thư mục", "Save a copy to folder")} dismissible={!copying} onClose={() => setCopyTarget(null)}>
      <p>{selected.name}</p>
      <FolderTreePicker folders={folders} selected={copyTarget === FOLDER_ROOT ? null : copyTarget || undefined}
        onSelect={id => setCopyTarget(id ?? FOLDER_ROOT)} label={label("Thư mục đích", "Destination folder")} disabled={copying}/>
      {copyError && <p className="form-error" role="alert">{label("Không thể lưu bản sao. Hãy thử lại.", "Could not save the copy. Try again.")}</p>}
      <footer className="actions"><button type="button" className="secondary-button" disabled={copying} onClick={() => setCopyTarget(null)}>{t("cancel")}</button><button type="button" className="primary-button" disabled={copying || !copyTarget} onClick={() => void copyToFolder()}>{copying ? t("loading") : t("save")}</button></footer>
    </Dialog>}
  </section>;
}

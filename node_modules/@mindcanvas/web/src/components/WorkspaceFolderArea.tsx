import FolderTreePicker, { folderAncestors } from "./FolderTreePicker";
import { formatStorage, type AccountPlan } from "../lib/account";
import { WorkspaceShareButton } from "./WorkspaceShareDialog";
import { ensureFolderAttachments } from "../lib/shareAttachments";
import { lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownUp, BookOpen, ChevronRight, ClipboardList, Download, File, FilePlus2, Folder, FolderPlus, Link2, MoreHorizontal, Move, Pencil, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import Dialog from "./Dialog";
import type { useWorkspaceFiles } from "../hooks/useWorkspaceFiles";
import WorkspaceFileUpload from "./WorkspaceFileUpload";
import { useLanguage } from "../lib/i18n";
import { folderPermalink } from "../lib/folderLinks";
import { copyTextWithFallback } from "../lib/share";
import { type Project, type ProjectFolder } from "../lib/projectStore";
import { deleteWorkspaceFile, downloadWorkspaceBlob, moveWorkspaceFile, readWorkspaceFile, renameWorkspaceFile, type WorkspaceFile } from "../lib/workspaceFiles";
import { useDocumentLibrary } from "../hooks/useDocumentLibrary";
import { deleteOwnedCloudDocument, downloadOwnedCloudDocument, renameOwnedCloudDocument } from "../lib/documentCloud";
import { deleteDocument, documentKindFor, renameDocument, type DocumentKind, type UploadedDocument } from "../lib/documentStore";
import { emitGuideAction } from "../lib/featureGuides";
import { useQuizzes } from "../hooks/useQuizzes";
import { useFlashcards } from "../hooks/useFlashcards";
import { useWorkspaceLearningPlaces, type WorkspaceLearningKind } from "../hooks/useWorkspaceLearningPlaces";
import WorkspaceLocation from "./WorkspaceLocation";
import { PageBack } from "./PageNavigation";

type FileFilter = "all" | "folder" | "project" | "other" | DocumentKind | WorkspaceLearningKind;
export type FileSort = "newest" | "oldest" | "name" | "name-desc" | "size";
export type FilesView = "folder" | "all" | "recent";
export type FilesBrowseState = { query: string; filter: FileFilter; sort: FileSort; returnTo?: { id: string; top: number; kind?: WorkspaceLearningKind } };

const documentTypes: DocumentKind[] = ["pdf", "docx", "html", "pptx", "xlsx"];

function time(date: string) { return Date.parse(date) || 0; }


const DocumentToolsPage = lazy(() => import("./DocumentToolsPage"));
const QuizCreateDialog = lazy(() => import("./QuizCreateDialog"));
const QuizPage = lazy(() => import("./QuizPage"));
const FlashcardsPage = lazy(() => import("./FlashcardsPage"));

type StudyItem = {
  kind: WorkspaceLearningKind; id: string; name: string; folderId: string | null; date: string; source?: "local" | "cloud";
};

type StudyEntry = { kind: WorkspaceLearningKind; id: string };
type WorkspaceFileTarget = { source: "workspace"; file: WorkspaceFile };
type FileTarget = WorkspaceFileTarget | { source: "document"; file: UploadedDocument }
  | { source: "learning"; item: StudyItem; file: { name: string; id: string } };
type FileAction = { kind: "move"; target: WorkspaceFileTarget } | { kind: "rename" | "delete"; target: FileTarget };

function filenameParts(name: string) {
  const at = name.lastIndexOf(".");
  return at > 0 && at < name.length - 1 ? { base: name.slice(0, at), suffix: name.slice(at) } : { base: name, suffix: "" };
}
function studyFromHistory(owner: string | null): StudyEntry | null {
  const entry = window.history.state?.mindcanvasWorkspaceStudy;
  if (entry?.owner !== owner || typeof entry?.id !== "string" || !["quiz", "flashcard"].includes(entry.kind)) return null;
  return entry;
}

type Props = {
  owner: string | null;
  accountPlan?: AccountPlan;
  current: ProjectFolder | null;
  folders: ProjectFolder[];
  onFolder: (id: string) => void;
  onRoot: () => void;
  onFolderAction: (folder: ProjectFolder, kind: "rename" | "delete") => void;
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
  includeLearning?: boolean;
  projects?: Project[];
  projectList: (query: string, sort: FileSort, view: FilesView) => ReactNode;
};
export default function WorkspaceFolderArea({ owner, accountPlan, current, folders, onFolder, onRoot, onFolderAction, onNewFolder, onNewProject,
  onImportProject, onView, view, browseState, onOpenFile, repository, documents, onDocumentsChanged, projectList, includeLearning = true, projects = [] }: Props) {
  const { language,t } = useLanguage();
  const vn = language === "vi";
  const label = (vi: string, en: string) => vn ? vi : en;
  const currentId = current?.id ?? null;
  const folderPaths = useMemo(() => new Map(folders.map(folder => [folder.id, folderAncestors(folders, folder.id).map(item => item.name)])), [folders]);
  const location = (id: string | null) => id && folderPaths.has(id)
    ? <WorkspaceLocation names={folderPaths.get(id)!} onOpen={() => onFolder(id)}/>
    : null;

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
  const [action,setAction] = useState<FileAction | null>(null);
  const [name, setName] = useState("");
  const [destination,setDestination] = useState("");
  const quizStore = useQuizzes(owner, includeLearning);
  const flashcardStore = useFlashcards(owner, includeLearning);
  const places = useWorkspaceLearningPlaces(owner, includeLearning);
  const [study, setStudy] = useState(() => includeLearning ? studyFromHistory(owner) : null);
  const [creatingStudy, setCreatingStudy] = useState<WorkspaceLearningKind | null>(null);
  const [deckName, setDeckName] = useState("");
  const [movingStudy, setMovingStudy] = useState<StudyItem | null>(null);
  const [studyDestination, setStudyDestination] = useState<string | null>(null);
  const [studyError, setStudyError] = useState("");
  const [studyBusy, setStudyBusy] = useState(false);
  const studyLock = useRef(false);
  const backPending = useRef(false);
  const [reading, setReading] = useState<{ file: UploadedDocument; cloud: boolean } | null>(null);
  const root = useRef<HTMLElement>(null);

  const locked = useRef(false);
  const alive = useRef(false);
  const ownedDocuments = useMemo(() => documents.filter(file => file.owner === (owner ?? "guest")), [documents, owner]);
  const catalog = useDocumentLibrary(owner, ownedDocuments);
  // Device records may still point to a folder deleted from the tree.
  const inScope = (folderId: string | null) => view !== "folder" || (folderId && folderPaths.has(folderId) ? folderId : null) === currentId;
  const rootName = label("Tệp của tôi", "My files");
  const workspaceIds = new Set(files.map(file => file.id));
  const learningItems: StudyItem[] = includeLearning ? [
    ...quizStore.quizzes.map(quiz => ({
      kind: "quiz" as const, id: quiz.id, name: quiz.title, date: quiz.updatedAt, source: quiz.source,
      folderId: places.folderFor({ kind: "quiz", id: quiz.id, source: quiz.source }),
    })),
    ...flashcardStore.decks.map(deck => ({
      kind: "flashcard" as const, id: deck.id, name: deck.name, date: deck.updatedAt, source: deck.source,
      folderId: places.folderFor({ kind: "flashcard", id: deck.id, source: deck.source }),
    })),
  ].map(item => ({ ...item, folderId: item.folderId && folderPaths.has(item.folderId) ? item.folderId : null })) : [];
  const learningPending = includeLearning && (quizStore.loading || flashcardStore.loading || places.loading);
  const libraryItems = [
    ...files.filter(file => inScope(file.folderId)).map(file => ({ source: "workspace" as const, file, date: file.createdAt, kind: documentKindFor(file.name) })),
    ...catalog.files.filter(file => !workspaceIds.has(file.id) && inScope(file.folderId))
      .map(file => ({ source: "document" as const, file, date: file.updatedAt, kind: file.kind })),
    ...learningItems.filter(item => inScope(item.folderId)).map(item => ({
      source: "learning" as const, item, file: { ...item, size: 0 }, date: item.date, kind: item.kind,
    })),
  ];
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(normalizedQuery);
  const compareName = (a: string, b: string) => a.localeCompare(b, language, { numeric: true, sensitivity: "base" });
  const ordering = view === "recent" ? "newest" : sort;
  const children = (view === "folder" && filter === "all" || filter === "folder")
    ? folders.filter(folder => (view !== "folder" || (folder.parentId ?? null) === currentId) && matches(folder.name))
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
        case "size": return Number(a.source === "learning") - Number(b.source === "learning") || b.file.size - a.file.size || newest || byName;
        default: return newest || byName;
      }
    });
  const filterTypes: [FileFilter, string][] = [
    ["all", label("Tất cả", "All")],
    ...documentTypes.map((type): [FileFilter, string] => [type, type.toUpperCase()]),
    ["other", label("Tệp khác", "Other files")],
    ...(includeLearning ? [["quiz", "Quiz"], ["flashcard", "Flashcard"]] as [FileFilter, string][] : []),
    ...(view === "folder" || includeLearning ? [["folder", label("Thư mục", "Folders")], ["project", "Project"]] as [FileFilter, string][] : []),
  ];
  const issue = (cause: unknown) => {
    const details = cause as { message?: string; code?: string } | null;
    if (details?.message === "WORKSPACE_FILE_SIZE") return label("vượt giới hạn 40 MB", "exceeds the 40 MB limit");
    if (details?.message === "WORKSPACE_FILE_NAME") return label("tên tệp phải có từ 1 đến 255 ký tự", "file names must contain 1–255 characters");
    if (details?.code === "PGRST205" || details?.code === "42P01") return label("Kho tệp chưa được bật trên máy chủ.", "File storage is not set up on this server.");
    return label("Không thể truy cập tệp. Hãy thử lại.", "Could not access the file. Try again.");
  };

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!includeLearning) return;
    const onPop = () => { backPending.current = false; setStudy(studyFromHistory(owner)); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [includeLearning, owner]);
  useLayoutEffect(() => {
    if (reading || study || !root.current || !browseState.returnTo || loading || catalog.loading ||
      (browseState.returnTo.kind && learningPending)) return;
    const { id, top, kind } = browseState.returnTo;
    browseState.returnTo = undefined;
    const area = root.current.closest<HTMLElement>(".main-area");
    if (area) area.scrollTop = top;
    [...root.current.querySelectorAll<HTMLButtonElement>(kind ? "[data-workspace-study-id]" : "[data-document-id]")]
      .find(button => kind ? button.dataset.workspaceStudyId === id && button.dataset.workspaceStudyKind === kind
        : button.dataset.documentId === id)?.focus({ preventScroll: true });
  }, [reading, study, browseState, loading, catalog.loading, learningPending]);

  const remember = (id: string, kind?: WorkspaceLearningKind) => {
    browseState.returnTo = { id, kind, top: root.current?.closest(".main-area")?.scrollTop ?? 0 };
  };
  const openStudy = ({ id, kind }: StudyItem) => {
    remember(id, kind);
    window.history.pushState({ ...window.history.state, mindcanvasWorkspaceStudy: { owner, id, kind } }, "", window.location.href);
    if (root.current) {
      const area = root.current.closest<HTMLElement>(".main-area");
      if (area) area.scrollTop = 0;
    }
    setStudy({ id, kind });
  };
  const closeStudy = () => {
    if (!studyFromHistory(owner)) { setStudy(null); return; }
    if (backPending.current) return;
    backPending.current = true;
    window.history.back();
  };

  async function placeNewStudy(item: StudyItem) {
    setCreatingStudy(null);
    const target = view === "folder" ? currentId : null;
    if (!target) return;
    try {
      await places.move(item, target);
    } catch {
      if (!alive.current) return;
      setMovingStudy(item);
      setStudyDestination(target);
      setStudyError(label("Đã tạo mục ở gốc. Hãy thử lưu lại vị trí.", "The item was created at the root. Try saving its location again."));
    }
  }

  const createDeck = async () => {
    if (!deckName.trim() || studyLock.current) return;
    studyLock.current = true;
    setStudyBusy(true); setStudyError("");
    try {
      const deck = await flashcardStore.createDeck(deckName.trim());
      if (alive.current) await placeNewStudy({ kind: "flashcard", id: deck.id, name: deck.name, source: deck.source, date: deck.updatedAt, folderId: null });
    } catch {
      setStudyError(label("Chưa tạo được bộ Flashcard.", "Could not create the flashcard deck."));
    } finally {
      studyLock.current = false; setStudyBusy(false);
    }
  };

  const moveStudy = async () => {
    if (!movingStudy || studyLock.current || (studyDestination && !folderPaths.has(studyDestination))) return;
    studyLock.current = true;
    setStudyBusy(true); setStudyError("");
    try {
      await places.move(movingStudy, studyDestination);
      setMovingStudy(null);
    } catch {
      setStudyError(label("Chưa lưu được vị trí. Hãy thử lại.", "Could not save the location. Try again."));
    } finally {
      studyLock.current = false; setStudyBusy(false);
    }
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

  const nameParts = action?.kind === "rename" && action.target.source !== "learning"
    ? filenameParts(action.target.file.name) : { base: action?.target.file.name ?? "", suffix: "" };
  const nextName = name.trim() + nameParts.suffix;
  const maxNameLength = action?.target.source === "learning" ? 120 : 255;
  const invalidName = Array.from(nextName).length > maxNameLength || /[\x00-\x1f\x7f/\\]/.test(nextName);
  const canRename = name.trim() && !invalidName && nextName !== action?.target.file.name;

  const changeLearningItem = async (item: StudyItem, kind: "rename" | "delete") => {
    if (item.kind === "quiz") {
      const quiz = quizStore.quizzes.find(value => value.id === item.id);
      if (!quiz) throw new Error("QUIZ_UNAVAILABLE");
      if (kind === "rename") await quizStore.renameQuiz(quiz, nextName);
      else await quizStore.removeQuiz(quiz, true);
    } else {
      const deck = flashcardStore.decks.find(value => value.id === item.id);
      if (!deck) throw new Error("DECK_UNAVAILABLE");
      if (kind === "rename") await flashcardStore.renameDeck(deck, nextName, true);
      else await flashcardStore.removeDeck(deck, true);
    }
  };

  const commit = async () => {
    if (!action || locked.current || (action.kind === "rename" && !canRename)) return;
    const { target, kind } = action;
    locked.current = true; setWorking(true); setError(""); setStatus("");
    try {
      if (kind === "move") {
        const moved = await moveWorkspaceFile(owner, target.file.id, destination || null);
        setFiles(rows => rows.map(row => row.id === moved.id ? moved : row));
      } else if (target.source === "workspace") {
        if (kind === "rename") {
          const renamed = await renameWorkspaceFile(owner, target.file.id, nextName);
          setFiles(rows => rows.map(row => row.id === renamed.id ? renamed : row));
        } else {
          await deleteWorkspaceFile(owner, target.file.id);
          setFiles(rows => rows.filter(row => row.id !== target.file.id));
        }
      } else if (target.source === "document") {
        const { id } = target.file;
        const isCloud = owner && catalog.cloudIds.has(id);
        if (kind === "rename") {
          if (isCloud) await renameOwnedCloudDocument(owner, id, nextName);
          if (target.file.dataUrl) await renameDocument(owner, id, nextName);
          catalog.setCloudFiles(rows => rows.map(row => row.id === id ? { ...row, name: nextName } : row));
        } else {
          if (isCloud) await deleteOwnedCloudDocument(owner, id);
          if (target.file.dataUrl) await deleteDocument(owner, id);
          catalog.setCloudFiles(rows => rows.filter(row => row.id !== id));
        }
        onDocumentsChanged();
        if (isCloud) catalog.refresh();
      } else {
        await changeLearningItem(target.item, kind);
      }
      if (!alive.current) return;
      setStatus(kind === "rename" ? label("Đã đổi tên.", "Renamed.")
        : kind === "delete" ? label("Đã xóa tệp.", "File deleted.") : label("Đã chuyển tệp.", "File moved."));
      setAction(null);
    } catch (cause) { if (alive.current) setError(issue(cause)); }
    finally { locked.current = false; if (alive.current) setWorking(false); }
  };
  const enabled = !working;
  const originalFolder = action?.kind === "move" && action.target.file.folderId && folderPaths.has(action.target.file.folderId)
    ? action.target.file.folderId : "";
  const closeMenu = (trigger: HTMLElement) => {
    const menu = trigger.closest("details");
    menu?.removeAttribute("open");
    menu?.querySelector("summary")?.focus({ preventScroll: true });
  };
  const editButtons = (target: FileTarget) => (["rename", "delete"] as const).map(kind =>
    <button key={kind} type="button" className={kind === "delete" ? "workspace-file-danger" : undefined}
      disabled={!enabled || (target.source === "document" && (catalog.loading || !!catalog.error))} onClick={event => {
        closeMenu(event.currentTarget);
        setError("");
        setName(target.source === "learning" ? target.file.name : filenameParts(target.file.name).base);
        setAction({ target, kind });
      }}>
      {kind === "rename" ? <Pencil size={17}/> : <Trash2 size={17}/>}
      {t(kind)}
    </button>);
  const folderMenu = (folder: ProjectFolder) => <details className="folder-more-menu files-row-menu">
    <summary className="icon-button" aria-label={t("folderActions") + ": " + folder.name}><MoreHorizontal size={18}/></summary>
    <div>
      <button type="button" onClick={event => { closeMenu(event.currentTarget); onFolderAction(folder, "rename"); }}>
        <Pencil size={17}/>{t("renameFolder")}
      </button>
      <button type="button" className="workspace-file-danger" onClick={event => { closeMenu(event.currentTarget); onFolderAction(folder, "delete"); }}>
        <Trash2 size={17}/>{t("deleteFolder")}
      </button>
    </div>
  </details>;
  if (study) return <>
    <PageBack onBack={closeStudy}>{label("Về Tệp của tôi", "Back to My files")}</PageBack>
    {learningPending ? <p role="status">{t("loading")}</p> : !learningItems.some(item => item.id === study.id && item.kind === study.kind)
      ? <p role="status">{label("Không tìm thấy mục này trong tài khoản hiện tại.", "This item is unavailable in the current account.")}</p>
      : study.kind === "quiz"
        ? <QuizPage owner={owner} store={quizStore} accountPlan={accountPlan} workspaceQuizId={study.id}/>
        : <FlashcardsPage owner={owner} store={flashcardStore} accountPlan={accountPlan} projects={projects} workspaceDeckId={study.id}/>}
  </>;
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
        <div className="files-title"><span aria-hidden="true"><Folder size={24}/></span><h1>{current?.name ?? rootName}</h1></div>
        {view === "folder" && <div className="actions">
          <button type="button" className="secondary-button" onClick={() => void copy()}><Link2 size={17}/>{label("Sao chép link thư mục", "Copy folder link")}</button>
          {current && <WorkspaceShareButton item={{kind:"folder",id:current.id,title:current.name}} friends={{plan:accountPlan}} available={!!owner}
            prepare={owner ? () => ensureFolderAttachments(owner, current.id) : undefined}/>}
          {current && folderMenu(current)}
        </div>}
      </div>
      <div className="files-viewbar">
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
          {includeLearning && <>
            <button type="button" className="secondary-button" data-workspace-create-study="quiz" onClick={() => { setStudyError(""); setCreatingStudy("quiz"); }}><ClipboardList size={17}/>{t("createQuiz")}</button>
            <button type="button" className="secondary-button" data-workspace-create-study="flashcard" onClick={() => { setStudyError(""); setDeckName(""); setCreatingStudy("flashcard"); }}><BookOpen size={17}/>{label("Tạo bộ Flashcard", "Create flashcard deck")}</button>
          </>}
          <button type="button" className="secondary-button" onClick={onImportProject}><Upload size={17}/>{label("Nhập Project", "Import project")}</button>
        </>}/>
      </div>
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
          onClick={() => { setError(""); refresh(); catalog.refresh(); onDocumentsChanged(); void quizStore.refresh(); void flashcardStore.refreshDecks(); void places.refresh(); }}><RefreshCw size={17}/></button>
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
          <div className="files-row-body"><button type="button" className="workspace-file-open workspace-file-name" onClick={() => onFolder(folder.id)}>
            <strong>{folder.name}</strong>
          </button>{location(folder.parentId ?? null)}</div>{folderMenu(folder)}<ChevronRight size={16} aria-hidden="true"/>
        </li>)}
      </ul>}
        {(error || readError != null) && !action && <p className="form-error" role="alert">{error || issue(readError)}</p>}
        {catalog.error != null && <p className="form-error" role="alert">{label("Chưa tải được tài liệu Cloud.", "Could not load Cloud documents.")}</p>}
        {includeLearning && (quizStore.error || flashcardStore.error || places.error) && <p className="form-error" role="alert">
          {quizStore.error || flashcardStore.error || label("Chưa tải được vị trí Quiz và Flashcard.", "Could not load Quiz and Flashcard locations.")}
        </p>}
        {(loading || catalog.loading || learningPending || working && !action) && <p role="status">{t("loading")}</p>}
        {!shownFiles.length && !children.length && filter !== "project" && filter !== "folder" && !loading && !catalog.loading && !learningPending &&
          <p className="files-empty">{normalizedQuery || filter !== "all" ? label("Không tìm thấy tệp phù hợp.", "No matching files.")
            : label("Chưa có tài liệu ở đây.", "No documents here yet.")}</p>}
        {!children.length && filter === "folder" && <p>{label("Không tìm thấy thư mục.", "No matching folders.")}</p>}
        {shownFiles.length > 0 && <ul className="workspace-file-list workspace-document-list document-library-list">{shownFiles.map(entry => {
          if (entry.source === "learning") {
            const { item } = entry;
            const Icon = item.kind === "quiz" ? ClipboardList : BookOpen;
            return <li key={`${item.kind}:${item.id}`}><Icon size={18} aria-hidden="true"/>
              <div className="files-row-body">
                <button type="button" className="workspace-file-open workspace-file-name"
                  data-workspace-study-id={item.id} data-workspace-study-kind={item.kind} onClick={() => openStudy(item)}>
                  <strong title={item.name}>{item.name}</strong>
                  <small>{new Date(item.date).toLocaleDateString(vn ? "vi-VN" : "en-US")}</small>
                </button>
                {location(item.folderId)}
              </div>
              <span className="document-browse-type">{item.kind === "quiz" ? "Quiz" : "Flashcard"}</span>
              <details className="folder-more-menu files-row-menu">
                <summary className="icon-button" aria-label={label("Thao tác", "Actions") + ": " + item.name}><MoreHorizontal size={18}/></summary>
                <div>
                  <button type="button" onClick={event => {
                    closeMenu(event.currentTarget);
                    setStudyError(""); setStudyDestination(item.folderId); setMovingStudy(item);
                  }}><Move size={17}/>{label("Chuyển vào thư mục", "Move to folder")}</button>
                  {editButtons(entry)}
                </div>
              </details>
            </li>;
          }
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
            {location(entry.file.folderId)}
            </div>
            <span className="document-browse-type">{entry.kind?.toUpperCase() ?? label("Tệp", "File")}</span>
            <details className="folder-more-menu files-row-menu">
              <summary className="icon-button" aria-label={label("Thao tác tệp", "File actions") + ": " + entry.file.name}><MoreHorizontal size={18}/></summary>
              <div>
                {workspaceFile && <>
                  {workspaceFile.ready && <WorkspaceShareButton item={{ kind: "file", id: workspaceFile.id, title: workspaceFile.name }} friends={{ plan: accountPlan }} available={!!owner}/>}
                  <button type="button" disabled={!enabled || !workspaceFile.ready}
                    onClick={event => { closeMenu(event.currentTarget); void download(workspaceFile); }}>
                    <Download size={17}/>{label("Tải xuống", "Download")}
                  </button>
                  <button type="button" disabled={!enabled || !workspaceFile.ready} onClick={event => {
                    closeMenu(event.currentTarget);
                    setError("");
                    setDestination(workspaceFile.folderId && folderPaths.has(workspaceFile.folderId) ? workspaceFile.folderId : "");
                    setAction({ target: { source: "workspace", file: workspaceFile }, kind: "move" });
                  }}><Move size={17}/>{t("move")}</button>
                </>}
                {editButtons(entry)}
              </div>
            </details>
          </li>;
        })}</ul>}
        {(view === "folder" || includeLearning) && (filter === "all" || filter === "project") && projectList(normalizedQuery, ordering, view)}
    </section>
    {creatingStudy === "quiz" && <QuizCreateDialog owner={owner} store={quizStore} accountPlan={accountPlan} onClose={() => setCreatingStudy(null)}
      onCreated={(id, source, title) => { if (alive.current) void placeNewStudy({
        id, source, kind: "quiz", name: title ?? "Quiz", date: new Date().toISOString(), folderId: null,
      }); }}/>}
    {creatingStudy === "flashcard" && <Dialog className="workspace-new-flashcard" title={label("Tạo bộ Flashcard", "Create flashcard deck")}
      dismissible={!studyBusy} onClose={() => setCreatingStudy(null)}>
      <form onSubmit={event => { event.preventDefault(); void createDeck(); }}>
        <label>{t("deckName")}<input value={deckName} onChange={event => setDeckName(event.target.value)}
          maxLength={120} required autoFocus disabled={studyBusy}/></label>
        {studyError && <p className="form-error" role="alert">{studyError}</p>}
        <footer className="actions"><button type="button" className="secondary-button" disabled={studyBusy} onClick={() => setCreatingStudy(null)}>{t("cancel")}</button>
          <button type="submit" className="primary-button" disabled={studyBusy || !deckName.trim()}>{studyBusy ? t("saving") : t("save")}</button></footer>
      </form>
    </Dialog>}
    {movingStudy && <Dialog className="workspace-move-study" title={label("Chuyển vào thư mục", "Move to folder")}
      dismissible={!studyBusy} onClose={() => setMovingStudy(null)}>
      <p className="workspace-file-status">{learningItems.find(item => item.id === movingStudy.id && item.kind === movingStudy.kind)?.name ?? movingStudy.name}</p>
      <FolderTreePicker folders={folders} selected={studyDestination} onSelect={setStudyDestination}
        label={label("Thư mục đích", "Destination folder")} disabled={studyBusy} rootLabel={label("Thư mục gốc", "Root folder")}/>
      {studyError && <p className="form-error" role="alert">{studyError}</p>}
      <footer className="actions"><button type="button" className="secondary-button" disabled={studyBusy} onClick={() => setMovingStudy(null)}>{t("cancel")}</button>
        <button type="button" className="primary-button" disabled={studyBusy || studyDestination === movingStudy.folderId ||
          (!!studyDestination && !folderPaths.has(studyDestination))} onClick={() => void moveStudy()}>{studyBusy ? t("saving") : t("move")}</button></footer>
    </Dialog>}
    {action && <Dialog title={action.kind === "move" ? label("Chuyển tài liệu", "Move file")
      : action.kind === "rename" ? label("Đổi tên tệp", "Rename file") : label("Xóa tệp?", "Delete file?")}
      dismissible={!working} followFocusedField onClose={() => setAction(null)}>
      <form onSubmit={event => { event.preventDefault(); void commit(); }}>
        {action.kind === "rename" ? <label>{t("name")}
          <span className="workspace-rename-field"><input required autoFocus value={name} maxLength={maxNameLength}
            disabled={working} onFocus={event => event.target.select()} onChange={event => setName(event.target.value)}/>
            {nameParts.suffix && <span>{nameParts.suffix}</span>}
          </span>
        </label> : <p className="workspace-file-status"><strong>{action.target.file.name}</strong></p>}
        {action.kind === "rename" && invalidName && <p className="form-error" role="alert">
          {label("Tên quá dài hoặc chứa ký tự không hợp lệ.", "The name is too long or contains invalid characters.")}</p>}
        {action.kind === "delete" && <p>{label("Tệp này sẽ bị xóa vĩnh viễn.", "This file will be permanently deleted.")}</p>}
        {action.kind === "move" && <FolderTreePicker folders={folders} selected={destination || null}
          onSelect={id => setDestination(id ?? "")} label={t("folders")} disabled={working}/>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="actions">
          <button type="button" className="secondary-button" disabled={working} onClick={() => setAction(null)}>{t("cancel")}</button>
          <button type="submit" className={action.kind === "delete" ? "danger-button" : "primary-button"}
            disabled={working || (action.kind === "move" && destination === originalFolder) || (action.kind === "rename" && !canRename)}>
            {working ? t("saving") : t(action.kind === "rename" ? "save" : action.kind)}
          </button>
        </footer>
      </form>
    </Dialog>}
  </section>;
}

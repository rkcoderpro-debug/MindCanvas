import { lazy, Suspense, useState } from "react";
import { FileText, Folder, Image as ImageIcon, Pencil, Search, X } from "lucide-react";
import { demoAssetKind, sampleFiles } from "../lib/landingDemoContent";
import { demoFile, readLandingDocument, type LandingFile, type LandingContent, type LandingAssetUrls } from "../lib/landingExperience";
import { textFromDataUrl, validateHtmlDocument } from "../lib/htmlDocument";
import { useLandingResource } from "../hooks/useLandingResource";
import Dialog from "./Dialog";

const DocumentViewer = lazy(() => import("./DocumentViewer"));
const LandingStudyDemo = lazy(() => import("./LandingStudyDemo"));
type FileRow = LandingFile & { kind: string; url: string };
const studyRows: FileRow[] = [
  { id:"demo-quiz",name:"Quiz · Tự kiểm tra",folders:["Phương pháp tự học","Ôn tập"],path:"",url:"",kind:"Quiz" },
  { id:"demo-cards",name:"Flashcard · Tự nhớ lại",folders:["Phương pháp tự học","Ôn tập"],path:"",url:"",kind:"Flashcard" },
];
const canRead = (file: FileRow) => /^(PDF|DOCX|PPTX|XLSX|HTML)$/.test(file.kind);

export default function LandingFiles({ content, urls }: { content: LandingContent; urls: LandingAssetUrls }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("Tất cả");
  const [folder, setFolder] = useState<string[]>([]);
  const [active, setActive] = useState<FileRow | null>(null);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  const rows: FileRow[] = [...(content.files.length ? content.files : sampleFiles).map(file => ({
    ...file, name:renamed[file.id] ?? file.name, kind:demoAssetKind(file.path), url:content.files.length ? urls[file.path] : demoFile(file.path),
  })), ...studyRows];
  const options = ["Tất cả", ...new Set(rows.map(file => file.kind))];
  const here = rows.filter(file => folder.every((part, index) => file.folders[index] === part));
  const filtered = (folder.length ? here : rows).filter(file => (kind === "Tất cả" || kind === file.kind)
    && file.name.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));
  const subfolders = [...new Set(here.flatMap(file => file.folders[folder.length] ? [file.folders[folder.length]] : []))];
  return <div className="intro-files">
    <div className="intro-files-toolbar">
      <div className="intro-files-path"><button type="button" onClick={() => setFolder([])}>Tệp của tôi</button>
        {folder.map((part, index) => <button type="button" key={index} onClick={() => setFolder(folder.slice(0,index + 1))}>› {part}</button>)}</div>
      <label className="intro-search"><Search size={17}/><input aria-label="Tìm tệp mẫu" placeholder="Tìm tệp theo tên…" value={query} onChange={event => setQuery(event.target.value)}/></label>
    </div>
    <div className="intro-file-filters" role="group" aria-label="Lọc tệp theo loại">
      {options.map(option => <button type="button" key={option} aria-pressed={kind === option} onClick={() => setKind(option)}>{option === "image" ? "Ảnh" : option === "audio" ? "Âm thanh" : option === "video" ? "Video" : option}</button>)}
    </div>
    <div className="intro-file-list">
      {kind === "Tất cả" && !query.trim() && subfolders.map(part => <button type="button" key={part} className="intro-file-row" onClick={() => setFolder([...folder, part])}><Folder size={21}/><strong>{part}</strong><span>Thư mục</span></button>)}
      {filtered.map(file => <button type="button" className="intro-file-row" key={file.id} onClick={() => setActive(file)}>
        {file.kind === "image" ? <ImageIcon size={20}/> : <FileText size={20}/>}
        <span><strong>{file.name}</strong>{file.folders.length > 0 && <small>{file.folders.join(" › ")}</small>}</span>
        <span className="intro-file-kind">{file.kind === "image" ? "Ảnh" : file.kind}</span>
      </button>)}
      {!filtered.length && <p className="intro-note">Chưa có tệp phù hợp.</p>}
    </div>
    {active && <Dialog workspace className="intro-document-dialog" title={renamed[active.id] ?? active.name} onClose={() => setActive(null)}>
      <OpenedFile file={active} content={content} urls={urls} edited={changes[active.id]}
        onSave={html => setChanges(old => ({...old, [active.id]:html}))}
        renamed={renamed[active.id]} onRename={name => setRenamed(old => ({...old, [active.id]:name}))}/>
    </Dialog>}
  </div>;
}

function OpenedFile({ file, content, urls, edited, onSave, renamed, onRename }: {
  file: FileRow; content: LandingContent; urls: LandingAssetUrls; edited?: string; onSave: (html: string) => void; renamed?: string; onRename: (name: string) => void;
}) {
  const result = useLandingResource(canRead(file) ? file.id : "", signal => readLandingDocument(file, file.url, file.id, signal));
  const [mode, setMode] = useState<"view" | "edit" | "rename">("view");
  const [markup, setMarkup] = useState("");
  const [name, setName] = useState(renamed ?? file.name);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(100);
  const original = result.value;
  const doc = original && { ...original, name:renamed ?? file.name, dataUrl:edited === undefined ? original.dataUrl : "data:text/html;charset=utf-8," + encodeURIComponent(edited) };
  return <>
    <div className="intro-file-commands">
      {mode !== "rename" && <button type="button" className="secondary-button" onClick={() => setMode("rename")}><Pencil size={15}/> Đổi tên bản thử</button>}
      {mode !== "edit" && doc?.kind === "html" && <button type="button" className="secondary-button" onClick={() => { setMarkup(edited ?? textFromDataUrl(original!.dataUrl)); setMode("edit"); }}><Pencil size={15}/> Chỉnh sửa HTML</button>}
      {file.kind === "image" && <label>Thu phóng <input type="range" value={zoom} min={50} max={200} onChange={event => setZoom(Number(event.target.value))}/> {zoom}%</label>}
    </div>
    {mode === "rename" ? <form className="intro-file-edit" onSubmit={event => { event.preventDefault(); if (name.trim()) { onRename(name.trim()); setMode("view"); } }}>
      <label className="intro-field">Tên tệp<input value={name} onChange={event => setName(event.target.value)} maxLength={180} required/></label>
      <button className="primary-button" type="submit">Lưu tên</button><button className="secondary-button" type="button" onClick={() => setMode("view")}><X size={16}/> Hủy</button>
    </form> : mode === "edit" ? <form className="intro-file-edit" onSubmit={event => {
      event.preventDefault();
      try { onSave(validateHtmlDocument(markup)); setMode("view"); setError(""); }
      catch (cause) { setError((cause as Error).message); }
    }}>
      <label className="intro-field">Mã HTML của bản thử<textarea value={markup} onChange={event => setMarkup(event.target.value)} rows={12}/></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary-button" type="submit">Lưu bản thử</button><button className="secondary-button" type="button" onClick={() => setMode("view")}>Hủy</button>
    </form> : result.error ? <p role="alert">{result.error} <button type="button" onClick={result.retry}>Thử lại</button></p>
      : canRead(file) ? doc && <Suspense fallback={<p role="status">Đang mở tệp…</p>}><DocumentViewer source={doc} owner="landing-file" dedicated enableGuide={false}/></Suspense>
      : /^(Quiz|Flashcard)$/.test(file.kind) ? <Suspense fallback={<p role="status">Đang mở tệp…</p>}><LandingStudyDemo content={content} urls={urls} mode={file.kind === "Quiz" ? "quiz" : "cards"}/></Suspense>
      : file.kind === "image" && file.url ? <div className="intro-file-image"><img src={file.url} alt={file.name} style={{width:zoom + "%"}}/></div>
      : file.kind === "video" && file.url ? <video className="intro-file-media" src={file.url} controls playsInline/>
      : file.kind === "audio" && file.url ? <audio className="intro-file-media" src={file.url} controls/>
      : <p>Không thể xem tệp này.</p>}
    {canRead(file) && !doc && !result.error && <p role="status">Đang mở tệp…</p>}
  </>;
}

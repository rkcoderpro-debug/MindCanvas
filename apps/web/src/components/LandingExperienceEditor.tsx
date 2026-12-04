import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ExternalLink, FileUp, Monitor, Smartphone, Tablet } from "lucide-react";
import { loadLandingEditor, previewLandingEditor, saveLandingEditor, uploadLandingAsset } from "../lib/api";
import { defaultExamPrompt, defaultLandingPlaylist, defaultTakenotePrompt, emptyLandingContent, landingAssetPaths, landingCopy, landingSections, fetchLandingAsset, type LandingAdminState, type LandingAsset, type LandingAssetUrls, type LandingContent, type LandingSection } from "../lib/landingExperience";
import { importBoard } from "../lib/board";
import { parseQuizImport } from "../lib/quiz";
import { validateHtmlDocument } from "../lib/htmlDocument";
import { validateLabHtml } from "../lib/lab";
import { parseLandingCards, parseLandingExam } from "../lib/landingDemoContent";
import { parseMusicLink } from "../lib/musicStorage";
import { THEME_OPTIONS, isNeutralTheme } from "../lib/theme";
import { LANDING_PAGE_HREF } from "../lib/landingRoute";
import { useLanguage } from "../lib/i18n";
import Dialog from "./Dialog";

const LandingPage = lazy(() => import("./LandingPage"));
type Slot = keyof LandingContent["assets"];
const images = ".png,.jpg,.jpeg,.webp";
const documents = ".html,.pdf,.docx,.pptx,.xlsx";
const files = documents + "," + images + ",.mp3,.wav,.m4a,.mp4,.webm";
const uploadSlots: Partial<Record<LandingSection, { slot: Slot; label: string; accept: string }[]>> = {
  hero:[{slot:"logo", label:"Logo MindCanvas", accept:images}],
  canvas:[{slot:"board",label:"Project Canvas (.mindcanvas.json)",accept:".json"}],
  quiz:[{slot:"cards",label:"Bộ Flashcard JSON",accept:".json"},{slot:"quiz",label:"Bộ Quiz JSON",accept:".json"}],
  lab:[{slot:"lab",label:"HTML Lab",accept:".html"},{slot:"labCover",label:"Ảnh bìa Lab",accept:images}],
  takenote:[{slot:"takenote",label:"Tài liệu kết quả Takenote",accept:".html,.pdf,.docx"}],
  exam:[{slot:"exam",label:"JSON đề thi tương tác",accept:".json"}],
  music:[{slot:"musicCover",label:"Ảnh đại diện playlist",accept:images}],
  creator:[{slot:"portrait",label:"Ảnh chân dung",accept:images}],
};

async function boardReferences(file: File) {
  const board = await importBoard(file);
  if (board.a4) throw new Error("Hãy xuất project Canvas vô hạn.");
  return Object.entries(Object.fromEntries(board.embeds.flatMap(embed =>
    embed.kind === "document" && embed.documentId && !embed.url?.startsWith("data:")
      ? [[embed.documentId, embed.fileName ?? embed.title ?? embed.documentId]] : []
  )));
}
async function validateSlot(slot: Slot, file: File) {
  if (slot === "board") return boardReferences(file);
  if (slot === "cards") parseLandingCards(await file.text());
  if (slot === "quiz") parseQuizImport(await file.text());
  if (slot === "exam") parseLandingExam(await file.text(), "preview");
  if (slot === "lab") {
    const lab = validateLabHtml(await file.text());
    if (!lab.ok) throw new Error(lab.warnings.join(" · "));
  }
  if (slot === "takenote" && /\.html$/i.test(file.name)) validateHtmlDocument(await file.text());
  return undefined;
}

export default function LandingExperienceEditor({ legacy }: { legacy: ReactNode }) {
  const { t } = useLanguage();
  const [data, setData] = useState<LandingAdminState>();
  const [content, setContent] = useState(emptyLandingContent);
  const [section, setSection] = useState<LandingSection>("hero");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [references, setReferences] = useState<Array<[string,string]>>([]);
  const [preview, setPreview] = useState<{ content: LandingContent; urls: LandingAssetUrls } | null>(null);
  const [device, setDevice] = useState("desktop");
  const lock = useRef(false);

  async function run(job: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setNotice(""); setFailed(false);
    try { await job(); }
    catch (error) { setFailed(true); setNotice(error instanceof Error ? error.message : "Không hoàn tất được thao tác."); }
    finally { lock.current = false; setBusy(false); }
  }
  const refresh = () => run(async () => {
    const state = await loadLandingEditor();
    setData(state); setContent(state.draft ?? state.published ?? emptyLandingContent()); setDirty(false);
  });
  useEffect(() => { void refresh(); }, []);

  useEffect(() => {
    const board = content.assets.board;
    if (!board) { setReferences([]); return; }
    let active = true;
    const controller = new AbortController();
    setReferences(Object.keys(content.boardFiles).map(id => [id,id]));
    void previewLandingEditor([board.path]).then(({ urls }) => fetchLandingAsset(urls[board.path], controller.signal))
      .then(response => response.blob()).then(blob => boardReferences(new File([blob], board.name)))
      .then(items => { if (active) setReferences(items); }).catch(() => {});
    return () => { active = false; controller.abort(); };
  }, [content.assets.board?.path]);

  const change = (update: (value: LandingContent) => LandingContent) => {
    setContent(update); setDirty(true);
  };
  const setAsset = (slot: Slot, asset?: LandingAsset) => change(value => ({ ...value, assets:{...value.assets,[slot]:asset} }));
  const upload = (event: ChangeEvent<HTMLInputElement>, accept: string, apply: (asset: LandingAsset) => void, slot?: Slot) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void run(async () => {
      if (file.size > 40 * 1024 * 1024 || !accept.split(",").some(ext => file.name.toLowerCase().endsWith(ext))) {
        throw new Error("Chọn tệp đúng định dạng và tối đa 40 MB.");
      }
      if (slot) await validateSlot(slot, file);
      const asset = await uploadLandingAsset(file);
      apply(asset);
      setNotice("Đã thêm tệp vào nội dung đang biên tập.");
    });
  };
  async function save(action: "draft" | "publish" | "restore") {
    if (!data) return;
    await run(async () => {
      if (action !== "restore" && content.playlist.trim() && !parseMusicLink(content.playlist)) {
        throw new Error("Kiểm tra lại liên kết playlist trong mục Nhạc tự học.");
      }
      if (action === "publish" && content.assets.board) {
        const { urls } = await previewLandingEditor([content.assets.board.path]);
        const board = content.assets.board;
        const blob = await (await fetchLandingAsset(urls[board.path])).blob();
        const required = await boardReferences(new File([blob], board.name));
        const missing = required.filter(([id]) => !content.boardFiles[id]);
        if (missing.length) throw new Error("Canvas còn thiếu tệp: " + missing.map(([,name]) => name).join(", "));
      }
      const next = await saveLandingEditor(data.revision, action, action === "restore" ? null : content);
      setData(next);
      setContent(next.draft ?? next.published ?? emptyLandingContent());
      setDirty(false);
      setNotice(action === "publish" ? "Đã xuất bản trang giới thiệu." : action === "restore" ? "Đã khôi phục phiên bản công khai liền trước." : "Đã lưu bản nháp.");
    });
  }
  const renderInput = (label: string, accept: string, asset: LandingAsset | undefined, apply: (file?: LandingAsset) => void, slot?: Slot) =>
    <div className="intro-admin-upload">
      <label><FileUp size={16}/> {label}<input type="file" accept={accept} onChange={event => upload(event, accept, apply, slot)}/></label>
      {asset && <div><span>{asset.name}</span><button type="button" className="secondary-button" onClick={() => apply(undefined)}>Bỏ khỏi bản nháp</button></div>}
    </div>;
  const copy = content.copy[section] ?? landingCopy[section];
  const updateCopy = (field: "title" | "description", text: string) => change(value => ({
    ...value, copy:{...value.copy,[section]:{ title:copy.title, description:copy.description, [field]:text }},
  }));
  const field = (key: "playlist" | "facebook" | "zalo" | "takenotePrompt" | "examPrompt", label: string, sample?: string) =>
    <label>{label}<input type={key.endsWith("Prompt") ? "text" : "url"} value={content[key]} placeholder={sample} maxLength={key.endsWith("Prompt") ? 1600 : 1800}
      onChange={event => change(value => ({ ...value,[key]:event.target.value }))}/></label>;

  return <div className="intro-admin-editor">
    <header><div><h2>Trang giới thiệu</h2><p>Chỉnh nội dung và tài liệu mẫu dùng trên trang công khai.</p></div>
      <a href={LANDING_PAGE_HREF} target="_blank" rel="noreferrer">Xem trang công khai <ExternalLink size={15}/></a></header>
    {notice && <p role={failed ? "alert" : "status"}>{notice}</p>}
    {!data ? <div><button type="button" className="secondary-button" disabled={busy} onClick={() => void refresh()}>{busy ? "Đang tải…" : "Tải trình biên tập"}</button></div> :
      <div className="intro-admin-layout">
        <nav aria-label="Các phần của landing page">{landingSections.map(key => <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>{landingCopy[key].label}</button>)}</nav>
        <fieldset disabled={busy} className="intro-admin-fields">
          <legend>{landingCopy[section].label}</legend>
          <label>Tiêu đề<textarea rows={section === "hero" ? 2 : 1} maxLength={140} value={copy.title} onChange={event => updateCopy("title",event.target.value)}/></label>
          <label>Mô tả<textarea rows={2} maxLength={700} value={copy.description} onChange={event => updateCopy("description",event.target.value)}/></label>
          {content.copy[section] && <button type="button" className="text-button" onClick={() => change(value => {
            const next = {...value.copy}; delete next[section]; return {...value,copy:next};
          })}>Dùng nội dung mặc định</button>}
          {uploadSlots[section]?.map(({slot,label,accept}) =>
            <div key={slot}>{renderInput(label,accept,content.assets[slot],asset => {
              setAsset(slot,asset);
              if (slot === "board") change(value => ({...value,boardFiles:{},boardViews:{}}));
            },slot)}</div>)}
          {section === "hero" && <details><summary>Theme từ Workspace</summary>
            <p>Trắng tinh và Đen thuần luôn được ghim đầu bảng. Chọn thứ tự các màu trong mục Thêm màu. Nếu bỏ chọn hết, mục này hiển thị tất cả theme Workspace.</p>
            <div className="intro-admin-themes">{THEME_OPTIONS.filter(option => !isNeutralTheme(option.id)).map(option => <label key={option.id}>
              <input type="checkbox" checked={content.themes.includes(option.id)} onChange={event => change(value => ({
                ...value, themes:event.target.checked ? [...value.themes,option.id] : value.themes.filter(id => id !== option.id),
              }))}/>{t(option.labelKey)}
            </label>)}</div>
          </details>}
          {section === "canvas" && content.assets.board && <>
            {references.map(([id,name]) => <div key={id}>{renderInput("Tài liệu đi kèm · " + name, documents,content.boardFiles[id], asset => change(value => {
              const next = {...value.boardFiles}; if (asset) next[id] = asset; else delete next[id]; return {...value,boardFiles:next};
            }))}</div>)}
            <details><summary>Đặt góc nhìn cho từng vùng trên canvas</summary>
              {(["sources","capture","mindmap"] as const).map((region,index) => <fieldset key={region} className="intro-admin-coordinates">
                <legend>{["Tài liệu","Vẽ và ghi âm","Mind map"][index]}</legend>
                {(["x","y","width","height"] as const).map(key => <label key={key}>{({x:"X", y:"Y", width:"Rộng", height:"Cao"})[key]}<input type="number" min={key === "width" || key === "height" ? 1 : -1000000} max={1000000} value={content.boardViews[region]?.[key] ?? ""} onChange={event => {
                  const number = event.target.valueAsNumber;
                  if (!Number.isFinite(number)) return;
                  change(value => ({...value,boardViews:{...value.boardViews,[region]:{x:0,y:0,width:400,height:300,...value.boardViews[region],[key]:number}}}));
                }}/></label>)}
                <button type="button" className="text-button" onClick={() => change(value => { const next = {...value.boardViews}; delete next[region]; return {...value,boardViews:next}; })}>Dùng toàn cảnh</button>
              </fieldset>)}
            </details>
          </>}
          {section === "takenote" && field("takenotePrompt","Prompt gõ mẫu",defaultTakenotePrompt)}
          {section === "exam" && <>{field("examPrompt","Prompt gõ mẫu",defaultExamPrompt)}<p>Đề thi trực tuyến, 5 phút, thang điểm 10, có lời giải và đáp án tự chấm.</p></>}
          {section === "music" && field("playlist","Playlist gõ mẫu",defaultLandingPlaylist)}
          {section === "creator" && <>{field("facebook","Liên kết Facebook")}{field("zalo","Liên kết Zalo")}</>}
          {section === "files" && <>
            {content.files.map(file => <fieldset key={file.id} className="intro-admin-record"><legend>{file.name}</legend>
              <label>Tên hiển thị<input value={file.name} maxLength={180} onChange={event => change(value => ({...value,files:value.files.map(row => row.id === file.id ? {...row,name:event.target.value} : row)}))}/></label>
              <label>Đường dẫn thư mục, ví dụ Tự học › Ôn tập<textarea key={file.id} defaultValue={file.folders.join(" › ")} rows={1} onChange={event => change(value => ({
                ...value,files:value.files.map(row => row.id === file.id ? {...row,folders:event.target.value.split(/[>›]/).map(part => part.trim()).filter(Boolean).slice(0,8)} : row),
              }))}/></label>
              {renderInput("Thay tệp",files,undefined,asset => { if (asset) change(value => ({...value,files:value.files.map(row => row.id === file.id ? {...row,...asset} : row)})); })}
              <button className="secondary-button" type="button" onClick={() => change(value => ({...value,files:value.files.filter(row => row.id !== file.id)}))}>Bỏ tệp</button>
            </fieldset>)}
            {content.files.length < 30 && renderInput("Thêm tệp mẫu",files,undefined,asset => { if (asset) change(value => ({...value,files:[...value.files,{...asset,id:crypto.randomUUID(),folders:[]}]})); })}
          </>}
          {section === "features" && <>
            {content.features.map((item,index) => {
              const patch = (values: Partial<typeof item>) => change(value => ({...value,features:value.features.map(row => row.id === item.id ? {...row,...values} : row)}));
              const move = (direction: number) => change(value => {
                const next = [...value.features]; const target = index + direction;
                if (target < 0 || target >= next.length) return value;
                [next[index],next[target]] = [next[target],next[index]];
                return {...value,features:next};
              });
              return <fieldset key={item.id} className="intro-admin-record"><legend>Thẻ {index + 1}</legend>
                <label>Tên tính năng<input value={item.title} maxLength={140} onChange={event => patch({title:event.target.value})}/></label>
                <label>Mô tả<textarea value={item.description} rows={2} maxLength={350} onChange={event => patch({description:event.target.value})}/></label>
                <label>Liên kết<input type="url" value={item.href ?? ""} onChange={event => patch({href:event.target.value})}/></label>
                {renderInput("Ảnh hoặc video",images + ",.mp4,.webm",item.asset,asset => patch({asset}))}
                <div className="intro-admin-actions"><button type="button" className="secondary-button" disabled={!index} onClick={() => move(-1)} aria-label="Đưa thẻ lên"><ArrowUp size={15}/></button>
                  <button type="button" className="secondary-button" disabled={index + 1 === content.features.length} onClick={() => move(1)} aria-label="Đưa thẻ xuống"><ArrowDown size={15}/></button>
                  <button type="button" className="secondary-button" onClick={() => change(value => ({...value,features:value.features.filter(row => row.id !== item.id)}))}>Bỏ thẻ</button></div>
              </fieldset>;
            })}
            {content.features.length < 24 && <button type="button" className="secondary-button" onClick={() => change(value => ({
              ...value,features:[...value.features,{id:crypto.randomUUID(),title:"Tính năng mới",description:""}],
            }))}>Thêm thẻ tính năng</button>}
          </>}
          <div className="intro-admin-actions">
            <button type="button" className="secondary-button" onClick={() => void run(async () => {
              const { urls } = await previewLandingEditor(landingAssetPaths(content));
              setPreview({content,urls});
            })}>Xem trước bản nháp</button>
            <button type="button" className="secondary-button" disabled={!dirty} onClick={() => void save("draft")}>Lưu nháp</button>
            <button type="button" className="primary-button" onClick={() => void save("publish")}>Xuất bản</button>
            {data.hasPrevious && <button type="button" className="secondary-button" disabled={dirty} onClick={() => void save("restore")}>Khôi phục bản đã đăng trước</button>}
          </div>
        </fieldset>
      </div>}
    <details className="intro-admin-legacy"><summary>Video showcase và Lab đã đăng</summary>{legacy}</details>
    {preview && <Dialog workspace className="intro-admin-preview" title="Xem trước trang giới thiệu" onClose={() => setPreview(null)}>
      <div className="intro-admin-actions" role="group" aria-label="Kích thước xem trước">
        {[{id:"desktop",label:"Máy tính", Icon:Monitor},{id:"tablet",label:"Tablet", Icon:Tablet},{id:"phone",label:"Điện thoại", Icon:Smartphone}].map(({id,label,Icon}) =>
          <button key={id} type="button" className="secondary-button" aria-pressed={device === id} onClick={() => setDevice(id)}><Icon size={16}/>{label}</button>)}
      </div>
      <div className="intro-admin-preview-page" data-device={device}>
        <Suspense fallback={<p role="status">Đang mở bản xem trước…</p>}><LandingPage draft={preview}/></Suspense>
      </div>
    </Dialog>}
  </div>;
}

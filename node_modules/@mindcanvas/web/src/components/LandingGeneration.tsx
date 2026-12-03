import { lazy, Suspense, useState, type CSSProperties } from "react";
import { BookOpen, ClipboardList, Sparkles } from "lucide-react";
import Dialog from "./Dialog";
import { demoFile, fetchLandingAsset, landingExtension, readLandingDocument, type LandingAsset } from "../lib/landingExperience";
import { parseLandingExam, sampleFiles, selfStudyExam } from "../lib/landingDemoContent";
import { useLandingTyping } from "../hooks/useLandingTyping";
import { useLandingResource } from "../hooks/useLandingResource";
import type { LandingCreation } from "../lib/landingHandoff";

const ExamOnlineRunner = lazy(() => import("./ExamOnlineRunner"));
const DocumentViewer = lazy(() => import("./DocumentViewer"));

type GenerationProps = { kind: "takenote" | "exam"; prompt: string; visible?: boolean; asset?: LandingAsset; url?: string; navigate?: (path: string, state?: Record<string, unknown>) => void };
export default function LandingGeneration(props: GenerationProps) {
  return <GenerationForm key={props.prompt} {...props}/>;
}
function GenerationForm({ kind, prompt, asset, url, navigate, visible }: GenerationProps) {
  const note = kind === "takenote";
  const label = note ? "Tạo Takenote" : "Tạo đề thi";
  const [open, setOpen] = useState(false);
  const typing = useLandingTyping(prompt, 18, visible);
  const [origin, setOrigin] = useState("50% 85%");
  const custom = typing.complete && typing.value.trim() !== prompt.trim();
  const actual = note ? asset ?? sampleFiles[0] : asset;
  const path = asset ? url ?? "" : note && actual ? demoFile(actual.path) : "";
  const key = open ? actual?.path ?? "exam-local" : "";
  const resource = useLandingResource(key, async signal => {
    if (note && actual) return { doc: await readLandingDocument(actual, path, "landing-takenote", signal) };
    if (!asset) return { exam: selfStudyExam };
    const raw = await (await fetchLandingAsset(path, signal)).text();
    return { exam:parseLandingExam(raw, asset.path) };
  });
  const handoff = () => {
    if (!navigate) return;
    const state: LandingCreation = { kind:note ? "note" : "exam", prompt:typing.value.trim() };
    navigate("/?workspace=1&learn=exams", { mindcanvasLandingCreation:state });
  };

  return <div className={"intro-studio intro-studio-" + kind}>
    <div className="intro-panel-top"><span>{note ? <BookOpen size={21}/> : <ClipboardList size={21}/>}</span><strong>{label}</strong><small>AI Auto</small></div>
    <div className="intro-form-meta" aria-label="Cấu hình mẫu">
      {note ? <><span>Tiếng Việt</span><span>{asset && landingExtension(asset) !== "html" ? landingExtension(asset).toUpperCase() : "HTML tương tác"}</span><span>Theo từng bước</span></> : <><span>5 phút</span><span>Tự chấm</span><span>Thang điểm 10</span></>}
    </div>
    <label className="intro-field"><span>Yêu cầu mẫu {typing.typing && <i className="intro-caret" aria-hidden="true"/>}</span><textarea {...typing.input} rows={4} maxLength={1600} placeholder={note ? "Nhập yêu cầu cho Takenote…" : "Nhập yêu cầu tạo đề…"}/></label>
    <div className="intro-studio-actions">
      <button type="button" className="intro-text-button" onClick={typing.fill}>{custom ? "Dùng lại prompt mẫu" : "Hiện toàn bộ prompt"}</button>
      <button type="button" className="landing-cta" disabled={!typing.value.trim() || custom && !navigate}
        onClick={event => {
          if (custom) { handoff(); return; }
          const rect = event.currentTarget.getBoundingClientRect();
          const x = Math.max(8, Math.min(92, (rect.left + rect.width / 2) / window.innerWidth * 100));
          const y = Math.max(8, Math.min(92, (rect.top + rect.height / 2) / window.innerHeight * 100));
          setOrigin(x + "% " + y + "%");
          typing.fill();
          setOpen(true);
        }}>
        <Sparkles size={17}/>{custom ? "Tạo trong Workspace" : label}
      </button>
    </div>
    <p className="intro-note">Bản dùng thử mở kết quả mẫu đã chuẩn bị sẵn.</p>
    {open && <Dialog workspace className={"intro-document-dialog intro-result-" + kind} style={{ "--intro-result-origin":origin } as CSSProperties} title={note ? "Takenote mẫu" : "Đề thi dùng thử"} onClose={() => setOpen(false)}>
      {resource.error ? <div role="alert"><p>{resource.error}</p><button className="secondary-button" type="button" onClick={resource.retry}>Thử mở lại</button></div>
        : <Suspense fallback={<p role="status">Đang mở kết quả…</p>}>
          {resource.value?.doc ? <DocumentViewer source={resource.value.doc} owner="landing-note" enableGuide={false} readOnly/>
            : resource.value?.exam ? <ExamOnlineRunner exam={resource.value.exam} owner="landing-demo" onBack={() => setOpen(false)} backLabel="Về trang giới thiệu"/>
            : <p role="status">Đang mở kết quả…</p>}
        </Suspense>}
    </Dialog>}
  </div>;
}

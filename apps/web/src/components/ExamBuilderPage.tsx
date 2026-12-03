import FilePicker from "./FilePicker";
import { StudioHeader, StudioLegend } from "./StudioHeader";
import { PageBack } from "./PageNavigation";
import ContentLanguageField from "./ContentLanguageField";
import { readContentLanguage, rememberContentLanguage } from "../lib/contentLanguage";
import { useLanguage } from "../lib/i18n";
import { useLearningTool } from "../lib/learningNavigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { examQuestionCount, validateExamSettings, validateExamSources, validateExamBlueprint, validateExamDraft, type ExamBlueprint, type ExamQuestion, type ExamSettings, type ExamSource, type SavedExam } from "@mindcanvas/shared";
import type { AccountPlan } from "../lib/account";
import type { UploadedDocument } from "../lib/documentStore";
import type { QuizStore } from "../hooks/useQuizzes";
import { analyzeExamSources, generateExamDraft, readExamFile } from "../lib/api";
import { emptyManualExam } from "../lib/examManual";
import ExamManualStudio from "./ExamManualStudio";
import { ExamShareButton } from "./ExamShareButton";
import { savedExamAsOnline } from "../lib/savedExamAsOnline";
import { revokeExamShare, shareErrorText } from "../lib/workspaceSharing";
import ExamModeSwitch from "./ExamModeSwitch";
import { emptyExamWorkspace, examAsQuiz, loadExamWorkspace, persistExamWorkspace } from "../lib/examWorkspace";
import { deleteExam, listSavedExams, saveExam } from "../lib/examStore";
import { createQuizTest } from "../lib/quiz";
import { exportExamPdf } from "../lib/examPdf";
import ExamPaper from "./ExamPaper";
import ExamDraftEditor from "./ExamDraftEditor";
import ExamPlanEditor from "./ExamPlanEditor";

export const EXAM_FILE_ACCEPT = ".pdf,.docx,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp";
const MAX_FILE = 10 * 1024 * 1024;
export default function ExamBuilderPage({ owner, documents = [], quizzes, accountPlan, onOpenQuiz, landingPrompt }: { owner: string | null; documents?: UploadedDocument[]; quizzes: QuizStore; accountPlan?: AccountPlan; onOpenQuiz: () => void; landingPrompt?: string }) {
  const { language: interfaceLanguage } = useLanguage();
  const initialLanguage = readContentLanguage("exam-auto", interfaceLanguage, true);
  const initial = useMemo(() => { try { return { work: loadExamWorkspace(owner, initialLanguage), error: "" }; } catch { return { work: emptyExamWorkspace(initialLanguage), error: "Không thể khôi phục bản nháp trên thiết bị. Hãy kiểm tra quyền lưu trữ của trình duyệt." }; } }, [owner]);
  const [work, setWork] = useState(() => landingPrompt ? { ...initial.work, aiMode:"auto" as const } : initial.work);
  const [error, setError] = useState(initial.error), [notice, setNotice] = useState("");
  const [persistError, setPersistError] = useState("");
  const [busy, setBusy] = useState("");
  const [library, setLibrary] = useState<SavedExam[]>([]);
  const [showResult, setShowResult] = useState(!landingPrompt && !!initial.work.result);
  const navigation = useLearningTool();
  const showExam = () => { if (navigation) navigation.open("auto-result", () => setShowResult(true), () => setShowResult(false)); else setShowResult(true); };
  const backToSetup = () => { setShowResult(false); navigation?.back(); };
  const [answers, setAnswers] = useState(false), [editing, setEditing] = useState(false);
  const [sourceRole, setSourceRole] = useState<ExamSource["role"]>("material");
  const [documentId, setDocumentId] = useState("");
  const [paste, setPaste] = useState(landingPrompt ?? ""), [pasteName, setPasteName] = useState("Văn bản");
  const [reference, setReference] = useState<{ sourceId: string; page: number | null } | null>(null);
  const locked = useRef(false), alive = useRef(true), controller = useRef<AbortController | null>(null);
  const maxQuestions = Math.min(100, accountPlan?.maxCards ?? 50);
  const result = work.result;
  const isManual = work.aiMode === "manual";
  useEffect(() => {
    alive.current = true;
    void listSavedExams(owner).then(items => { if (alive.current) setLibrary(items); }).catch(() => { if (alive.current) setPersistError("Chưa đọc được thư viện đề trên thiết bị. Bản nháp hiện tại vẫn dùng được."); });
    return () => { alive.current = false; controller.current?.abort(); };
  }, [owner]);
  useEffect(() => {
    if (work === initial.work) return;
    try { persistExamWorkspace(owner, work); setPersistError(""); }
    catch { setPersistError("Không thể tự lưu bản nháp trên thiết bị. Giữ tab này mở và thử nút Lưu đề."); }
  }, [initial.work, owner, work]);
  async function run(label: string, job: (signal: AbortSignal) => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(label); setError(""); setNotice("");
    const request = new AbortController(); controller.current = request;
    try { await job(request.signal); }
    catch (cause) { if (alive.current && !request.signal.aborted) setError(cause instanceof Error ? cause.message : "Không thể hoàn tất thao tác. Hãy thử lại."); }
    finally { locked.current = false; if (alive.current && !request.signal.aborted) setBusy(""); }
  }
  const setting = (change: Partial<ExamSettings>) => {
    if (change.mode === "materials") setSourceRole("material");
    setWork(current => ({ ...current, settings: { ...current.settings, ...change }, blueprint: null, sourceConfirmed: false, planConfirmed: false, ...(change.mode ? { manual: { ...(current.manual ?? emptyManualExam()), attributes: change.mode === "template" ? { questionCount: null, durationMinutes: null, pointsPerQuestion: null, instructions: (current.manual ?? emptyManualExam()).attributes.instructions } : emptyManualExam().attributes } } : {}) }));
  };
  const addSource = (source: ExamSource) => setWork(current => ({ ...current, sources: source.role === "template" ? [...current.sources.filter(item => item.role !== "template"), source] : [...current.sources, source], blueprint: null, sourceConfirmed: false, planConfirmed: false }));
  async function read(files: File[], role: ExamSource["role"]) {
    await run("Đang đọc tài liệu…", async signal => {
      if (!owner) throw new Error("Đăng nhập để đọc file và tạo đề bằng AI.");
      if (role === "template" && files.length !== 1) throw new Error("Chọn một đề mẫu mỗi lần.");
      if (work.sources.filter(source => source.role !== "template" || role !== "template").length + files.length > 6) throw new Error("Mỗi đề dùng tối đa 6 nguồn.");
      for (const file of files) {
        if (file.size > MAX_FILE) throw new Error(`${file.name}: tối đa 10 MB mỗi file.`);
        const source = await readExamFile(file, signal);
        if (!alive.current || signal.aborted) return;
        addSource({ ...source, role, warnings: source.warnings ?? [] });
      }
    });
  }
  const verified = () => {
    if (!owner) throw new Error("Đăng nhập để tạo đề bằng AI.");
    if (!work.sourceConfirmed) throw new Error("Hãy kiểm tra và xác nhận nội dung nguồn trước.");
    const settings = validateExamSettings(work.settings), sources = validateExamSources(work.sources, settings.mode);
    if (sources.some(source => source.text.includes("[UNREADABLE]"))) throw new Error("Hãy bổ sung phần [UNREADABLE] trong nguồn trước khi tạo đề.");
    return { settings, sources };
  };
  const analyze = () => run("Đang phân tích cấu trúc…", async signal => {
    const input = verified(), response = await analyzeExamSources(input.settings, input.sources, signal);
    const blueprint = validateExamBlueprint(response.blueprint, input.settings.format);
    if (alive.current && !signal.aborted) setWork(current => ({ ...current, blueprint, planConfirmed: false }));
  });
  const generate = () => run("Đang tạo đề và kiểm tra lời giải…", async signal => {
    const input = verified();
    if (!work.planConfirmed) throw new Error("Hãy xác nhận cấu trúc đề trước khi tạo.");
    const blueprint = validateExamBlueprint(work.blueprint, input.settings.format);
    if (examQuestionCount(blueprint) > maxQuestions) throw new Error(`Gói hiện tại cho phép tối đa ${maxQuestions} câu mỗi lần tạo.`);
    const response = await generateExamDraft(input.settings, input.sources, blueprint, [], signal);
    const draft = validateExamDraft(response.draft, blueprint, input.sources, input.settings.format);
    if (!alive.current || signal.aborted) return;
    const exam: SavedExam = { id: crypto.randomUUID(), owner: owner ?? "guest", updatedAt: new Date().toISOString(), ...structuredClone(input), blueprint, draft, generationMode: "auto" };
    setWork(current => ({ ...current, result: exam })); showExam(); setAnswers(false); setEditing(false); setReference(null);
    setNotice("Đã tạo bản nháp. Hãy xem lại đề, đáp án và lời giải trước khi sử dụng.");
  });
  const createAuto = () => run("Đang tạo đề bằng AI…", async signal => {
    if (!owner) throw new Error("Đăng nhập để tạo đề bằng AI.");
    const settings = validateExamSettings(work.settings);
    const pending: ExamSource | null = paste.trim() ? { id: crypto.randomUUID(), name: pasteName || "Nội dung tạo đề", role: settings.mode === "template" && !work.sources.some(source => source.role === "template") ? "template" : "material", text: paste, warnings: [] } : null;
    const sources = validateExamSources(pending ? [...work.sources, pending] : work.sources, settings.mode);
    if (sources.some(source => source.text.includes("[UNREADABLE]"))) throw new Error("Hãy bổ sung phần [UNREADABLE] trong nguồn trước khi tạo đề.");
    if (pending) { setWork(current => ({ ...current, sources, sourceConfirmed: true, blueprint: null, planConfirmed: false })); setPaste(""); }
    const blueprint = validateExamBlueprint(!pending && work.sourceConfirmed && work.blueprint ? work.blueprint : (await analyzeExamSources(settings, sources, signal)).blueprint, settings.format);
    if (examQuestionCount(blueprint) > maxQuestions) throw new Error(`Gói hiện tại cho phép tối đa ${maxQuestions} câu mỗi lần tạo.`);
    if (!alive.current || signal.aborted) return;
    setWork(current => ({ ...current, blueprint, sourceConfirmed: true, planConfirmed: true }));
    const response = await generateExamDraft(settings, sources, blueprint, [], signal);
    const draft = validateExamDraft(response.draft, blueprint, sources, settings.format);
    if (!alive.current || signal.aborted) return;
    const exam: SavedExam = { id: crypto.randomUUID(), owner, updatedAt: new Date().toISOString(), settings, sources, blueprint, draft, generationMode: "auto" };
    setWork(current => ({ ...current, result: exam })); showExam(); setAnswers(false); setEditing(false); setReference(null);
    setNotice("Đã tạo bản nháp. Hãy kiểm tra đề và lời giải trước khi sử dụng.");
  });
  const updatePlan = (change: Partial<ExamBlueprint>) => setWork(current => ({ ...current, blueprint: current.blueprint ? { ...current.blueprint, ...change } : null, planConfirmed: false }));
  const manualPlan = () => setWork(current => ({ ...current, blueprint: { title: "Đề thi mới", durationMinutes: 45, warnings: [], sections: [{ id: crypto.randomUUID(), title: "Phần I", instructions: "", type: "mcq", count: 10, points: 1 }] }, planConfirmed: false }));
  function editQuestion(sectionIndex: number, questionIndex: number, change: Partial<ExamQuestion>) {
    setWork(current => current.result ? { ...current, result: { ...current.result, draft: { ...current.result.draft, sections: current.result.draft.sections.map((section, index) => index === sectionIndex ? { ...section, questions: section.questions.map((question, index) => index === questionIndex ? { ...question, ...change } : question) } : section) } } } : current);
  }
  function moveQuestion(sectionIndex: number, index: number, offset: number) {
    if (!result) return; const sections = structuredClone(result.draft.sections), questions = sections[sectionIndex].questions;
    [questions[index], questions[index + offset]] = [questions[index + offset], questions[index]];
    setWork(current => ({ ...current, result: { ...result, draft: { ...result.draft, sections } } }));
  }
  const regenerate = (sectionIndex: number, questionIndex: number) => run("Đang tạo lại một câu…", async signal => {
    if (!result || !owner) throw new Error("Đăng nhập để tạo lại câu.");
    const section = result.blueprint.sections[sectionIndex], question = result.draft.sections[sectionIndex].questions[questionIndex];
    const blueprint = { ...result.blueprint, sections: [{ ...section, count: 1 }] };
    const response = await generateExamDraft(result.settings, result.sources, blueprint, result.draft.sections.flatMap(section => section.questions.map(question => question.prompt)), signal);
    const one = validateExamDraft(response.draft, blueprint, result.sources, result.settings.format).sections[0].questions[0];
    if (alive.current && !signal.aborted) editQuestion(sectionIndex, questionIndex, { ...one, id: question.id });
  });
  const save = (quiz: boolean) => run("Đang lưu…", async () => {
    if (!result) return;
    validateExamDraft(result.draft, result.blueprint, result.sources, result.settings.format);
    let saved = result;
    if (quiz) {
      if (!owner) throw new Error("Đăng nhập để lưu vào Quiz.");
      const id = result.quizId ?? result.id, previous = quizzes.quizzes.find(quiz => quiz.id === id);
      const item = await quizzes.saveQuiz({ ...createQuizTest({ title: result.draft.title, description: result.draft.description, questions: examAsQuiz(result) }), id, createdAt: previous?.createdAt ?? result.updatedAt });
      saved = { ...result, quizId: item.id };
      if (alive.current) setWork(current => ({ ...current, result: saved }));
    }
    saved = await saveExam(owner, saved);
    if (!alive.current) return;
    setWork(current => ({ ...current, result: saved })); setLibrary(items => [saved, ...items.filter(item => item.id !== saved.id)]);
    setNotice(quiz ? "Đã lưu vào Quiz và thư viện đề trên thiết bị." : "Đã lưu đề trên thiết bị này.");
  });
  const selectedReference = result?.sources.find(source => source.id === reference?.sourceId);
  if (isManual) return <ExamManualStudio key={owner} owner={owner} documents={documents} accountPlan={accountPlan} onAuto={() => setWork(current => ({ ...current, aiMode: "auto" }))}/>;
  return <section className="studio-page exam-builder-page">
    <StudioHeader kind="exam" title="Tạo đề thi bằng AI" description="Tải đề mẫu, tài liệu hoặc nhập nội dung để AI tạo đề cho bạn." actions={<><button className="secondary-button" disabled={!!busy} onClick={() => { setShowResult(false); setPaste(""); setWork(emptyExamWorkspace(initialLanguage)); setAnswers(false); setReference(null); setError(""); }}>Tạo đề mới</button></>}/>
    <fieldset className="studio-mode-panel"><StudioLegend step={1}>Chế độ AI</StudioLegend>
    <ExamModeSwitch mode="auto" disabled={!!busy} onChange={mode => { setWork(current => ({ ...current, aiMode: mode })); setError(""); setNotice(""); }}/>
    </fieldset>
    {error && <p role="alert" className="form-error">{error}</p>}{persistError && <p role="alert" className="form-error">{persistError}</p>}{notice && <p role="status" className="lab-notice">{notice}</p>}{busy && <p role="status" className="exam-busy"><RefreshCw size={16}/>{busy}</p>}
    <div className="exam-builder-layout exam-creation-layout"><div className="exam-builder-controls studio-workflow" hidden={showResult && !!result}><fieldset disabled={!!busy}>
      <StudioLegend step={2}>Thuộc tính đề thi</StudioLegend><div className="exam-setup-grid">
      <label>Hình thức đề<select aria-label="Hình thức đề" value={work.settings.format} onChange={event => setting({ format: event.target.value as ExamSettings["format"], ...(event.target.value === "paper" ? { mode: "template" } : {}) })}><option value="quiz">Quiz thông thường · 4 lựa chọn</option><option value="paper">Đề nhiều dạng · theo mẫu · PDF</option></select></label>
      <label>Cách tạo<select value={work.settings.mode} onChange={event => setting({ mode: event.target.value as ExamSettings["mode"] })}><option value="materials" disabled={work.settings.format === "paper"}>Theo tài liệu</option><option value="template">Tương tự đề mẫu</option></select></label>
      <label>Độ khó<select aria-label="Độ khó" value={work.settings.difficulty} onChange={event => setting({ difficulty: event.target.value as ExamSettings["difficulty"] })}><option value="easy">Dễ · nhận biết, áp dụng trực tiếp</option><option value="medium">Vừa · hiểu và vận dụng</option><option value="hard">Khó · suy luận nhiều bước</option></select></label>
      </div><details><summary>Tùy chọn nâng cao</summary><div className="exam-fields"><label>Môn học<input value={work.settings.subject} maxLength={160} onChange={event => setting({ subject: event.target.value })}/></label><label>Lớp / trình độ<input value={work.settings.level} maxLength={160} onChange={event => setting({ level: event.target.value })}/></label></div>
      <ContentLanguageField bilingual value={work.settings.language} onChange={value => { rememberContentLanguage("exam-auto", value); setting({ language: value }); }} />
      </details></fieldset><fieldset disabled={!!busy}><StudioLegend step={3}>File mẫu hoặc nội dung tạo đề</StudioLegend><div className="exam-source-grid"><div>
      {work.settings.mode === "template" && <FilePicker className="exam-upload" label="Chọn đề mẫu" accept={EXAM_FILE_ACCEPT} description="PDF, DOCX, PPTX, TXT, MD, CSV hoặc ảnh · tối đa 10 MB/tệp" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void read(files, "template"); }}/>}
      <FilePicker className="exam-upload" label={work.settings.mode === "template" ? "Tài liệu kiến thức bổ sung" : "Tải tài liệu"} aria-label="Tải tài liệu" multiple accept={EXAM_FILE_ACCEPT} description="PDF, DOCX, PPTX, TXT, MD, CSV hoặc ảnh · tối đa 10 MB/tệp" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void read(files, "material"); }}/>
      <p className="exam-hint">Tối đa 6 nguồn, 10 MB/file. Kiểm tra lại nội dung đọc từ ảnh hoặc PDF scan.</p></div><div>
      <label>Nội dung cần tạo đề<textarea aria-label="Văn bản nguồn" rows={7} value={paste} maxLength={120000} onChange={event => setPaste(event.target.value)} placeholder="Nhập hoặc dán kiến thức, yêu cầu và nội dung câu hỏi cần tạo…"/></label><p className="exam-hint">Có thể dùng nội dung này thay cho file tải lên. Nếu đã chọn đề mẫu, nội dung được dùng làm tài liệu bổ sung.</p></div></div>
      {work.sources.length > 0 && <div className="exam-selected-sources" role="status">{work.sources.map(source => <span key={source.id}>{source.role === "template" ? "Mẫu" : "Tài liệu"}: {source.name}</span>)}</div>}
      <div className="exam-create-action"><p>AI phân tích cấu trúc, tạo câu hỏi và rà soát lời giải.</p>{result && <button className="secondary-button" disabled={!!busy} onClick={showExam}>Xem đề đã tạo</button>}<button className="primary-button" disabled={!!busy || !owner || (!work.sources.length && !paste.trim())} onClick={() => void createAuto()}><Sparkles size={17}/>Tạo đề bằng AI</button></div>
      <details className="exam-secondary-tools"><summary>Kiểm tra nguồn và cấu trúc (tùy chọn)</summary>
      <details><summary>Tài liệu đã lưu và tên nguồn</summary><label>Vai trò<select aria-label="Vai trò nguồn" value={sourceRole} onChange={event => setSourceRole(event.target.value as ExamSource["role"])}><option value="material">Tài liệu kiến thức</option><option value="template" disabled={work.settings.mode !== "template"}>Đề mẫu</option></select></label>
        <select aria-label="Tài liệu đã lưu" value={documentId} onChange={event => setDocumentId(event.target.value)}><option value="">Chọn tài liệu đã lưu</option>{documents.filter(document => document.kind !== "xlsx" && document.kind !== "html").map(document => <option key={document.id} value={document.id}>{document.name}</option>)}</select><button type="button" className="secondary-button" disabled={!documentId || work.sources.length >= 6} onClick={() => { const document = documents.find(item => item.id === documentId); if (document) void run("Đang đọc tài liệu đã lưu…", async signal => { if (!owner) throw new Error("Đăng nhập để đọc tài liệu."); const response = await fetch(document.dataUrl, { signal }); const blob = await response.blob(); if (blob.size > MAX_FILE) throw new Error("Tối đa 10 MB mỗi file."); const file = new File([blob], document.name, { type: document.mimeType }); const source = await readExamFile(file, signal); if (alive.current && !signal.aborted) addSource({ ...source, role: sourceRole }); }); }}>Đọc tài liệu đã chọn</button>
        <label>Tên nguồn<input value={pasteName} maxLength={250} onChange={event => setPasteName(event.target.value)}/></label><button type="button" className="secondary-button" disabled={!paste.trim() || work.sources.length >= 6} onClick={() => { addSource({ id: crypto.randomUUID(), name: pasteName || "Văn bản", role: sourceRole, text: paste, warnings: [] }); setPaste(""); }}>Thêm văn bản</button>
      </details>
      {work.sources.map(source => <details className="exam-source-preview" key={source.id}><summary>{source.role === "template" ? "Đề mẫu" : "Tài liệu"}: {source.name}</summary>{source.warnings.map((warning, index) => <p className="exam-warning" key={index}>{warning}</p>)}<textarea aria-label={`Nội dung ${source.name}`} rows={8} value={source.text} maxLength={120000} onChange={event => setWork(current => ({ ...current, sources: current.sources.map(item => item.id === source.id ? { ...item, text: event.target.value } : item), sourceConfirmed: false, planConfirmed: false }))}/><small>{source.text.length.toLocaleString()} ký tự</small><button className="text-button danger" onClick={() => setWork(current => ({ ...current, sources: current.sources.filter(item => item.id !== source.id), blueprint: null, sourceConfirmed: false, planConfirmed: false }))}>Bỏ nguồn này</button></details>)}
      <label className="exam-confirm"><input type="checkbox" checked={work.sourceConfirmed} onChange={event => setWork(current => ({ ...current, sourceConfirmed: event.target.checked, planConfirmed: false }))}/>Tôi đã kiểm tra nội dung, công thức và các cảnh báo của nguồn.</label>
      <div className="actions"><button className="primary-button" disabled={!work.sourceConfirmed || !work.sources.length || !owner} onClick={() => void analyze()}><Sparkles size={16}/>Phân tích cấu trúc</button><button className="secondary-button" disabled={!work.sourceConfirmed || !work.sources.length} onClick={manualPlan}>Tự nhập cấu trúc</button></div>
      {!owner && <p className="exam-warning">Đăng nhập để đọc file và dùng AI.</p>}
    </details></fieldset>
    {work.blueprint && <details className="exam-secondary-tools"><summary>Điều chỉnh cấu trúc đề</summary><ExamPlanEditor plan={work.blueprint} format={work.settings.format} maxQuestions={maxQuestions} busy={!!busy} confirmed={work.planConfirmed} canGenerate={work.sourceConfirmed && !!owner} onChange={updatePlan} onConfirm={value => setWork(current => ({ ...current, planConfirmed: value }))} onGenerate={() => void generate()}/></details>}
    </div>{result && <main className="exam-result-view" hidden={!showResult}><PageBack className="exam-back-button" priority={20} active={showResult} disabled={!!busy} onBack={backToSetup}>Thiết lập đề</PageBack>
      <div className="exam-result-toolbar"><button className="secondary-button" aria-expanded={answers} onClick={() => { setAnswers(value => !value); setReference(null); }}>{answers ? "Xem đề" : "Đáp án & lời giải"}</button><button className="secondary-button" disabled={!!busy} aria-pressed={editing} onClick={() => setEditing(value => !value)}>{editing ? "Xong chỉnh sửa" : "Chỉnh sửa đề"}</button><button className="secondary-button" disabled={!!busy} onClick={() => void save(false)}><Save size={16}/>Lưu đề</button><ExamShareButton exam={savedExamAsOnline(result)} owner={owner} disabled={!!busy || editing}
          prepare={async () => {
            const saved = await saveExam(owner, result);
            if (!alive.current) return;
            setWork(current => ({ ...current, result: saved }));
            setLibrary(items => [saved, ...items.filter(item => item.id !== saved.id)]);
          }}/>
        {result.settings.format === "quiz" ? <><button className="primary-button" disabled={!!busy || quizzes.busy || quizzes.loading} onClick={() => void save(true)}>Lưu vào Quiz</button>{result.quizId && <button className="secondary-button" onClick={onOpenQuiz}>Đi tới Quiz</button>}</> : <button className="primary-button" disabled={!!busy} onClick={() => void run("Đang chuẩn bị PDF…", async () => { await exportExamPdf(result); if (alive.current) setNotice("Trong hộp thoại in, chọn Lưu thành PDF. Đề ở trước; đáp án và lời giải bắt đầu ở phần riêng phía sau."); })}>Xuất PDF</button>}
      </div>
      {result.draft.warnings.map((warning, index) => <p className="exam-warning" key={index}>{warning}</p>)}
      {editing && <ExamDraftEditor exam={result} busy={!!busy} canRegenerate={!!owner} onTitle={title => setWork(current => ({ ...current, result: { ...result, draft: { ...result.draft, title } } }))} onDescription={description => setWork(current => ({ ...current, result: { ...result, draft: { ...result.draft, description } } }))} onQuestion={editQuestion} onMove={moveQuestion} onRegenerate={(section, question) => void regenerate(section, question)}/>}
      {selectedReference && <aside className="exam-reference-panel"><button className="text-button" onClick={() => setReference(null)}>Đóng nguồn</button><h3>{selectedReference.name}{reference?.page ? ` · trang ${reference.page}` : ""}</h3><pre>{reference?.page ? selectedReference.text.split(`[PAGE ${reference.page}]`)[1]?.split(/\[PAGE \d+\]/)[0] : selectedReference.text}</pre></aside>}
      <ExamPaper exam={result} answers={answers} onReference={(sourceId, page) => setReference({ sourceId, page })}/>
    </main>}</div>
    <details className="exam-library"><summary><BookOpen size={16}/>Thư viện đề trên thiết bị này ({library.length})</summary><p>Đề và bản nháp được lưu riêng theo tài khoản trên trình duyệt này. Quiz dùng thư viện Quiz hiện có.</p><div>{library.map(exam => <article key={exam.id}><button disabled={!!busy} onClick={() => { showExam(); setWork({ settings: exam.settings, sources: exam.sources, blueprint: exam.blueprint, result: structuredClone(exam), sourceConfirmed: true, planConfirmed: true, aiMode: exam.generationMode ?? "auto", manual: emptyManualExam() }); setAnswers(false); setEditing(false); setReference(null); }}>{exam.draft.title}<small>{exam.settings.format === "quiz" ? "Quiz" : "Đề nhiều dạng"} · {new Date(exam.updatedAt).toLocaleDateString("vi-VN")}</small></button><button className="icon-button" aria-label={`Xóa ${exam.draft.title}`} disabled={!!busy} onClick={() => void run("Đang xóa…", async () => { if (owner) await revokeExamShare(exam.id).catch(cause => { throw new Error(shareErrorText(cause, true)); }); await deleteExam(owner, exam.id); if (alive.current) setLibrary(items => items.filter(item => item.id !== exam.id)); })}><Trash2 size={16}/></button></article>)}</div></details>
  </section>;
}

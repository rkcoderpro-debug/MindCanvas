import { PageBack } from "./PageNavigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  onlineAttemptResult, onlineExamPaper, onlineTotalPoints, type OnlineAttempt, type OnlineExam,
  type OnlineExamPaper, type OnlineQuestionPaper, type OnlineResponse,
} from "../lib/examOnline";
import { loadOnlineAttempt, saveOnlineAttempt } from "../lib/examStudioStore";
import FormulaText from "./FormulaText";
import ExamQuestionVisuals from "./ExamQuestionVisuals";
import { ArrowRight, Check, ClipboardList, Clock3, FileText, Send, Timer } from "lucide-react";
import { EXAM_TYPE_LABELS } from "../lib/examTemplate";
import "./examStudio.css";

const scoreText = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 3 });
const numberOf = (question: OnlineQuestionPaper, index: number) => question.number ?? String(index + 1);
type QuestionRow = { question: OnlineQuestionPaper; index: number };
type QuestionSection = { title: string; instructions?: string; rows: QuestionRow[] };

function examSections(questions: OnlineQuestionPaper[]): QuestionSection[] {
  const sections: QuestionSection[] = [];
  questions.forEach((question, index) => {
    const title = question.section || EXAM_TYPE_LABELS[question.type];
    const current = sections[sections.length - 1];
    if (current?.title === title) current.rows.push({ question, index });
    else sections.push({ title, instructions: question.sectionInstructions, rows: [{ question, index }] });
  });
  return sections;
}

function responseStatus(question: OnlineQuestionPaper, response: OnlineResponse = {}) {
  if (question.type === "truefalse") return { filled: question.trueFalse!.parts.filter(part => typeof response.statements?.[part.id] === "boolean").length, total: question.trueFalse!.parts.length };
  if (question.type === "blank") return { filled: question.blanks.filter(blank => !!response.blanks?.[blank.id]?.trim()).length, total: question.blanks.length };
  if (question.type === "numeric" && question.numeric?.unitRequired) {
    return { filled: Number(!!response.text?.trim()) + Number(!!response.unit?.trim()), total: 2 };
  }
  return { filled: Number(question.type === "mcq" ? response.choice !== undefined : !!response.text?.trim()), total: 1 };
}

function QuestionText({ question }: { question: OnlineQuestionPaper }) {
  const text = question.type === "blank" ? question.prompt.replace(/\{\{([^{}]+)\}\}/g, (_, id: string) => `［${question.blanks.find(blank => blank.id === id)?.label ?? id}］`) : question.prompt;
  return <p className="exam-question-text"><FormulaText text={text}/></p>;
}

function SectionHeader({ section }: { section: QuestionSection }) {
  return <header className="exam-section-heading"><h2>{section.title}</h2><small>{section.rows.length} câu · {scoreText(section.rows.reduce((sum, row) => sum + row.question.points, 0))} điểm</small>{section.instructions && <p><FormulaText text={section.instructions}/></p>}</header>;
}

function QuestionHeader({ question, index }: QuestionRow) {
  return <header className="exam-card-heading"><h3>Câu {numberOf(question, index)}</h3><span>{scoreText(question.points)} điểm</span></header>;
}

export function OnlineExamPreview({ exam, showHeading = true }: { exam: OnlineExam; showHeading?: boolean }) {
  return <article className="exam-studio-preview" aria-label="Xem trước đề thi">
    {showHeading && <div className="exam-preview-heading">
      <h2>{exam.title}</h2>{exam.description && <p>{exam.description}</p>}<ExamMetadata exam={exam}/>
    </div>}
    <div className="exam-paper-sections">{examSections(onlineExamPaper(exam).questions).map((section, index) => <section key={index} className="exam-paper-section">
      <SectionHeader section={section}/>{section.rows.map(({ question, index }) => <div className="exam-question-card" key={question.id}>
        <QuestionHeader question={question} index={index}/><QuestionText question={question}/><ExamQuestionVisuals visuals={question.visuals}/>
        {question.type === "mcq" && <ol className="exam-preview-list" type="A">{question.options.map((option, index) => <li key={index}><FormulaText text={option}/></li>)}</ol>}
        {question.trueFalse && <ol className="exam-preview-list" type="a">{question.trueFalse.parts.map(part => <li key={part.id}><FormulaText text={part.prompt}/></li>)}</ol>}
      </div>)}
    </section>)}</div>
  </article>;
}

function ExamMetadata({ exam }: { exam: OnlineExam | OnlineExamPaper }) {
  return <div className="exam-meta-chips"><span><FileText size={15}/> {exam.questions.length} câu</span><span><ClipboardList size={15}/> {scoreText(onlineTotalPoints(exam))} điểm</span><span><Clock3 size={15}/> {exam.durationMinutes ? `${exam.durationMinutes} phút` : "Không giới hạn thời gian"}</span></div>;
}

function AnswerFields({ question, response, index, disabled, update }: QuestionRow & { response: OnlineResponse; disabled?: boolean; update: (patch: Partial<OnlineResponse>) => void }) {
  const displayNumber = numberOf(question, index);
  const shortInput = question.shortInput;
  const code = question.responseFormat === "digitCode";
  return <fieldset disabled={disabled} className="exam-response-fields exam-card-fields">
    <legend className="exam-visually-hidden">Trả lời câu {displayNumber}</legend>
    {question.type === "mcq" && <div className="exam-option-grid">{question.options.map((option, choice) => {
      const letter = String.fromCharCode(65 + choice);
      return <label className="exam-option" data-selected={response.choice === choice} key={choice}>
        <input type="radio" name={`answer-${question.id}`} aria-label={`Câu ${displayNumber}, lựa chọn ${letter}`} checked={response.choice === choice} onChange={() => update({ choice })}/>
        <span className="exam-option-letter" aria-hidden="true">{letter}</span><span><FormulaText text={option}/></span>
        {response.choice === choice && <Check size={16} aria-hidden="true"/>}
      </label>;
    })}</div>}
    {question.type === "blank" && <div className="exam-fields">{question.blanks.map(blank => <label key={blank.id}>{blank.label}<input aria-label={`Câu ${displayNumber}, ${blank.label}`} maxLength={2000} value={response.blanks?.[blank.id] ?? ""} onChange={event => update({ blanks: { [blank.id]: event.target.value } })}/></label>)}</div>}
    {question.type === "numeric" && <div className="exam-fields exam-number-fields">
      <label>Kết quả<input aria-label={`Kết quả câu ${displayNumber}`} inputMode="decimal" maxLength={20000} value={response.text ?? ""} onChange={event => update({ text: event.target.value })} placeholder="Nhập kết quả"/></label>
      {question.numeric?.hasUnit && <label>Đơn vị{question.numeric.unitRequired ? "" : " (nếu có)"}<input aria-label={`Đơn vị câu ${displayNumber}`} maxLength={80} value={response.unit ?? ""} onChange={event => update({ unit: event.target.value })}/></label>}
    </div>}
    {question.type === "truefalse" && <div className="exam-statement-grid">{question.trueFalse?.parts.map((part, partIndex) => <div className="exam-statement" role="group" aria-labelledby={`exam-statement-${question.id}-${part.id}`} key={part.id}>
      <div id={`exam-statement-${question.id}-${part.id}`}><strong>{String.fromCharCode(97 + partIndex)}) </strong><FormulaText text={part.prompt}/></div>
      <div className="exam-statement-options">{[true, false].map(value => <label className="exam-option" data-selected={response.statements?.[part.id] === value} key={String(value)}>
        <input type="radio" name={`answer-${question.id}-${part.id}`} checked={response.statements?.[part.id] === value} onChange={() => update({ statements: { [part.id]: value } })}/><span>{value ? "Đúng" : "Sai"}</span>
      </label>)}</div>
    </div>)}</div>}
    {shortInput && <label className="exam-short-answer">{code ? "Mã trả lời" : "Trả lời"}<input aria-label={`Bài làm câu ${displayNumber}`} inputMode={code ? "numeric" : undefined}
      maxLength={code ? 10 : 2000} value={response.text ?? ""} onChange={event => update({ text: code ? event.target.value.normalize("NFKC").replace(/\D/g, "") : event.target.value })} placeholder={code ? "VD: 135" : "Nhập đáp án"}/></label>}
    {(question.type === "essay" || (question.type === "short" && !shortInput)) && <label>Bài làm<textarea aria-label={`Bài làm câu ${displayNumber}`} rows={question.type === "essay" ? 6 : 3} maxLength={20000} value={response.text ?? ""} onChange={event => update({ text: event.target.value })} placeholder="Nhập bài làm của bạn"/></label>}
  </fieldset>;
}
type ExamRunnerProps = { owner: string | null; onBack: () => void; backLabel?: string; onReference?: (id: string) => void } & (
  | { exam: OnlineExam; getSolutions?: undefined; onReload?: undefined }
  | { exam: OnlineExamPaper; getSolutions: (attempt: OnlineAttempt, signal: AbortSignal) => Promise<OnlineExam>; onReload: () => void }
);

export default function ExamOnlineRunner(props: ExamRunnerProps) {
  const { owner, onBack, onReference, getSolutions, onReload } = props;
  const exam = useMemo(() => props.getSolutions ? props.exam : onlineExamPaper(props.exam), [props.exam, getSolutions]);
  const [attempt, setAttempt] = useState<OnlineAttempt | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [now, setNow] = useState(Date.now()), [leaving, setLeaving] = useState(false);
  const [sheet, setSheet] = useState(false), [selectedQuestion, setSelectedQuestion] = useState(0), [confirmSubmit, setConfirmSubmit] = useState(false);
  const [solutions, setSolutions] = useState<OnlineExam | null>(null);
  const [finishing, setFinishing] = useState(false), [submitError, setSubmitError] = useState("");
  const submission = useRef<AbortController | null>(null);
  const autoSubmitted = useRef<number | null>(null);
  const pendingQuestion = useRef<string | null>(null);
  const sheetCard = useRef<HTMLElement>(null), resultCard = useRef<HTMLElement>(null), toolbar = useRef<HTMLDivElement>(null);
  const previousScreen = useRef<"start" | "playing" | "results">("start");
  const issues = exam.reviewIssues ?? [];
  const alive = useRef(true), latest = useRef<OnlineAttempt | null>(null), queue = useRef(Promise.resolve()), submitting = useRef(false);
  const writeFailed = useRef(false);
  const leavingRef = useRef(false);
  const persist = (value: OnlineAttempt) => {
    latest.current = value; setAttempt(value);
    queue.current = queue.current.catch(() => {}).then(() => saveOnlineAttempt(owner, exam, value)).then(() => { writeFailed.current = false; if (alive.current) setError(""); }).catch(() => { writeFailed.current = true; if (alive.current) setError("Chưa lưu được bài làm trên thiết bị. Giữ trang mở; kiểm tra quyền lưu trữ và thử lưu lại."); });
  };
  useEffect(() => {
    alive.current = true;
    void loadOnlineAttempt(owner, exam).then(value => { if (alive.current) { latest.current = value; setAttempt(value); } }).catch(cause => { if (alive.current) setError(cause instanceof Error ? cause.message : "Không khôi phục được bài làm."); }).finally(() => { if (alive.current) setLoading(false); });
    return () => { alive.current = false; submission.current?.abort(); };
  }, [owner, exam.id, exam.revision]);
  const reveal = async (value: OnlineAttempt) => {
    if (!getSolutions || submitting.current || leavingRef.current) return;
    submitting.current = true;
    const request = new AbortController();
    submission.current = request;
    setFinishing(true);
    setSubmitError("");
    try {
      const result = await getSolutions(value, request.signal);
      if (result.id !== exam.id || result.revision !== exam.revision ||
          result.questions.some((question, index) => question.id !== exam.questions[index]?.id) ||
          result.questions.length !== exam.questions.length) throw new Error("Đề đã thay đổi. Hãy mở lại link để tải bản mới.");
      if (!alive.current || request.signal.aborted) return;
      setSolutions(result);
      if (!latest.current?.submittedAt) persist(value);
    } catch (cause) {
      if (alive.current && !request.signal.aborted) setSubmitError(cause instanceof Error ? cause.message : "Chưa tải được kết quả. Hãy thử lại.");
    } finally {
      if (submission.current === request) {
        submitting.current = false;
        submission.current = null;
        if (alive.current && !request.signal.aborted) setFinishing(false);
      }
    }
  };
  const submit = () => {
    const value = latest.current;
    if (!value || value.submittedAt || submitting.current || leavingRef.current) return;
    const final = { ...value, submittedAt: Math.max(Date.now(), value.startedAt) };
    if (getSolutions) void reveal(final);
    else persist(final);
  };
  useEffect(() => {
    if (!attempt || attempt.submittedAt || attempt.endsAt === null) return;
    const tick = () => {
      const stamp = Date.now();
      setNow(stamp);
      const current = latest.current;
      if (current?.endsAt && stamp >= current.endsAt && autoSubmitted.current !== current.startedAt) {
        autoSubmitted.current = current.startedAt;
        submit();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [attempt?.startedAt, attempt?.submittedAt, attempt?.endsAt]);
  useEffect(() => {
    if (getSolutions && attempt?.submittedAt && !solutions && !submission.current) void reveal(attempt);
  }, [attempt?.submittedAt, getSolutions]);
  const start = () => { if (loading || issues.length || submitting.current) return; setSolutions(null); setSubmitError(""); setSheet(false); setSelectedQuestion(0); setConfirmSubmit(false); const startedAt = Date.now(); persist({ examId: exam.id, revision: exam.revision, startedAt, endsAt: exam.durationMinutes ? startedAt + exam.durationMinutes * 60000 : null, submittedAt: null, responses: {}, selfScores: {} }); setNow(startedAt); };
  const update = (id: string, patch: Partial<OnlineResponse>) => { const current = latest.current; if (!current || current.submittedAt || leavingRef.current || submitting.current || (current.endsAt && Date.now() >= current.endsAt)) return; persist({ ...current, responses: { ...current.responses, [id]: { ...current.responses[id], ...patch, ...(patch.blanks ? { blanks: { ...current.responses[id]?.blanks, ...patch.blanks } } : {}), ...(patch.statements ? { statements: { ...current.responses[id]?.statements, ...patch.statements } } : {}) } } }); };
  const submitted = !!attempt?.submittedAt;
  const fullExam = props.getSolutions ? solutions : props.exam;
  const results = submitted && attempt && fullExam ? onlineAttemptResult(fullExam, attempt) : null;
  const leave = () => {
    if (leavingRef.current || submitting.current) return; leavingRef.current = true; setLeaving(true);
    void (async () => { let pending: Promise<void>; do { pending = queue.current; await pending; } while (pending !== queue.current); if (!alive.current) return; if (!writeFailed.current) onBack(); else { leavingRef.current = false; setLeaving(false); } })();
  };
  useEffect(() => {
    const id = pendingQuestion.current;
    if (sheet || !id) return;
    pendingQuestion.current = null;
    const section = document.getElementById(`exam-question-${id}`);
    section?.scrollIntoView?.({ block: "start" });
    section?.focus({ preventScroll: true });
  }, [sheet]);
  useEffect(() => {
    const screen = results ? "results" : attempt ? "playing" : "start";
    const previous = previousScreen.current;
    previousScreen.current = screen;
    if (screen === previous) return;
    const target = screen === "results" ? resultCard.current : previous === "results" ? toolbar.current : null;
    target?.scrollIntoView?.({ block: "start" });
    target?.focus({ preventScroll: true });
  }, [!!results, attempt?.startedAt]);
  const remaining = attempt?.endsAt ? Math.max(0, Math.ceil((attempt.endsAt - now) / 1000)) : null;
  const sections = examSections(exam.questions);
  const statuses = exam.questions.map(question => responseStatus(question, attempt?.responses[question.id]));
  const done = statuses.filter(status => status.filled === status.total).length;
  const selected = exam.questions[selectedQuestion];
  const moveToQuestion = (index: number) => {
    setSelectedQuestion(index);
    if (sheet) {
      pendingQuestion.current = exam.questions[index].id;
      setSheet(false);
    } else {
      const target = document.getElementById(`exam-question-${exam.questions[index].id}`);
      target?.scrollIntoView?.({ block: "start" });
      target?.focus({ preventScroll: true });
    }
  };
  return <section className="exam-online-runner exam-studio-runner" data-sheet={sheet && !submitted}>
    <header className="exam-runner-hero">
      <PageBack priority={30} disabled={leaving || finishing} onBack={leave}>{props.backLabel ?? (getSolutions ? "Về mục được chia sẻ" : "Quay lại thư viện đề")}</PageBack>
      <h1>{exam.title}</h1>
      <ExamMetadata exam={exam}/>
      {!attempt && exam.description && <p>{exam.description}</p>}
    </header>
    {error && <div role="alert" className="form-error">{error}{attempt && <button className="secondary-button" disabled={leaving} onClick={() => persist(attempt)}>Thử lưu lại bài làm</button>}</div>}
    {submitError && <div role="alert" className="form-error">{submitError}
      <div className="actions">
        {submitted && <button type="button" className="secondary-button" disabled={finishing} onClick={() => { if (attempt) void reveal(attempt); }}>Thử tải lại kết quả</button>}
        {onReload && <button type="button" className="secondary-button" disabled={finishing} onClick={onReload}>Mở lại đề</button>}
      </div>
    </div>}
    {finishing && <p role="status">Đang xử lý bài nộp…</p>}
    {loading ? <p role="status">Đang khôi phục bài làm…</p> : !attempt ? <>
      <div className="exam-start-panel"><div><strong>Sẵn sàng làm bài?</strong><p>Đáp án và lời giải xuất hiện sau khi nộp. Bài làm được lưu trên thiết bị.</p></div><button className="primary-button" disabled={leaving || !!issues.length} onClick={start}>Bắt đầu làm bài</button></div>
      {issues.length > 0 && <p role="alert">Rà soát các cảnh báo trên đề trước khi bắt đầu làm bài.</p>}{!props.getSolutions && <OnlineExamPreview exam={props.exam} showHeading={false}/>}
    </> : <>
      {!submitted && <div className="exam-runner-sticky" tabIndex={-1} ref={toolbar}>
        <div className="exam-runner-toolbar">
          <div className="exam-timer" data-urgent={remaining !== null && remaining <= 300}>
            <Timer size={20} aria-hidden="true"/><span>{remaining === null ? "Không giới hạn" : "Còn"}</span>
            {remaining !== null && <strong>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</strong>}
          </div>
          <div className="exam-runner-progress"><small>Đã điền <strong>{done}/{exam.questions.length}</strong></small><progress aria-label="Tiến độ làm bài" value={done} max={exam.questions.length}/></div>
          <div className="exam-runner-actions">
            <div className="exam-mode-tabs" role="group" aria-label="Cách làm bài">
              <button type="button" aria-pressed={!sheet} onClick={() => { if (sheet) moveToQuestion(selectedQuestion); }}>Trên đề</button>
              <button type="button" aria-pressed={sheet} onClick={() => setSheet(true)}>Phiếu thi</button>
            </div>
            <button className="primary-button" disabled={leaving || finishing} onClick={() => setConfirmSubmit(true)}><Send size={16} aria-hidden="true"/>Nộp bài</button>
          </div>
        </div>
        {confirmSubmit && <section className="exam-submit-panel" aria-label="Xác nhận nộp bài">
          <div><strong>Nộp bài thi</strong><p>{done < exam.questions.length ? `${exam.questions.length - done} câu còn thiếu đáp án.` : "Bạn đã điền tất cả câu hỏi."}</p></div>
          <div><button className="secondary-button" onClick={() => setConfirmSubmit(false)}>Tiếp tục làm</button>
          <button className="primary-button" disabled={leaving || finishing} onClick={() => {
            setConfirmSubmit(false); setSheet(false); submit();
          }}>Xác nhận nộp bài</button></div>
        </section>}
      </div>}
      {!submitted && exam.description && <details className="exam-runner-instructions"><summary>Hướng dẫn làm bài</summary><p>{exam.description}</p></details>}
      {results && <section role="status" className="exam-score-summary exam-results-card" tabIndex={-1} ref={resultCard}>
        <div className="exam-results-heading"><div><h2>Kết quả bài làm</h2>
          <strong className="exam-total-score">{results.pending ? "Điểm hiện có: " : "Tổng điểm: "}{scoreText(results.score)} / {scoreText(results.total)}</strong>
          <p>Điểm tự động: {scoreText(results.autoScore)} / {scoreText(results.autoTotal)}</p>
          {results.pending > 0 && <p>Còn {results.pending} câu cần tự chấm theo hướng dẫn.</p>}
        </div><button className="secondary-button" disabled={leaving} onClick={start}>Làm lượt mới</button></div>
        <div className="exam-results-sections">{sections.map((section, i) => {
          const grades = section.rows.map(row => results.grades[row.index]);
          return <div key={i}><span>{section.title}</span><strong>{scoreText(grades.reduce((sum, grade) => sum + grade.score, 0))} / {scoreText(grades.reduce((sum, grade) => sum + grade.max, 0))}</strong></div>;
        })}</div>
      </section>}
      <div className="exam-runner-workspace">
        {!submitted && <aside className="exam-answer-map" aria-label="Phiếu thi">
          <div className="exam-map-heading"><ClipboardList size={19}/><h2>Phiếu thi</h2></div>
          <div className="exam-map-legend"><span data-filled="no">Chưa điền</span><span data-filled="partial">Điền một phần</span><span data-filled="yes">Đã điền</span></div>
          <div className="exam-map-sections">{sections.map((section, i) => <section key={i}>
            <h3>{section.title}</h3><div className="exam-map-grid">{section.rows.map(({ question, index }) => {
              const status = statuses[index];
              const filled = status.filled === status.total ? "yes" : status.filled ? "partial" : "no";
              const label = filled === "yes" ? "Đã điền" : filled === "partial" ? `${status.filled}/${status.total} ý` : "Trống";
              return <button type="button" key={question.id} aria-pressed={index === selectedQuestion} data-filled={filled}
                onClick={() => {
                  if (!sheet) { moveToQuestion(index); return; }
                  setSelectedQuestion(index);
                  if (window.matchMedia?.("(max-width: 1199px)")?.matches) {
                    sheetCard.current?.scrollIntoView?.({ block: "start" });
                    sheetCard.current?.focus({ preventScroll: true });
                  }
                }}>
                {numberOf(question, index)}<span className="exam-visually-hidden"> · {label}</span>
              </button>;
            })}</div>
          </section>)}</div>
        </aside>}
        {!submitted && sheet ? <section className="exam-question-card exam-sheet-card" aria-label="Câu đang điền trên phiếu" tabIndex={-1} ref={sheetCard}>
          <div className="exam-answer-sheet-location">{selected.section || EXAM_TYPE_LABELS[selected.type]}</div>
          <QuestionHeader question={selected} index={selectedQuestion}/><QuestionText question={selected}/><ExamQuestionVisuals visuals={selected.visuals}/>
          <AnswerFields question={selected} index={selectedQuestion} response={attempt.responses[selected.id] ?? {}} disabled={leaving || finishing || remaining === 0} update={patch => update(selected.id, patch)}/>
          <button type="button" className="secondary-button" onClick={() => moveToQuestion(selectedQuestion)}>Xem câu trên đề <ArrowRight size={16} aria-hidden="true"/></button>
        </section> : <article className="exam-paper-sections">{sections.map((section, i) => <section className="exam-paper-section" key={i}>
          <SectionHeader section={section}/>{section.rows.map(({ question, index }) => {
            const response = attempt.responses[question.id] ?? {};
            const grade = results?.grades[index], solved = fullExam?.questions[index];
            return <section className="exam-question-card" key={question.id} id={`exam-question-${question.id}`} tabIndex={-1} onFocusCapture={() => setSelectedQuestion(index)}>
              <QuestionHeader question={question} index={index}/><QuestionText question={question}/><ExamQuestionVisuals visuals={question.visuals}/>
              <AnswerFields question={question} response={response} index={index} disabled={submitted || leaving || finishing || remaining === 0} update={patch => update(question.id, patch)}/>
          {grade && solved && <div className="exam-submitted-solution" data-grade={grade.pending ? "pending" : grade.score === grade.max ? "full" : "graded"}><p><strong>{grade.pending ? "Cần tự chấm" : `${scoreText(grade.score)} / ${scoreText(grade.max)} điểm`}</strong></p><p><strong>Đáp án: </strong><FormulaText text={solved.answer}/></p><p><strong>Lời giải: </strong><FormulaText text={solved.explanation}/></p>
            {solved.trueFalse && <ol type="a">{solved.trueFalse.parts.map(part => <li key={part.id}>
              <strong>{part.correct ? "Đúng" : "Sai"}</strong> · <FormulaText text={part.explanation}/>
            </li>)}</ol>}
            {solved.rubric.length > 0 && <ul>{solved.rubric.map((part, n) => <li key={n}><FormulaText text={part.criterion}/> · {scoreText(part.points)} điểm</li>)}</ul>}
            {grade.manual && <label>Tự chấm câu {numberOf(question, index)} (0–{scoreText(question.points)})<input aria-label={`Tự chấm câu ${index + 1}`} disabled={leaving} type="number" min={0} max={question.points} step="any" value={attempt.selfScores[question.id] ?? ""} onChange={event => { const value = event.target.value, current = latest.current; if (!current?.submittedAt || leavingRef.current) return; const selfScores = { ...current.selfScores }; if (value === "") delete selfScores[question.id]; else { const score = Number(value); if (!Number.isFinite(score) || score < 0 || score > question.points) { setError(`Điểm tự chấm cần từ 0 đến ${question.points}.`); return; } selfScores[question.id] = score; } persist({ ...current, selfScores }); }}/></label>}
            {solved.references.map((reference, n) => <div key={n}><button className="text-button" onClick={() => onReference?.(reference.fileId)}>{fullExam?.sources.find(source => source.id === reference.fileId)?.name ?? reference.fileId}{reference.page ? ` · trang ${reference.page}` : ""}</button>{reference.excerpt && <blockquote>{reference.excerpt}</blockquote>}</div>)}
          </div>}
            </section>;
          })}</section>
        )}</article>}
      </div>
    </>}
  </section>;
}

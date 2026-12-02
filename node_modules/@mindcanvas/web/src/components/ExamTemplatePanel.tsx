import FilePicker from "./FilePicker";
import { FileSearch, FileText, ListChecks, ClipboardCopy } from "lucide-react";
import { EXAM_TYPE_LABELS, examTemplateQuestionCount, templatePoints, type ExamTemplate } from "../lib/examTemplate";

const formatPoints = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const visuals = { image: "Ảnh", table: "Bảng", diagram: "Sơ đồ / hình học", wave: "Đồ thị sóng" };

export default function ExamTemplatePanel({ source, selection, onSelection, onFile, onSaved, analysisPrompt, onCopy, draft, onDraft, onImport, onImportFile, plan, confirmed, onConfirm, localFiles, canSave }: {
  source?: string; selection: string; onSelection: (value: string) => void; onFile: (file: File) => void;
  onSaved: (id: string) => void; analysisPrompt: string; onCopy: () => void;
  draft: string; onDraft: (value: string) => void; onImport: () => void; onImportFile: (file: File) => void; plan?: ExamTemplate; confirmed: boolean; onConfirm: (checked: boolean) => void;
  localFiles: { id: string; name: string }[]; canSave: boolean;
}) {
  const flat = plan?.sections.flatMap(section => section.questions) ?? [];
  return <section className="exam-template-panel" aria-label="Tạo đề tương tự từ đề mẫu">
    <header className="exam-template-heading"><span className="exam-template-icon"><FileSearch size={21}/></span><div>
      <h2>Phân tích đề mẫu</h2><p>Giữ cấu trúc, thang điểm và kỹ năng của đề gốc. AI tạo bộ câu hỏi mới theo ma trận đã xác nhận.</p>
    </div></header>
    <div className="exam-template-controls">
      <div>
        {canSave && <FilePicker label="Chọn đề mẫu" aria-label="File đề tương tự" layout="inline" accept=".pdf,.docx,.png,.jpg,.jpeg,.webp" description="PDF, DOCX hoặc ảnh · tối đa 10 MB" fileNames={source ? [source] : []}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onFile(file); }}/>}
        {canSave && localFiles.length > 0 && <label>Hoặc dùng tệp đã lưu<select aria-label="Đề mẫu trong Tệp của tôi" value="" onChange={event => { if (event.target.value) onSaved(event.target.value); }}>
          <option value="">Chọn trong Tệp của tôi</option>{localFiles.map(file => <option key={file.id} value={file.id}>{file.name}</option>)}
        </select></label>}
        {!source && <p className="exam-hint">Bạn cũng có thể đính kèm đề gốc trực tiếp khi gửi prompt cho AI.</p>}
      </div>
      <label>Mã đề, biến thể hoặc trang cần dùng<input maxLength={240} value={selection} onChange={event => onSelection(event.target.value)} placeholder="VD: mã 111, bộ KHTN, trang 1–4"/></label>
    </div>
    <div className="exam-template-steps">
      <div><span className="exam-template-icon"><ClipboardCopy size={19}/></span><div><h3>Lấy prompt phân tích</h3><p>Gửi prompt cùng đề gốc và đáp án nếu có. Nếu PDF có nhiều đề, ghi đủ mã đề và số trang.</p>
        <button className="secondary-button" type="button" onClick={onCopy}>Sao chép prompt phân tích</button>
        <details><summary>Xem prompt phân tích</summary><textarea readOnly aria-label="Prompt phân tích đề mẫu" rows={6} value={analysisPrompt}/></details>
      </div></div>
      <div><span className="exam-template-icon"><ListChecks size={19}/></span><div><h3>Kiểm tra ma trận</h3><p>Dán hoặc tải JSON phân tích. Xem lại số câu, điểm và hình minh họa của từng phần trước khi lấy prompt tạo đề.</p>
        <textarea aria-label="JSON ma trận đề mẫu" rows={4} maxLength={180000} value={draft} onChange={event => onDraft(event.target.value)} placeholder="Dán JSON ma trận đề mẫu"/>
        <FilePicker label="Chọn JSON ma trận" aria-label="File JSON ma trận" layout="inline" accept=".json,application/json" description="Tối đa 180 KB"
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onImportFile(file); }}/>
        <button className="primary-button" type="button" disabled={!draft.trim()} onClick={onImport}>Xem ma trận</button>
      </div></div>
    </div>
    {plan && <div className="exam-template-review">
      <div className="exam-template-heading"><span className="exam-template-icon"><FileText size={18}/></span><div><h3>{plan.sourceTitle}</h3><p>{[
        plan.examCode && `Mã ${plan.examCode}`, plan.variant, plan.pages && `Trang đề ${plan.pages}`, plan.keyPages && `Trang đáp án ${plan.keyPages}`,
      ].filter(Boolean).join(" · ")}</p></div></div>
      <div className="exam-meta-chips"><span>{examTemplateQuestionCount(plan)} câu</span><span>{formatPoints(plan.totalPoints)} điểm</span><span>{plan.durationMinutes ? `${plan.durationMinutes} phút` : "Không giới hạn thời gian"}</span><span>{flat.reduce((sum, slot) => sum + slot.visualKinds.length, 0)} hình / bảng</span></div>
      {plan.markingSource === "proposed" && <p className="exam-warning">Có điểm do AI đề xuất. Đối chiếu cách chấm với đề gốc trước khi dùng ma trận.</p>}
      {plan.notes.map((note, index) => <p key={index} className="exam-hint">{note}</p>)}
      {plan.sections.map(section => <details key={section.title} className="exam-template-section">
        <summary>{section.title}<small>{section.questions.length} câu · {formatPoints(templatePoints(section.questions))} điểm</small></summary>
        <ol>{section.questions.map(slot => <li key={slot.id}><strong>Câu {slot.number}</strong><span>{EXAM_TYPE_LABELS[slot.type]} · {formatPoints(slot.points)} điểm<br/>{slot.skill}
          {!!slot.visualKinds.length && <small>{slot.visualKinds.map(kind => visuals[kind]).join(", ")}{slot.figurePages?.length ? ` · Trang gốc ${slot.figurePages.join(", ")}` : ""}</small>}
          {slot.scoreByCorrect && <small>{slot.statementCount} ý · Điểm từ 0 đến {slot.statementCount} ý đúng ({slot.scoreByCorrect.map(formatPoints).join(" / ")})</small>}
          {slot.rubricPoints && <small>Điểm từng ý ({slot.rubricPoints.map(formatPoints).join(" / ")})</small>}
          {slot.responseFormat && <small>Nhập mã chữ số</small>}
        </span></li>)}</ol>
      </details>)}
      <label className="exam-confirm"><input type="checkbox" checked={confirmed} onChange={event => onConfirm(event.target.checked)}/>Dùng ma trận này để tạo đề</label>
    </div>}
  </section>;
}

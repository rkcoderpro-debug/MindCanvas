import { useState } from "react";
import FilePicker from "./FilePicker";
import type { ExamTemplate } from "../lib/examTemplate";

export default function ExamImageAttachment({ plan, canAttach, onAttach }: {
  plan: ExamTemplate;
  canAttach: boolean;
  onAttach: (id: string, caption: string, alt: string, file: File) => void;
}) {
  const [questionId, setQuestionId] = useState("");
  const [caption, setCaption] = useState("");
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const slots = plan.sections.flatMap(section => section.questions.filter(slot => slot.visualKinds.includes("image"))
    .map(slot => ({ id: slot.id, label: `${section.title} · Câu ${slot.number}` })));
  if (!slots.length) return null;
  return <details className="exam-image-attachment">
    <summary>Bổ sung ảnh cho câu hỏi</summary>
    <p className="exam-hint">Dán JSON đề trước. Chọn ảnh đã cắt đúng vùng cần dùng và điền chú thích để người làm bài nhận biết hình.</p>
    <div className="exam-setup-grid">
      <label>Câu hỏi<select value={questionId} onChange={event => setQuestionId(event.target.value)}><option value="">Chọn câu</option>{slots.map(slot => <option key={slot.id} value={slot.id}>{slot.label}</option>)}</select></label>
      <label>Chú thích dưới hình<input maxLength={160} value={caption} onChange={event => setCaption(event.target.value)} placeholder="VD: Bố trí thí nghiệm"/></label>
      <label>Mô tả hình bằng chữ<input maxLength={600} value={alt} onChange={event => setAlt(event.target.value)} placeholder="Mô tả dữ kiện nhìn thấy trong hình"/></label>
    </div>
    <FilePicker label="Chọn ảnh minh họa" layout="inline" accept="image/png,image/jpeg,image/webp" description="PNG, JPG hoặc WebP · tối đa 850 KB" fileNames={file ? [file.name] : []}
      onChange={event => { setFile(event.target.files?.[0] ?? null); event.target.value = ""; }}/>
    {!!file && (!/^(image\/(png|jpeg|webp))$/.test(file.type) || file.size > 850000) && <p className="exam-warning">Chọn ảnh PNG, JPG hoặc WebP dưới 850 KB.</p>}
    <button type="button" className="secondary-button" disabled={!canAttach || !slots.some(slot => slot.id === questionId) || !file?.size || file.size > 850000 || !/^(image\/(png|jpeg|webp))$/.test(file.type) || !caption.trim() || !alt.trim()}
      onClick={() => { if (file) onAttach(questionId, caption, alt, file); }}>Gắn ảnh vào câu đã chọn</button>
  </details>;
}

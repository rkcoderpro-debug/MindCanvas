import { Clipboard, Link2, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Dialog from "./Dialog";
import type { OnlineExam } from "../lib/examOnline";
import { copyTextWithFallback } from "../lib/share";
import { examShareUrl } from "../lib/workspaceShareLinks";
import { publishExamShare, readExamShareLink, revokeExamShare, shareErrorText, type ExamShareLink } from "../lib/workspaceSharing";
import "./workspaceSharing.css";

export function ExamShareButton({ exam, id = exam.id, owner, disabled, prepare }: {
  exam: OnlineExam; id?: string; owner: string | null; disabled?: boolean; prepare?: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="secondary-button" disabled={disabled} onClick={() => setOpen(true)}><Share2 size={16}/>Chia sẻ đề</button>
    {open && <ExamShareDialog key={id} exam={exam} id={id} owner={owner} prepare={prepare} close={() => setOpen(false)}/>}
  </>;
}

function ExamShareDialog({ exam, id, owner, prepare, close }: { exam: OnlineExam; id: string; owner: string | null; prepare?: () => Promise<void>; close: () => void }) {
  const [link, setLink] = useState<ExamShareLink | null>(null);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [request, setRequest] = useState(0);
  const lock = useRef(false), field = useRef<HTMLInputElement>(null);
  const url = link ? examShareUrl(link.token) : "";
  const review = !!exam.reviewIssues?.length;

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    setReady(false); setError("");
    void readExamShareLink(id, controller.signal).then(current => {
      if (!controller.signal.aborted) { setLink(current); setReady(true); }
    }).catch(cause => { if (!controller.signal.aborted) setError(shareErrorText(cause, true)); });
    return () => controller.abort();
  }, [id, owner, request]);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (cause) { setError(shareErrorText(cause, true)); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Dialog workspace className="workspace-share-dialog" title={`Chia sẻ đề · ${exam.title}`} onClose={() => { if (!lock.current) close(); }}>
    {!owner ? <p>Đăng nhập để tạo link chia sẻ đề.</p> : <section className="workspace-share-block" aria-busy={busy}>
      <h2><Link2 size={18}/>Làm bài qua link</h2>
      <p>Ai có link đều có thể làm bài mà không cần đăng nhập. Đáp án và lời giải hiện sau khi nộp.</p>
      {review && <p className="exam-warning">Xử lý các mục cần duyệt trong đề trước khi chia sẻ bản này.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!ready ? error ? <button type="button" className="secondary-button" onClick={() => setRequest(value => value + 1)}>Thử lại</button>
        : <p role="status">Đang kiểm tra link…</p> : <>
        {link && <div className="workspace-share-link-field">
          <input aria-label="Link làm đề thi" ref={field} value={url} readOnly onFocus={event => event.target.select()}/>
          <button type="button" className="secondary-button" disabled={busy} onClick={async () => {
            const copied = await copyTextWithFallback(url, field.current);
            setNotice(copied ? "Đã sao chép link." : "Chọn và sao chép đường dẫn trong ô liên kết.");
          }}><Clipboard size={15}/>Sao chép link</button>
        </div>}
        {link && <small>Link dùng bản đề đã chia sẻ. Sau khi sửa đề, bấm cập nhật để người nhận thấy bản mới.</small>}
        <div className="actions">
          <button type="button" className={link ? "secondary-button" : "primary-button"} disabled={busy || review} onClick={() => void run(async () => {
            await prepare?.();
            setLink(await publishExamShare(id, exam)); setNotice(link ? "Đã cập nhật đề tại link hiện tại." : "Đã tạo link làm bài.");
          })}>{link ? "Cập nhật đề trên link" : "Tạo link chia sẻ"}</button>
          {link && <button type="button" className="secondary-button danger" disabled={busy} onClick={() => void run(async () => {
            await revokeExamShare(id); setLink(null); setNotice("Đã tắt link chia sẻ.");
          })}>Tắt link</button>}
        </div>
      </>}
    </section>}
  </Dialog>;
}

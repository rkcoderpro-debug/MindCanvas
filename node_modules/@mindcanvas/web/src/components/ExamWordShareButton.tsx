import { Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Dialog from "./Dialog";
import { WorkspaceShareSettings } from "./WorkspaceShareDialog";
import { getStudioOriginal } from "../lib/examStudioStore";
import { generatedFileStem } from "../lib/generatedFileName";
import { addWorkspaceFile, findWorkspaceFile, WORKSPACE_FILES_CHANGED, type WorkspaceFile } from "../lib/workspaceFiles";

export function ExamWordShareButton({ id, title, owner, disabled }: { id: string; title: string; owner: string | null; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="secondary-button" disabled={disabled} onClick={() => setOpen(true)}><Share2 size={16}/>Chia sẻ đề Word</button>
    {open && <ExamWordShareDialog key={id} id={id} title={title} owner={owner} close={() => setOpen(false)}/>}
  </>;
}

function ExamWordShareDialog({ id, title, owner, close }: { id: string; title: string; owner: string | null; close: () => void }) {
  const [file, setFile] = useState<WorkspaceFile | null>(null), [ready, setReady] = useState(false);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    setReady(false); setError("");
    void findWorkspaceFile(owner, id).then(existing => {
      if (active) { setFile(existing); setReady(true); }
    }).catch(() => { if (active) setError("Chưa kiểm tra được Tệp của tôi."); });
    return () => { active = false; };
  }, [id, owner, attempt]);

  async function copyToWorkspace() {
    if (!owner || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const existing = await findWorkspaceFile(owner, id);
      if (existing) { setFile(existing); return; }
      const original = await getStudioOriginal(owner, id);
      if (!original) { setError("Tệp đề Word không còn trên thiết bị này."); return; }
      const name = `${generatedFileStem(title, "De_thi")}.docx`;
      const saved = await addWorkspaceFile(owner, null, new File([original], name, { type: original.type }), id);
      setFile(saved);
      window.dispatchEvent(new Event(WORKSPACE_FILES_CHANGED));
    } catch {
      setError("Chưa lưu được tệp đề lên Tệp của tôi. Kiểm tra kết nối hoặc dung lượng rồi thử lại.");
    } finally { lock.current = false; setBusy(false); }
  }

  return <Dialog workspace className="workspace-share-dialog" title={`Chia sẻ đề Word · ${title}`} onClose={() => { if (!lock.current) close(); }}>
    {!owner ? <p>Đăng nhập để chia sẻ đề Word.</p> : file?.ready ? <WorkspaceShareSettings item={{ kind: "file", id: file.id, title: file.name }}/>
      : <div className="workspace-share-block" aria-busy={busy}>
        <p>Lưu bản đề vào Tệp của tôi rồi chọn quyền chia sẻ. Tệp đáp án Word vẫn ở trong thư viện đề của bạn.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {ready && !file && <button type="button" className="primary-button" disabled={busy} onClick={() => void copyToWorkspace()}>
          {busy ? "Đang lưu…" : "Lưu đề để chia sẻ"}
        </button>}
        {file && !file.ready && <p role="status">Tệp đang được tải lên hoặc chưa tải xong. Kiểm tra trong Tệp của tôi.</p>}
        {(!ready || file && !file.ready) && (error || file ? <button type="button" className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Kiểm tra lại</button>
          : <p role="status">Đang kiểm tra tệp…</p>)}
      </div>}
  </Dialog>;
}

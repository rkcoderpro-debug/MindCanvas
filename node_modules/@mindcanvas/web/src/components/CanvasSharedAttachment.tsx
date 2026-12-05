import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookmarkPlus, Check, LogIn } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { openCanvasAttachmentCopy, saveCanvasAttachmentCopy, type CanvasLibraryDocument, type SharedCanvasDownload } from "../lib/canvasAttachmentLibrary";
import { WorkspaceShareError, shareErrorText } from "../lib/workspaceSharing";

export default function CanvasSharedAttachment({ download, owner, canvasId, embedId, filename, onSignIn, renderPreview, children }: {
  download: SharedCanvasDownload | null;
  owner: string | null;
  canvasId: string;
  embedId: string;
  filename: string;
  onSignIn?: () => void;
  renderPreview: (source: CanvasLibraryDocument) => ReactNode;
  children?: ReactNode;
}) {
  const { language } = useLanguage();
  const vi = language === "vi";
  const [saved, setSaved] = useState<CanvasLibraryDocument | null>(null);
  const [checking, setChecking] = useState(!!owner);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!owner) return;
    const abort = new AbortController();
    setChecking(true);
    void openCanvasAttachmentCopy(owner,{canvasId,embedId},filename,abort.signal)
      .then(copy => { if (!abort.signal.aborted) setSaved(copy); })
      .catch(() => { /* Saving again will retry the library lookup and show any error. */ })
      .finally(() => { if (!abort.signal.aborted) setChecking(false); });
    return () => abort.abort();
  }, [owner,canvasId,embedId,filename]);

  const save = async () => {
    if (!owner || !download || checking || request.current) return;
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setError("");
    try {
      const copy = await saveCanvasAttachmentCopy(owner,{canvasId,embedId},download,abort.signal);
      if (!abort.signal.aborted) setSaved(copy);
    } catch (cause) {
      const code = (cause as {code?:string}|null)?.code;
      const message = cause instanceof Error ? cause.message : "";
      if (!abort.signal.aborted) setError(
        cause instanceof WorkspaceShareError && ["SHARE_FILE_MISSING", "ATTACH_MISSING"].includes(cause.code)
          ? (vi ? "Tệp chưa có trên đám mây. Hãy nhờ chủ Canvas đồng bộ lại." : "The file is not in cloud storage. Ask the canvas owner to sync it.")
          : code === "42703" || code === "PGRST204"
            ? (vi ? "Cần cập nhật kho tệp trên Supabase để lưu bản sao." : "Update the file library in Supabase to save copies.")
            : message === "CANVAS_FILE_COPY_PENDING"
              ? (vi ? "Bản sao đang được lưu. Hãy thử lại sau." : "The copy is being saved. Try again shortly.")
              : message === "WORKSPACE_FILE_SIZE"
                ? (vi ? "Tệp vượt giới hạn 40 MB." : "The file exceeds the 40 MB limit.")
                : message === "CANVAS_FILE_FORMAT"
                  ? (vi ? "Định dạng tệp này chưa được hỗ trợ." : "This file format is unsupported.")
                  : shareErrorText(cause, vi),
      );
    } finally {
      request.current = null;
      if (!abort.signal.aborted) setBusy(false);
    }
  };

  const preview = saved ? renderPreview(saved) : children;
  const label = owner ? (vi ? "Lưu vào Tệp của tôi" : "Save to My files") : (vi ? "Đăng nhập để lưu" : "Sign in to save");
  const actionLabel = busy ? (vi ? "Đang lưu…" : "Saving…") : checking ? (vi ? "Đang kiểm tra…" : "Checking…") : label;
  return <div className={`canvas-shared-attachment${preview ? " has-preview" : ""}`}>
    <div className="canvas-shared-attachment-actions">
      {!preview && !error && <p>{download
        ? (vi ? "Lưu một bản sao để mở tài liệu ngay trong Canvas." : "Save a copy to open the document in this canvas.")
        : (vi ? "Tệp chưa có trên đám mây. Hãy nhờ chủ Canvas đồng bộ lại." : "The file is not in cloud storage. Ask the canvas owner to sync it.")}</p>}
      {saved ? <p className="canvas-shared-attachment-saved" role="status"><Check size={14} aria-hidden="true"/>
        {vi ? "Đã lưu trong Tệp của tôi" : "Saved in My files"}</p>
        : <button type="button" className="secondary-button" disabled={busy || checking || !download || (!owner && !onSignIn)}
          aria-label={`${label} ${filename}`} onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); if (owner) void save(); else onSignIn?.(); }}>
          {owner ? <BookmarkPlus size={15} aria-hidden="true"/> : <LogIn size={15} aria-hidden="true"/>}{actionLabel}
        </button>}
      {error && <p role="alert">{error}</p>}
    </div>
    {preview && <div className="canvas-shared-attachment-preview">{preview}</div>}
  </div>;
}

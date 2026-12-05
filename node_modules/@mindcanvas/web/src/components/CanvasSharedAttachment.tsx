import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { downloadWorkspaceBlob } from "../lib/workspaceFiles";
import { WorkspaceShareError, shareErrorText } from "../lib/workspaceSharing";

export type SharedCanvasDownload = { name: string; load: (signal: AbortSignal) => Promise<Blob> };

export default function CanvasSharedAttachment({ download, children }: {
  download: SharedCanvasDownload | null;
  children?: ReactNode;
}) {
  const { language } = useLanguage();
  const vi = language === "vi";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const load = async () => {
    if (!download || request.current) return;
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    setError("");
    try {
      const blob = await download.load(abort.signal);
      if (!abort.signal.aborted) downloadWorkspaceBlob(blob, download.name);
    } catch (cause) {
      if (!abort.signal.aborted) setError(
        cause instanceof WorkspaceShareError && ["SHARE_FILE_MISSING", "ATTACH_MISSING"].includes(cause.code)
          ? (vi ? "Tệp chưa có trên đám mây. Hãy nhờ chủ Canvas đồng bộ lại." : "The file is not in cloud storage. Ask the canvas owner to sync it.")
          : shareErrorText(cause, vi),
      );
    } finally {
      request.current = null;
      if (!abort.signal.aborted) setBusy(false);
    }
  };

  const label = vi ? "Tải xuống" : "Download";
  return <div className={`canvas-shared-attachment${children ? " has-preview" : ""}`}>
    <div className="canvas-shared-attachment-actions">
      {!children && !error && <p>{download
        ? (vi ? "Tải tệp về để mở trên thiết bị của bạn." : "Download the file to open it on your device.")
        : (vi ? "Tệp chưa có trên đám mây. Hãy nhờ chủ Canvas đồng bộ lại." : "The file is not in cloud storage. Ask the canvas owner to sync it.")}</p>}
      <button type="button" className="secondary-button" disabled={busy || !download}
        aria-label={download ? `${label} ${download.name}` : label} onPointerDown={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); void load(); }}>
        <Download size={15} aria-hidden="true"/>{busy ? (vi ? "Đang tải…" : "Downloading…") : label}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
    {children && <div className="canvas-shared-attachment-preview">{children}</div>}
  </div>;
}

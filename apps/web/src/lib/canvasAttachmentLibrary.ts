import { DOCUMENT_MIME_TYPES, documentKindFor, fileToDataUrl, type UploadedDocument } from "./documentStore";
import { WORKSPACE_FILES_CHANGED, addWorkspaceFile, findCanvasAttachmentCopy, readWorkspaceFile, type CanvasAttachmentOrigin, type WorkspaceFile } from "./workspaceFiles";

export type SharedCanvasDownload = { name: string; load: (signal: AbortSignal) => Promise<Blob> };
export type CanvasLibraryDocument = Pick<UploadedDocument, "id" | "name" | "kind" | "mimeType" | "dataUrl">;

async function previewSource(file: WorkspaceFile, blob: Blob, originalName: string): Promise<CanvasLibraryDocument> {
  const kind = documentKindFor(file.name,blob.type) ?? documentKindFor(originalName);
  if (!kind) throw new Error("CANVAS_FILE_FORMAT");
  const mimeType = DOCUMENT_MIME_TYPES[kind];
  return {id:file.id,name:file.name,kind,mimeType,dataUrl:await fileToDataUrl(blob.slice(0,blob.size,mimeType))};
}

export async function openCanvasAttachmentCopy(owner:string, origin:CanvasAttachmentOrigin, originalName:string, signal:AbortSignal) {
  const file = await findCanvasAttachmentCopy(owner,origin,signal);
  if (!file) return null;
  const blob = await readWorkspaceFile(owner,file.id,signal);
  return previewSource(file,blob,originalName);
}

export async function saveCanvasAttachmentCopy(owner:string, origin:CanvasAttachmentOrigin, source:SharedCanvasDownload, signal:AbortSignal):Promise<CanvasLibraryDocument> {
  const existing = await openCanvasAttachmentCopy(owner,origin,source.name,signal);
  if (existing) return existing;
  const blob = await source.load(signal);
  signal.throwIfAborted();
  if (!documentKindFor(source.name,blob.type)) throw new Error("CANVAS_FILE_FORMAT");
  let file: WorkspaceFile;
  try {
    file = await addWorkspaceFile(owner,null,new File([blob],source.name,{type:blob.type}),undefined,origin);
  } catch (cause) {
    if ((cause as { code?: string } | null)?.code !== "23505") throw cause;
    // The unique source key makes a concurrent save reuse the winning copy.
    const copy = await openCanvasAttachmentCopy(owner,origin,source.name,signal);
    if (copy) return copy;
    throw new Error("CANVAS_FILE_COPY_PENDING");
  }
  window.dispatchEvent(new Event(WORKSPACE_FILES_CHANGED));
  return previewSource(file,blob,source.name);
}

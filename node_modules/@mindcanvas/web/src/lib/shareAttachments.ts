import type { BoardState,CanvasEmbed } from "@mindcanvas/shared";
import { readDocument } from "./documentStore";
import { fetchBoard } from "./projectStore";
import { listMissingFolderAttachments,listShareAttachments, shareCanvasAsset, shareDownloadMemberCanvasAttachment, shareOpen, shareUpload, WorkspaceShareError } from "./workspaceSharing";
import { hasCanvasDocumentSource, readCanvasDocumentSource } from "./canvasCloudMedia";
import { downloadOwnedCloudDocument } from "./documentCloud";

export function embeddedCanvasAttachment(snapshot: unknown, embedId: string) {
  const embeds = (snapshot as Partial<BoardState> | null)?.embeds;
  const url = Array.isArray(embeds) && embeds.find(embed => embed?.kind === "document" && embed.id === embedId)?.url;
  return typeof url === "string" && hasCanvasDocumentSource(url) ? url : null;
}

export async function downloadLinkedCanvasSource(token: string, canvasId: string, embedId: string, signal: AbortSignal) {
  const latest = await shareOpen(token, { kind: "canvas", id: canvasId }, signal);
  if (latest.state !== "ok" || latest.kind !== "canvas" || latest.id !== canvasId) throw new WorkspaceShareError("SHARE_FORBIDDEN",404);
  const source = embeddedCanvasAttachment(latest.data.board, embedId);
  if (!source) throw new WorkspaceShareError("SHARE_FILE_MISSING",404);
  const url = await readCanvasDocumentSource(source, digest => shareCanvasAsset(token,canvasId,digest,signal));
  return (await fetch(url,{signal})).blob();
}

export async function downloadMemberCanvasAttachment(canvasId: string, embed: CanvasEmbed, signal: AbortSignal) {
  try { return await shareDownloadMemberCanvasAttachment(canvasId,embed.id,signal); }
  catch (error) {
    // Only an authorized but missing published attachment can use bytes the
    // authenticated Canvas reader already received with the board.
    if (!(error instanceof WorkspaceShareError) || error.code!=="SHARE_FILE_MISSING" ||
        !embed.url.startsWith("data:") || !hasCanvasDocumentSource(embed.url)) throw error;
    return (await fetch(embed.url,{signal})).blob();
  }
}

async function publishAttachment(owner:string,canvas:string,embed:string,name:string,documentId:string|null,url?:string){
  const document=documentId ? await readDocument(owner,documentId) : null;
  let source=document?.dataUrl || url;
  if(!source?.startsWith("data:")&&documentId){
    try { source=(await downloadOwnedCloudDocument(owner,documentId)).dataUrl; }
    catch { /* The owner may need the original device for a local-only file. */ }
  }
  if(!source?.startsWith("data:")) throw new WorkspaceShareError("ATTACH_MISSING",404);
  const bytes=await (await fetch(source)).blob();
  return shareUpload("attach",canvas,bytes,name,{embed});
}
export async function ensureCanvasAttachment(owner:string,board:BoardState,embed:CanvasEmbed){
  const known=await listShareAttachments(board.id);
  const saved=known.find(file=>file.embed===embed.id);
  if(saved)return saved.id;
  const name=embed.fileName||embed.title||"document";
  return (await publishAttachment(owner,board.id,embed.id,name,embed.documentId??null,embed.url)).id;
}
export async function ensureCanvasAttachments(owner:string,board:BoardState){
  const attachments=board.embeds.filter(embed=>embed.kind==="document");
  if(!attachments.length)return;
  const known=await listShareAttachments(board.id);
  for(const embed of attachments){
    if(!known.some(file=>file.embed===embed.id))await publishAttachment(owner,board.id,embed.id,embed.fileName||embed.title||"document",embed.documentId??null,embed.url);
  }
}
export async function ensureFolderAttachments(owner:string,folderId:string){
  const missing=await listMissingFolderAttachments(folderId);
  const boards=new Map<string,BoardState>();
  for(const item of missing){
    const local=item.document ? await readDocument(owner,item.document) : null;
    let url=local?.dataUrl;
    if(!url){
      let board=boards.get(item.canvas);
      if(!board){board=await fetchBoard(owner,item.canvas);boards.set(item.canvas,board);}
      url=board.embeds.find(embed=>embed.id===item.embed)?.url;
    }
    if(!url?.startsWith("data:"))throw new WorkspaceShareError("ATTACH_MISSING",404);
    await publishAttachment(owner,item.canvas,item.embed,item.name,null,url);
  }
}

import type { BoardState } from "@mindcanvas/shared";
import { importBoard } from "../lib/board";
import { demoFile, fetchLandingAsset, readLandingDocument, type LandingContent, type LandingAssetUrls } from "../lib/landingExperience";
import { bundledStudyBoard, sampleFiles } from "../lib/landingDemoContent";
import { fileToDataUrl, type UploadedDocument } from "../lib/documentStore";
import { useLandingResource } from "../hooks/useLandingResource";
import LandingCanvas from "./LandingCanvas";

const sampleRegions = {
  sources: { x: 0, y: 20, width: 626, height: 270 },
  capture: { x: 0, y: 290, width: 630, height: 279 },
  mindmap: { x: 640, y: 80, width: 387, height: 326 },
};
export default function LandingCanvasDemo({ content, urls, visible, neutral, dark }: { content: LandingContent; urls: LandingAssetUrls; visible?: boolean; neutral?: boolean; dark?: boolean }) {
  const asset = content.assets.board;
  const boardUrl = asset ? urls[asset.path] : undefined;
  const key = asset?.path ?? "bundled";
  const result = useLandingResource(key, async signal => {
    if (!asset) {
      const { board, pdf } = await bundledStudyBoard(signal);
      const documents: UploadedDocument[] = pdf ? [{
        id: "study-pdf", owner: "landing", name: sampleFiles[1].name, mimeType: "application/pdf",
        kind: "pdf", dataUrl: await fileToDataUrl(new Blob([pdf], {type:"application/pdf"})), size:pdf.size, folderId:null, updatedAt:"2026-01-01T00:00:00.000Z",
      }] : [];
      return { board, documents };
    }
    const payload = await (await fetchLandingAsset(boardUrl ?? "", signal)).blob();
    const board = await importBoard(new File([payload], asset.name, {type:"application/json"}));
    if (board.a4) throw new Error("Hãy chọn một project canvas vô hạn.");
    const documents = await Promise.all(Object.entries(content.boardFiles).map(([id, file]) => readLandingDocument(file, urls[file.path], id, signal)));
    const docs = new Set(documents.map(doc => doc.id));
    if (board.embeds.some(embed => embed.kind === "document" && embed.documentId && !docs.has(embed.documentId) && !embed.url?.startsWith("data:"))) {
      throw new Error("Project mẫu còn thiếu tài liệu đi kèm.");
    }
    return { board, documents };
  });
  if (result.error) return <div className="landing-surface-loading" role="alert"><p>{result.error}</p><button type="button" onClick={result.retry}>Thử lại</button></div>;
  if (!result.value) return <div className="landing-surface-loading landing-canvas-loading" role="status">Đang mở canvas mẫu…</div>;
  return <LandingCanvas key={key} initialBoard={result.value.board as BoardState} documents={result.value.documents}
    regions={asset ? content.boardViews : sampleRegions} initialView={asset ? undefined : {x:-5,y:14,width:1025,height:470}}
    visible={visible} neutral={neutral} dark={dark}/>;
}

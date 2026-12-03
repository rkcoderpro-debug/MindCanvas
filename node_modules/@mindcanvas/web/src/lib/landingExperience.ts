import { supabase } from "./supabase";
import { documentKindFor, fileToDataUrl, type UploadedDocument } from "./documentStore";
import type { LandingAsset, LandingAssetUrls, LandingContent, LandingSection } from "../../../../packages/shared/src/landingExperience.js";
export * from "../../../../packages/shared/src/landingExperience.js";

export const landingCopy: Record<LandingSection, { label: string; title: string; description: string }> = {
  hero: { label: "MindCanvas · Không gian tự học", title: "Một canvas vô hạn.\nCho cách bạn tự học.", description: "Đặt tài liệu cạnh ý tưởng. Vẽ để hiểu, nối để nhớ, rồi tự kiểm tra điều vừa học." },
  canvas: { label: "Canvas vô hạn", title: "Mở tài liệu. Nối ý tưởng.", description: "Bắt đầu với một buổi tự học mẫu. Kéo tài liệu, phóng to sơ đồ, ghi âm hoặc thêm nhánh của riêng bạn." },
  quiz: { label: "Flashcard & Quiz", title: "Bạn nhớ được gì khi gấp tài liệu lại?", description: "Thử tự trả lời trước khi lật thẻ. Sau đó làm ba câu hỏi tình huống để kiểm tra cách bạn áp dụng." },
  lab: { label: "Lab tương tác", title: "Đổi một điều. Quan sát kết quả.", description: "Bắt đầu với một giả thuyết nhỏ, thử một lượt rồi đổi đúng một yếu tố để xem điều gì xảy ra." },
  takenote: { label: "Tạo Takenote", title: "Từ một yêu cầu đến trang ghi chú.", description: "Mở bản ghi chú mẫu để xem mục lục, ví dụ và một kế hoạch ôn tập có thể áp dụng ngay." },
  exam: { label: "Tạo đề thi", title: "Dành năm phút để tự kiểm tra.", description: "Chọn đáp án trên đề hoặc điền trên phiếu thi. Sau khi nộp, xem điểm và lời giải từng câu." },
  files: { label: "Tệp của tôi", title: "Tìm đúng tệp, mở ngay để đọc.", description: "Lọc theo định dạng, xem tệp nằm ở đâu và thử chỉnh sửa trên bản của bạn." },
  music: { label: "Nhạc tự học", title: "Giữ nhạc khi chuyển sang học.", description: "Thêm danh sách phát rồi điều khiển nhạc bằng Dynamic Island. Cùng một trình phát sẽ đi theo bạn vào Workspace." },
  features: { label: "Khám phá thêm", title: "Thêm công cụ cho buổi học.", description: "Vuốt hoặc dùng mũi tên để xem những gì bạn có thể làm trong MindCanvas." },
  creator: { label: "Người sáng tạo", title: "Lương Công Việt Tiến", description: "Sinh ngày 11/12/2007. Sinh viên năm 2 ngành Kỹ thuật Máy tính, Trường Đại học Công nghệ Thông tin (UIT)." },
  footer: { label: "MindCanvas", title: "Bạn muốn bắt đầu từ chủ đề nào?", description: "Mở Workspace để tạo canvas và đưa tài liệu của bạn vào." },
};

export const defaultTakenotePrompt = "Tạo Takenote về cách tự học một chủ đề mới. Chia thành từng bước từ đặt mục tiêu tới tự kiểm tra, thêm một ví dụ và bảng lịch ôn.";
export const defaultExamPrompt = "Tạo đề 5 câu trong 5 phút về phương pháp tự học. Gồm 3 câu trắc nghiệm, 1 câu đúng sai và 1 câu trả lời ngắn. Thang điểm 10, có lời giải.";
export const defaultLandingPlaylist = "https://music.youtube.com/playlist?list=PLSGUlJ8UXGqI";

export function landingPlaylist(value?: string) {
  const url = value?.trim();
  return !url || url === "https://open.spotify.com/playlist/0vvXsWCC9xrXsKd4FyS8kM" ? defaultLandingPlaylist : url;
}

export const emptyLandingContent = (): LandingContent => ({
  copy: {}, assets: {}, boardFiles: {}, boardViews: {}, files: [], features: [],
  themes: [], takenotePrompt: "", examPrompt: "", playlist: "", facebook: "", zalo: "",
});
export const demoFile = (name: string) => "/landing-demo/" + name;

export function landingExtension(asset: LandingAsset) { return asset.path.split(".").at(-1)?.toLowerCase() ?? ""; }
export function assetMime(asset: LandingAsset) {
  const byExt: Record<string, string> = {
    html: "text/html", pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4",
  };
  return byExt[landingExtension(asset)] ?? "application/octet-stream";
}
export async function fetchLandingAsset(url: string, signal?: AbortSignal) {
  if (!url) throw new Error("Tệp này chưa sẵn sàng.");
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Không mở được tệp mẫu. Hãy thử lại.");
  return response;
}
export async function readLandingDocument(asset: LandingAsset, url: string, id: string, signal?: AbortSignal): Promise<UploadedDocument> {
  const mimeType = assetMime(asset);
  const kind = documentKindFor(asset.path, mimeType);
  if (!kind) throw new Error("Định dạng này chưa có trình xem tài liệu.");
  const blob = await (await fetchLandingAsset(url, signal)).blob();
  const dataUrl = await fileToDataUrl(new Blob([blob], { type: mimeType }));
  return { id, owner: "landing", name: asset.name, mimeType, kind, size: blob.size, dataUrl, folderId: null, updatedAt: "2026-01-01T00:00:00.000Z" };
}

export async function readLandingExperience(signal?: AbortSignal): Promise<{ content: LandingContent; urls: LandingAssetUrls } | null> {
  if (!supabase) return null;
  const query = supabase.from("landing_experience_public").select("content,assets").eq("id", true);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const paths = data.assets as string[];
  if (!paths.length) return { content: data.content, urls: {} };
  const signed = await supabase.storage.from("landing-experience").createSignedUrls(paths, 6 * 60 * 60);
  if (signed.error) throw signed.error;
  return { content: data.content, urls: Object.fromEntries(signed.data.flatMap(row => row.path && row.signedUrl ? [[row.path, row.signedUrl]] : [])) };
}

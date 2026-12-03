import { supabase } from "./supabase";

export const showcases = [
  {slot:"canvas", label:"Canvas vô hạn", title:"Một canvas cho cả buổi học.", description:"Mở tài liệu, đặt các ý tưởng cạnh nhau và kéo rộng không gian khi bạn cần thêm chỗ.", shot:"20–30 giây · Bắt đầu ở toàn cảnh một canvas đã hoàn thiện. Zoom vào một tài liệu, kéo sang vùng ghi chú rồi thu nhỏ để thấy toàn bộ bài học."},
  {slot:"sources", label:"Tài liệu", title:"Đặt nhiều nguồn cạnh nhau", description:"Đưa tài liệu vào cùng một canvas để vừa đối chiếu nội dung vừa ghi chú ngay bên cạnh.", shot:"20–30 giây · Nhập hai tài liệu, sắp xếp cạnh nhau, mở một trang có hình và đối chiếu với trang còn lại."},
  {slot:"capture", label:"Ghi chú đa phương tiện", title:"Chụp lại, vẽ lên và ghi âm", description:"Giữ hình chụp, nét vẽ và lời giải thích bằng giọng nói ngay tại vị trí đang học.", shot:"25–35 giây · Đặt một ảnh chụp đồ thị lên canvas, khoanh điểm quan trọng, ghi âm một lời giải thích ngắn rồi phát lại."},
  {slot:"mindmap", label:"Mind map", title:"Nối các ý thành sơ đồ", description:"Từ một chủ đề trung tâm, mở rộng từng nhánh rồi thu nhỏ để nhìn lại mối liên hệ giữa các ý.", shot:"15–25 giây · Tạo nút trung tâm, thêm hai nhánh có tên, di chuyển một nhánh và zoom ra toàn sơ đồ."},
  {slot:"quiz", label:"Quiz & Flashcard", title:"Tự kiểm tra điều vừa học", description:"Lật thẻ để nhớ lại một khái niệm, rồi làm một câu quiz và đối chiếu với lời giải.", shot:"20–30 giây · Lật một thẻ, chuyển sang quiz cùng chủ đề, chọn câu trả lời và hiện giải thích."},
  {slot:"lab", label:"Lab tương tác", title:"Thử một giả thuyết trong Lab", description:"Thay đổi một tham số và quan sát kết quả để hiểu rõ hơn bài học.", shot:"15–25 giây · Mở Lab có sẵn, thay đổi một tham số, dừng vài giây ở hai trạng thái để người xem thấy sự khác biệt."}
] as const;
export type Showcase = {slot:string; title:string; description:string; media_path:string|null};
export type PublishedLandingLab = { title: string; html: string };

export async function readLandingLab(signal?: AbortSignal): Promise<PublishedLandingLab | null> {
  if (!supabase) return null;
  const query = supabase.from("landing_public_lab").select("title,html").eq("id", true);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) throw error;
  return data;
}
export async function readShowcases(): Promise<Showcase[]> {
  if (!supabase) return [];
  const {data,error} = await supabase.from("landing_showcases").select("slot,title,description,media_path");
  if(error) throw error;
  return data ?? [];
}
export function videoUrl(path?: string | null) {
  return path && supabase ? supabase.storage.from("landing-showcases").getPublicUrl(path).data.publicUrl : undefined;
}

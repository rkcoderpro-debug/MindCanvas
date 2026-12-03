import { connect, blankBoard } from "./board";
import { demoFile, fetchLandingAsset, landingExtension } from "./landingExperience";
import { parseQuizImport } from "./quiz";
import { parseOnlineExam, onlineTotalPoints, type OnlineExam, type OnlineQuestion } from "./examOnline";
import type { LandingFile } from "./landingExperience";

export type DemoCard = { id: string; front: string; back: string };
export const selfStudyCards: DemoCard[] = [
  ["Mục tiêu tự học tốt giúp bạn làm gì?", "Biết mình cần làm được điều gì và có thể tự kiểm tra sau buổi học."],
  ["Sau khi đọc xong, làm sao biết mình thực sự nhớ?", "Gấp tài liệu, tự trả lời hoặc viết ra ý chính rồi mở nguồn để đối chiếu."],
  ["Khi tự giải thích một khái niệm, nên làm gì?", "Dùng lời của mình, thêm một ví dụ và đánh dấu chỗ chưa giải thích được."],
  ["Một nhánh mindmap nên thể hiện điều gì?", "Một ý và mối liên hệ của nó với chủ đề hoặc với ý khác."],
  ["Khi trả lời sai, nên ôn phần nào?", "Tìm ý còn thiếu hoặc bước suy luận sai, đọc lại đúng chỗ rồi thử lại bằng ví dụ khác."],
  ["Khi lập lịch ôn, nên ưu tiên thẻ nào?", "Những thẻ đã quên hoặc chưa giải thích được. Quay lại sau một khoảng nghỉ."],
].map(([front, back], index) => ({ id: "study-" + index, front, back }));

export const selfStudyQuiz = parseQuizImport(JSON.stringify({
  title: "Bạn sẽ tự học thế nào?",
  questions: [
    { prompt: "Bạn vừa đọc xong một mục. Cách nào kiểm tra xem mình thật sự nhớ?", options: ["Đọc lại đoạn đầu hai lần", "Gấp tài liệu, nói lại ý chính rồi đối chiếu", "Sao chép từng dòng vào vở", "Chỉ đánh dấu dòng in đậm"], correctIndex: 1, explanation: "Tự trả lời trước khi xem nguồn giúp thấy phần nào bạn nhớ và phần nào còn thiếu." },
    { prompt: "Bạn muốn học cách đọc đồ thị. Đâu là mục tiêu có thể kiểm tra?", options: ["Học thật kỹ", "Xem hết chương", "Đọc được biên độ và chu kì trên một đồ thị mẫu", "Gạch chân mọi công thức"], correctIndex: 2, explanation: "Có thể kiểm tra mục tiêu bằng một đồ thị mới và yêu cầu chỉ ra hai đại lượng." },
    { prompt: "Bạn làm sai vì nhầm độ cao với khoảng cách theo thời gian. Bước ôn tốt nhất là gì?", options: ["Đọc lại đúng chỗ còn nhầm rồi thử đồ thị khác", "Bỏ qua lỗi khi đã xem đáp án", "Dừng ở việc chép kết quả đúng", "Đổi sang chủ đề khác"], correctIndex: 0, explanation: "Sửa đúng chỗ sai và thử ví dụ khác giúp kiểm tra bạn đã hiểu cách áp dụng hay chưa." },
  ],
})).questions;

const base = { points: 2, options: [], correctIndex: null, answer: "", acceptedAnswers: [], caseSensitive: false, blanks: [], numeric: null, rubric: [], references: [] } satisfies Partial<OnlineQuestion>;
function choice(id: string, prompt: string, options: string[], correctIndex: number, explanation: string, visuals?: OnlineQuestion["visuals"]): OnlineQuestion {
  return { ...base, id, type: "mcq", section: "I. Trắc nghiệm", prompt, options, correctIndex, explanation, answer: options[correctIndex], visuals };
}
export const selfStudyExam: OnlineExam = {
  id: "landing-self-study", revision: "v1", schemaVersion: 2, totalPoints: 10,
  title: "Tự học trong 5 phút", durationMinutes: 5, createdAt: "2026-01-01T00:00:00.000Z", sources: [], warnings: [],
  description: "Thử áp dụng các phương pháp trong canvas. Có thể chuyển giữa đề và phiếu trả lời trước khi nộp.",
  questions: [
    choice("landing-e1", "Mục tiêu nào giúp bạn tự kiểm tra kết quả buổi học?", ["Đọc hết trang", "Giải thích hai khái niệm bằng một ví dụ mới", "Chép đầy một trang", "Học lâu hơn hôm qua"], 1, "Bạn có thể kiểm tra xem mình giải thích được cả hai khái niệm và có ví dụ đúng hay không."),
    choice("landing-e2", "Dựa vào bảng, việc nào được dự định vào ngày hôm sau?", ["Đọc chủ đề khác", "Chép lại mục lục", "Xem lại các flashcard chưa nhớ", "Tạo thêm bảng"], 2, "Hàng thứ hai dành cho việc tự trả lời những thẻ chưa nhớ.", [{ kind:"table", caption:"Lịch ôn mẫu", headers:["Khi nào","Việc làm"], rows:[["Cuối buổi","Tự nhớ ba ý chính"],["Ngày hôm sau","Xem lại các flashcard chưa nhớ"],["Sau vài ngày","Giải lại câu sai"]] }]),
    choice("landing-e3", "Trong Lab, để biết điều gì làm kết quả thay đổi, bạn nên thử thế nào?", ["Đổi từng yếu tố và quan sát", "Đổi tất cả một lượt", "Giữ nguyên mọi thứ rồi đoán", "Chỉ so màu đồ thị"], 0, "Giữ các yếu tố khác ổn định giúp đối chiếu sự thay đổi với yếu tố vừa chỉnh."),
    { ...base, id:"landing-e4", type:"truefalse", section:"II. Đúng hoặc sai", prompt:"Xét từng nhận định về cách tự ôn.", explanation:"Tự nhớ lại, giải thích và ưu tiên ý khó là ba cách kiểm tra phần mình thực sự hiểu.", trueFalse:{ scoreByCorrect:[0,.5,1,1.5,2], parts:[
      { id:"a", prompt:"Bạn nên thử trả lời trước khi lật thẻ.", correct:true, explanation:"Trả lời trước giúp thấy điều mình tự nhớ được." },
      { id:"b", prompt:"Chép nguyên câu chứng minh bạn đã hiểu.", correct:false, explanation:"Bạn có thể chép chính xác mà chưa giải thích được ý chính." },
      { id:"c", prompt:"Có thể dùng một ví dụ mới để tự kiểm tra cách áp dụng.", correct:true, explanation:"Ví dụ mới cho thấy bạn có thể chuyển kiến thức sang tình huống khác." },
      { id:"d", prompt:"Khi còn quên một thẻ, nên bỏ nó khỏi lượt ôn sau.", correct:false, explanation:"Thẻ chưa nhớ là nội dung nên ưu tiên quay lại." },
    ] } },
    { ...base, id:"landing-e5", type:"short", section:"III. Trả lời ngắn", prompt:"Điền từ còn thiếu: Sau khi tự trả lời, hãy mở nguồn để đối ______. (Một từ.)", answer:"chiếu", acceptedAnswers:["chiếu","chieu"], explanation:"Đối chiếu câu trả lời với nguồn giúp nhận ra ý còn thiếu hoặc chưa chính xác." },
  ],
};

export function parseLandingCards(raw: string): DemoCard[] {
  const value = JSON.parse(raw.replace(/^\uFEFF/, ""));
  const cards: unknown = Array.isArray(value) ? value : value?.cards;
  if (!Array.isArray(cards) || !cards.length || cards.length > 60) throw new Error("Bộ thẻ cần từ 1 đến 60 flashcard.");
  return cards.map((card, index) => {
    if (typeof card?.front !== "string" || typeof card?.back !== "string" || !card.front.trim() || !card.back.trim() || card.front.length > 3000 || card.back.length > 5000) {
      throw new Error("Kiểm tra mặt trước và mặt sau của thẻ " + (index + 1) + ".");
    }
    return { id: "card-" + index, front: card.front.trim(), back: card.back.trim() };
  });
}

export function parseLandingExam(raw: string, revision: string): OnlineExam {
  const result = parseOnlineExam(raw.replace(/^\uFEFF/, ""), [], 40);
  if (result.reviewIssues?.length || result.questions.some(q => q.type === "essay" || q.type === "short" && !q.acceptedAnswers.length)) {
    throw new Error("Đề dùng thử cần đáp án tự chấm cho tất cả câu và không có cảnh báo điểm.");
  }
  if (result.durationMinutes !== 5 || onlineTotalPoints(result) !== 10) throw new Error("Đề dùng thử cần thời gian 5 phút và tổng 10 điểm.");
  return { ...result, id:"landing-self-study", revision, createdAt:"2026-01-01T00:00:00.000Z", sources:result.sources ?? [] };
}

export const sampleFiles: LandingFile[] = [
  { id: "study-note", name: "MindCanvas_Hoc_Cach_Tu_Hoc.html", path: "MindCanvas_Hoc_Cach_Tu_Hoc.html", folders: ["Phương pháp tự học"] },
  { id: "study-pdf", name: "MindCanvas_Ban_Do_Tu_Hoc.pdf", path: "MindCanvas_Ban_Do_Tu_Hoc.pdf", folders: [] },
  { id: "study-word", name: "MindCanvas_Ghi_Chu.docx", path: "MindCanvas_Ghi_Chu.docx", folders: ["Phương pháp tự học","Ghi chú"] },
  { id: "study-plan", name: "MindCanvas_Lich_On.xlsx", path: "MindCanvas_Lich_On.xlsx", folders: ["Phương pháp tự học","Ôn tập","Lịch học"] },
  { id: "study-slides", name: "MindCanvas_Cac_Buoc_Tu_Hoc.pptx", path: "MindCanvas_Cac_Buoc_Tu_Hoc.pptx", folders: ["Phương pháp tự học"] },
  { id: "study-image", name: "MindCanvas_So_Do_Tu_Hoc.png", path: "MindCanvas_So_Do_Tu_Hoc.png", folders: ["Phương pháp tự học","Ghi chú"] },
];

export async function bundledStudyBoard(signal?: AbortSignal) {
  const board = blankBoard("Học cách tự học");
  const content = (title: string, text: string, x: number, y: number, width: number) =>
    ({ id: title, x, y, width, height: 240, kind: "document" as const, title, fileName: title + ".html", mimeType: "text/html",
      url: "data:text/html;charset=utf-8," + encodeURIComponent('<body style="margin:0;padding:17px;color:#192822;font:16px/1.55 system-ui;background:#fff"><strong style="color:#275b43">PHƯƠNG PHÁP TỰ HỌC</strong><h2>' + title + '</h2><p>' + text + '</p><details><summary>Thử áp dụng</summary><p>Chọn một bài đang học. Gấp tài liệu rồi giải thích ý chính và đưa một ví dụ mới.</p></details></body>') });
  board.embeds = [
    content("Học có mục tiêu", "Hôm nay mình muốn đọc được biên độ và chu kì trên một đồ thị. Mình sẽ dùng một ví dụ mới để tự kiểm tra.", 10, 35, 300),
    {id:"map-pdf", kind:"document", documentId:"study-pdf", url:"", title:"Bản đồ tự học", fileName:sampleFiles[1].name, mimeType:"application/pdf", x:330,y:35,width:290,height:240},
    content("Tự nhớ rồi đối chiếu", "Tự trả lời trước khi nhìn đáp án. Ghi lại chỗ còn vướng và đặt lịch quay lại.", 10, 315, 300),
  ];
  board.media = [
    {id:"study-image",kind:"image",name:"Quy trình tự học",x:334,y:314,width:284,height:159,src:demoFile("MindCanvas_So_Do_Tu_Hoc.png"),mimeType:"image/png"},
    {id:"study-audio",kind:"audio",name:"Âm báo kết thúc lượt học",x:334,y:495,width:284,height:56,src:demoFile("MindCanvas_Am_Bao.wav"),mimeType:"audio/wav"},
  ];
  board.nodes = [
    {id:"root-study",label:"Học cách tự học",x:668,y:210,width:154,height:58,color:"#c9efda"},
    {id:"map-goal",parentId:"root-study",label:"Đặt mục tiêu",x:855,y:104,width:150,height:58,color:"#e7ebff"},
    {id:"map-recall",parentId:"root-study",label:"Tự nhớ lại",x:855,y:216,width:150,height:58,color:"#f5edb5"},
    {id:"map-review",parentId:"root-study",label:"Lên lịch ôn",x:855,y:328,width:150,height:58,color:"#d3efe6"},
  ];
  const connected = board.nodes.slice(1).reduce((next, node) => connect(next, "root-study", node.id, "branch"), board);
  const pdf = await fetchLandingAsset(demoFile(sampleFiles[1].path), signal).then(response => response.blob()).catch(() => null);
  return { board: connected, pdf };
}

export function demoAssetKind(path: string) {
  const ext = landingExtension({path, name:path});
  return /^(png|jpe?g|webp)$/.test(ext) ? "image" : /^(mp4|webm)$/.test(ext) ? "video" : /^(mp3|wav|m4a)$/.test(ext) ? "audio" : ext.toUpperCase();
}

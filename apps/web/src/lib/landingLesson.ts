import type { BoardState, CanvasEmbed } from "@mindcanvas/shared";
import { blankBoard, connect } from "./board";

const wave = Array.from({ length: 161 }, (_, i) => {
  const x = 42 + i * 2.63;
  const y = 110 - 53 * Math.cos(i * Math.PI / 40);
  return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
}).join(" ");

const graph = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 490 226">
  <rect width="490" height="226" rx="12" fill="#fff"/>
  <path d="M42 36v140m0-66h422M42 57h422M42 163h422M253 37v139" fill="none" stroke="#b9cbd1" stroke-dasharray="5 5"/>
  <path d="${wave}" fill="none" stroke="#087a6d" stroke-width="4"/>
  <circle cx="42" cy="57" r="5" fill="#087a6d"/><circle cx="253" cy="57" r="5" fill="#087a6d"/>
  <g font-family="sans-serif" font-size="16" fill="#163842"><text x="12" y="26">x (cm)</text><text x="9" y="62">4</text><text x="12" y="114">0</text><text x="5" y="168">−4</text><text x="245" y="198">2</text><text x="451" y="198">t (s)</text></g>
</svg>`;
const doc = (id: string, title: string, body: string, x: number): CanvasEmbed => ({
  id, title, x, y: 10, width: 310, height: 264, kind: "document", mimeType: "text/html", fileName: title + ".html",
  url: "data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><html lang="vi"><meta charset="utf-8"><body style="margin:0;padding:20px;font:16px/1.5 system-ui;color:#173841;background:#fff">
    <small style="color:#087a6d;font-weight:bold">VẬT LÍ 11</small><h2 style="font-size:21px;margin:5px 0">${title}</h2>${body}</body></html>`),
});
export const demoRegions = {
  canvas: { x: 0, y: 0, width: 990, height: 530 },
  sources: { x: 0, y: 0, width: 652, height: 282 },
  capture: { x: 0, y: 291, width: 650, height: 228 },
  mindmap: { x: 667, y: 46, width: 320, height: 275 },
};
export type DemoRegion = keyof typeof demoRegions;

export function makeLandingBoard(): BoardState {
  const board = blankBoard("Dao động điều hòa");
  board.viewport = { x: 22, y: 74, scale: 0.8 };
  board.embeds = [
    doc("intro-lesson", "Dao động điều hòa",
      "<p><b>Li độ</b> là vị trí có dấu so với vị trí cân bằng.</p><p><b>Biên độ A</b> là độ lớn cực đại của li độ.</p>", 10),
    doc("intro-example", "Đọc đồ thị",
      "<p>Đồ thị bên dưới cho thấy vật từ 4 cm trở về 4 cm sau 2 giây, theo một chu kì.</p><p><b>A = 4 cm</b><br><b>T = 2 s</b></p>", 332),
  ];
  board.media = [{id:"intro-graph", kind:"image", name:"Đồ thị li độ theo thời gian", x:10, y:295, width:487, height:225,
    src:"data:image/svg+xml;charset=utf-8," + encodeURIComponent(graph), mimeType:"image/svg+xml"}];
  board.nodes = [
    {id:"demo-root", label:"Dao động", x:670, y:113, width:133, height:59, color:"#b5edd9"},
    {id:"demo-amplitude", label:"Biên độ", parentId:"demo-root", x:841, y:68, width:133, height:59, color:"#d9e9ff"},
    {id:"demo-period", label:"Chu kì", parentId:"demo-root", x:841, y:161, width:133, height:59, color:"#f7e6b5"},
  ];
  return connect(connect(board, "demo-root", "demo-amplitude", "branch"), "demo-root", "demo-period", "branch");
}

export const lessonCards = [
  {id:"amplitude", front:"Biên độ A cho biết điều gì?", back:"Độ lớn cực đại của li độ so với vị trí cân bằng. Trên đồ thị mẫu, A = 4 cm."},
  {id:"period", front:"Em đọc chu kì từ đồ thị như thế nào?", back:"Đo khoảng thời gian để dao động lặp lại. Hai đỉnh liên tiếp trên đồ thị cách nhau 2 giây."},
  {id:"frequency", front:"Nếu T = 2 s thì tần số bằng bao nhiêu?", back:"f = 1/T = 0,5 Hz. Vật thực hiện nửa dao động toàn phần trong một giây."},
];

export const lessonQuestions = [
  {id:"q-amplitude", prompt:"Li độ của vật thay đổi từ −4 cm đến 4 cm. Biên độ bằng bao nhiêu?", options:["2 cm","4 cm","8 cm","−4 cm"], correctIndex:1, explanation:"Biên độ là li độ có độ lớn lớn nhất. Khoảng cách từ cực tiểu đến cực đại là hai lần biên độ."},
  {id:"q-period", prompt:"Hai đỉnh liên tiếp của đồ thị ở t = 0 s và t = 2 s. Chu kì bằng bao nhiêu?", options:["1 s","4 s","2 s","0,5 s"], correctIndex:2, explanation:"Hai đỉnh liên tiếp cách nhau đúng một chu kì, nên T = 2 s."},
  {id:"q-frequency", prompt:"Nếu tăng chu kì từ 2 s lên 4 s thì tần số mới là bao nhiêu?", options:["0,25 Hz","0,5 Hz","2 Hz","4 Hz"], correctIndex:0, explanation:"Tần số là nghịch đảo của chu kì. Với T = 4 s, f = 1/4 = 0,25 Hz. Hãy thử với thanh Chu kì trong Lab."},
];

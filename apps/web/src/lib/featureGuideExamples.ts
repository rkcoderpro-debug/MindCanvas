const questions = [
  ["Hai cộng ba bằng bao nhiêu?", ["5", "4", "6", "7"], "Hai cộng ba bằng năm."],
  ["Số nào là số chẵn?", ["8", "7", "9", "11"], "Tám chia hết cho hai."],
  ["Một chục có bao nhiêu đơn vị?", ["10", "12", "1", "100"], "Một chục bằng mười đơn vị."],
] as const;

export const quizGuideExample = JSON.stringify({
  title: "Quiz thực hành · Số học", format: "mindcanvas-quiz", version: 1,
  questions: questions.map(([prompt, options, explanation], index) => ({
    id: `sample-${index + 1}`, prompt, options, correctIndex: 0, explanation,
  })),
}, null, 2);

export const flashcardGuideExample = JSON.stringify({
  title: "Bộ thẻ thực hành · Số học",
  cards: questions.map(([front, [back]]) => ({ front, back })),
}, null, 2);

export const takenoteGuideMarkdown = "# Takenote thực hành · Số học\n\n## Phép cộng\n\nPhép cộng gộp các số hạng thành một tổng. Ví dụ, 2 + 3 = 5.\n\n## Ghi nhớ\n\nSố chẵn chia hết cho 2.";
export const takenoteGuideHtml = "<!doctype html><html lang=\"vi\"><head><meta charset=\"utf-8\"><title>Takenote thực hành</title></head><body><h1>Phép cộng</h1><p>Phép cộng gộp các số hạng thành một tổng.</p><details><summary>Xem ví dụ</summary><p>2 + 3 = 5.</p></details></body></html>";

import { describe, expect, it } from "vitest";
import { appendOnlineQuestionImage, gradeOnlineQuestion, parseOnlineExam, type OnlineType } from "./examOnline";
import { checkExamTemplate, createTemplateAnalysisPrompt, examTemplateQuestionCount, parseExamTemplate, type ExamTemplateSlot } from "./examTemplate";
import { createStudioPrompt, emptyStudioConfig } from "./examStudioPrompt";

const wave = { kind: "wave", caption: "Dạng sóng tại thời điểm khảo sát", alt: "Đồ thị li độ theo vị trí với các điểm A–E", xLabel: "x", yLabel: "u",
  cycles: 2, phase: 0, markers: [{ x: .125, label: "A" }, { x: .25, label: "B" }, { x: .375, label: "C" }, { x: .46, label: "D" }, { x: .70, label: "E" }] };

function section(id: number, title: string, type: OnlineType, scores: number[], extras: Partial<ExamTemplateSlot> = {}) {
  return { title, questions: scores.map((points, index): ExamTemplateSlot => ({
    id: `p${id}-q${index + 1}`, number: String(index + 1), points, skill: "Dao động và sóng", visualKinds: [], type, ...extras,
  })) };
}
function example(school: "Duy Tan" | "Bac Ninh") {
  const duyTan = school === "Duy Tan";
  const short = section(3, "Phần III. Trả lời ngắn", "numeric", Array(duyTan ? 4 : 2).fill(duyTan ? .5 : .25));
  if (duyTan) Object.assign(short.questions[0], { type: "short", responseFormat: "digitCode", visualKinds: ["wave"], figurePages: [3], skill: "Suy luận chiều chuyển động theo đồ thị sóng" });
  return {
    schemaVersion: 1, sourceTitle: school, examCode: duyTan ? "111" : "", variant: duyTan ? "KHTN" : "", pages: duyTan ? "1–4" : "1–3", keyPages: duyTan ? "8–9" : "",
    durationMinutes: 45, totalPoints: 10, markingSource: "source", notes: [],
    sections: [
      section(1, "Phần I. Trắc nghiệm", "mcq", Array(duyTan ? 12 : 18).fill(.25)),
      section(2, "Phần II. Đúng/Sai", "truefalse", [1, 1], { statementCount: 4, scoreByCorrect: duyTan ? [0, .1, .25, .5, 1] : [0, .25, .5, .75, 1] }),
      short,
      section(4, "Phần IV. Tự luận", "essay", duyTan ? [1.5, 1.5] : [1, 2]),
    ],
  };
}

function completeJson(plan: ReturnType<typeof parseExamTemplate>) {
  return { schemaVersion: 2, title: "Practice", description: "", totalPoints: plan.totalPoints, durationMinutes: plan.durationMinutes,
    questions: plan.sections.flatMap(section => section.questions.map(slot => ({
      id: slot.id, type: slot.type, section: section.title, number: slot.number, responseFormat: slot.responseFormat, points: slot.points,
      prompt: `Câu hỏi thử ${slot.id}`, answer: slot.type === "mcq" ? "A" : "135", explanation: "Lời giải",
      ...(slot.type === "mcq" ? { correctIndex: 0, options: ["A", "B", "C", "D"] } : {}),
      ...(slot.responseFormat ? { acceptedAnswers: ["135"], visuals: [wave] } : {}),
      ...(slot.type === "numeric" ? { numeric: { value: 135, units: [] } } : {}),
      ...(slot.type === "essay" ? { rubric: [{ criterion: "Lập luận", points: slot.points }] } : {}),
      ...(slot.type === "truefalse" ? { trueFalse: {
        scoreByCorrect: slot.scoreByCorrect,
        parts: Array.from({ length: slot.statementCount! }, (_, index) => ({ id: `y${index}`, prompt: `Ý số ${index + 1}`, correct: false, explanation: "Phân tích" })),
      } } : {}),
    }))),
  };
}

describe("exam blueprints from sample papers", () => {
  it.each([["Duy Tan", 20], ["Bac Ninh", 24]] as const)("keeps the %s blueprint at %i questions and 10 points", (source, count) => {
    const plan = parseExamTemplate(JSON.stringify(example(source)), 50);
    expect(examTemplateQuestionCount(plan)).toBe(count);
    expect(plan.totalPoints).toBe(10);
    const completed = parseOnlineExam(JSON.stringify(completeJson(plan)), [], 50);
    expect(() => checkExamTemplate(completed, plan)).not.toThrow();
    expect(() => checkExamTemplate({ ...completed, questions: completed.questions.slice(0, 10) }, plan)).toThrow(`cần ${count} câu`);
    const correctIDs = completed.questions.find(q => q.type === "truefalse")!;
    expect(gradeOnlineQuestion(correctIDs, { statements: { y0: false } }).score).toBe(source === "Duy Tan" ? .1 : .25);
  });

  it("requires the labeled wave and exact input format on the cross-page Duy Tan slot", () => {
    const plan = parseExamTemplate(JSON.stringify(example("Duy Tan")), 50);
    const complete = completeJson(plan);
    const slot = complete.questions[14];
    delete slot.visuals;
    delete slot.responseFormat;
    const draft = parseOnlineExam(JSON.stringify(complete), [], 50);
    expect(() => checkExamTemplate(draft, plan)).toThrow(/Phần III.*Câu 1.*sai kiểu nhập.*thiếu minh họa/);
    slot.visuals = [wave]; slot.responseFormat = "digitCode";
    const restored = parseOnlineExam(JSON.stringify(complete), [], 50);
    expect(gradeOnlineQuestion(restored.questions[14], { text: "135" }).score).toBe(.5);
    expect(gradeOnlineQuestion(restored.questions[14], { text: "1.35e2" }).score).toBe(0);
    slot.visuals = [{ ...wave, markers: [{ x: .5, label: "A" }, { x: .5, label: "B" }] }];
    expect(() => parseOnlineExam(JSON.stringify(complete), [], 50)).toThrow(/đồ thị sóng bị trùng/);
  });

  it("matches both the variant and exact approved slots when preparing prompts", () => {
    const plan = parseExamTemplate(JSON.stringify(example("Duy Tan")), 50);
    expect(createTemplateAnalysisPrompt("Mẫu.pdf", "Mã 111 bộ KHTN · trang 1–4", 50)).toContain("Mã 111 bộ KHTN · trang 1–4");
    const config = { ...emptyStudioConfig(), output: "online" as const, sourceMode: "similar" as const, questionCount: 10 };
    expect(() => createStudioPrompt(config, [], 50)).toThrow("Xác nhận ma trận");
    const prompt = createStudioPrompt({ ...config, template: plan }, [], 50).prompt;
    expect(prompt).toContain('"responseFormat":"digitCode"');
    expect(prompt).toContain('"scoreByCorrect":[0,0.1,0.25,0.5,1]');
    expect(prompt).toContain('"id":"p4-q2"');
    expect(prompt).not.toContain('"questionCount":10');
  });

  it("embeds a teacher-provided image only in the selected question", () => {
    const plan = parseExamTemplate(JSON.stringify(example("Duy Tan")), 50);
    const complete = completeJson(plan);
    const photo = { kind: "image" as const, caption: "Bố trí", alt: "Bố trí hai nguồn", dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
    const amended = appendOnlineQuestionImage(JSON.stringify(complete), "p1-q2", photo);
    const exam = parseOnlineExam(amended, [], 50);
    expect(exam.questions[1].visuals).toEqual([photo]);
    expect(exam.questions[0].visuals ?? []).toEqual([]);
    expect(() => appendOnlineQuestionImage(JSON.stringify(complete), "not-in-exam", photo)).toThrow("JSON chưa có mã câu này");
  });
});

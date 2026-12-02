import { describe, expect, it } from "vitest";
import { gradeOnlineQuestion, normalizeAnswer, onlineAttemptResult, parseOnlineExam, validateOnlineExam, type OnlineAttempt } from "./examOnline";
import { checkOnlineExamPreferences, emptyStudioConfig, createStudioPrompt } from "./examStudioPrompt";
import { generatedFileStem } from "./generatedFileName";
import { studioExam, studioRawExam, studioSource } from "./examStudioTestData";
describe("interactive exam model and scoring", () => {
  it("accepts all five types and source citations without a text extraction", () => { expect(parseOnlineExam(JSON.stringify(studioRawExam()), [studioSource()], 50).questions.map(q => q.type)).toEqual(["mcq", "blank", "numeric", "short", "essay"]); });
  it.each(["json", "version", "limit", "options", "correct", "duplicate", "blank", "unknownblank", "numeric", "unit", "rubric", "source", "reserved"])("rejects %s errors", issue => {
    const raw: any = studioRawExam();
    if (issue === "json") { expect(() => parseOnlineExam("{broken", [], 50)).toThrow(/JSON/); return; }
    if (issue === "version") raw.schemaVersion = 2;
    if (issue === "limit") { expect(() => validateOnlineExam(raw, [studioSource()], 4)).toThrow(); return; }
    if (issue === "options") raw.questions[0].options.push("Extra");
    if (issue === "correct") raw.questions[0].answer = "Iron";
    if (issue === "duplicate") raw.questions[1].prompt = raw.questions[0].prompt;
    if (issue === "blank") raw.questions[1].blanks[0].acceptedAnswers = [];
    if (issue === "unknownblank") raw.questions[1].prompt += " {{missing}}";
    if (issue === "numeric") raw.questions[2].numeric.relativeTolerance = 2;
    if (issue === "unit") raw.questions[2].numeric.units = [];
    if (issue === "rubric") raw.questions[4].rubric[0].points = 3;
    if (issue === "source") raw.questions[0].references[0].fileId = "missing";
    if (issue === "reserved") raw.questions[1].blanks[0].id = "__proto__";
    expect(() => validateOnlineExam(raw, [studioSource()])).toThrow();
  });
  it("reports the erroneous question and retains the raw JSON", () => { const raw = studioRawExam(); raw.questions[0].options!.pop(); const text = JSON.stringify(raw); expect(() => parseOnlineExam(text, [studioSource()], 50)).toThrow(/Câu 1/); expect(JSON.stringify(raw)).toBe(text); });
  it("grades MCQ and unanswered questions", () => { const q = studioExam().questions[0]; expect(gradeOnlineQuestion(q, { choice: 0 }).score).toBe(1); expect(gradeOnlineQuestion(q, { choice: 1 }).score).toBe(0); expect(gradeOnlineQuestion(q).score).toBe(0); });
  it("supports accepted variants, Unicode and partial blank credit", () => {
    const q = studioExam().questions[1]; expect(gradeOnlineQuestion(q, { blanks: { state: "  SOLID  state ", next: "LIQUID" } }).score).toBe(2);
    expect(gradeOnlineQuestion(q, { blanks: { state: "solid", next: "gas" } }).score).toBe(1); expect(normalizeAnswer("ＡＢＣ")).toBe("abc");
    q.blanks[0].caseSensitive = true; expect(gradeOnlineQuestion(q, { blanks: { state: "SOLID" } }).score).toBe(0);
  });
  it.each([ ["2,50", "m/s", 2], ["2.51", "m/s", 2], ["2.52", "m/s", 0], ["2.5e0", "m s^-1", 2], ["2.5", "M/S", 0], ["2.5", "", 0], ["", "m/s", 0], ["5/2", "m/s", 0], ["Infinity", "m/s", 0] ])("grades numeric %s %s accurately", (text, unit, score) => { expect(gradeOnlineQuestion(studioExam().questions[2], { text: String(text), unit: String(unit) }).score).toBe(score); });
  it("applies relative tolerances without treating tiny numbers as zero", () => { const q = studioExam().questions[2]; q.numeric = { value: 100, absoluteTolerance: 0, relativeTolerance: .01, units: [], unitRequired: false }; expect(gradeOnlineQuestion(q, { text: "101" }).score).toBe(2); expect(gradeOnlineQuestion(q, { text: "101.01" }).score).toBe(0); q.numeric.value = 1e-20; q.numeric.relativeTolerance = 0; expect(gradeOnlineQuestion(q, { text: "0" }).score).toBe(0); });
  it("defers essay and subjective short scoring until a valid self score", () => { const q = studioExam().questions[4]; expect(gradeOnlineQuestion(q, { text: "an essay" }).pending).toBe(true); expect(gradeOnlineQuestion(q, {}, 3)).toMatchObject({ manual: true, pending: false, score: 3 }); expect(gradeOnlineQuestion(q, {}, 5).pending).toBe(true); });
  it("keeps pending manual scores separate from automatic and total results", () => { const exam = studioExam(), attempt: OnlineAttempt = { examId: exam.id, revision: exam.revision, startedAt: 1, endsAt: null, submittedAt: 2, responses: { "mcq-1": { choice: 0 }, "short-1": { text: "SOLID STATE" } }, selfScores: {} }; expect(onlineAttemptResult(exam, attempt)).toMatchObject({ score: 2, total: 10, pending: 1, autoScore: 2, autoTotal: 6 }); attempt.selfScores["essay-1"] = 4; expect(onlineAttemptResult(exam, attempt)).toMatchObject({ score: 6, pending: 0 }); });
});

it("validates a 16 + 3 + 3 exam with exact points and rejects a different partial-credit band", () => {
  const sample = studioRawExam();
  const parts = [true, true, false, false].map((correct, index) => ({
    id: String.fromCharCode(97 + index), prompt: `Mệnh đề ${index + 1}`, correct, explanation: `Giải thích ${index + 1}`,
  }));
  const settings = {
    ...emptyStudioConfig(), output: "online" as const, sourceMode: "recreate" as const,
    questionCount: 22, totalPoints: 10, durationMinutes: 45, types: ["mcq", "truefalse", "essay"] as ("mcq" | "truefalse" | "essay")[],
    bands: [
      { type: "mcq" as const, count: 16, points: 0.25 },
      { type: "truefalse" as const, count: 3, points: 1, statementCount: 4, scoreByCorrect: "0; 0,25; 0,50; 0,75; 1" },
      { type: "essay" as const, count: 3, points: 1 },
    ],
  };
  const raw = { ...sample, schemaVersion: 2, totalPoints: 10, durationMinutes: 45, questions: [
    ...Array.from({ length: 16 }, (_, i) => ({ ...sample.questions[0], id: `mcq-${i}`, prompt: `Trắc nghiệm ${i}`, points: .25 })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `tf-${i}`, type: "truefalse", prompt: `Bối cảnh ${i}`,
      points: 1, answer: "Đúng, Đúng, Sai, Sai", explanation: "Giải thích nhóm", trueFalse: { parts, scoreByCorrect: [0, .25, .5, .75, 1] } })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `essay-${i}`, type: "essay", prompt: `Tự luận ${i}`,
      points: 1, answer: "Kết luận", explanation: "Trình bày", rubric: [{ criterion: "Lập hệ thức", points: i ? .5 : .25 }, { criterion: "Kết quả", points: i ? .5 : .75 }] })),
  ] };
  const parsed = validateOnlineExam(raw, [studioSource()]);
  expect(parsed.totalPoints).toBe(10);
  expect(parsed.questions.flatMap(q => q.trueFalse?.parts ?? [])).toHaveLength(12);
  expect(createStudioPrompt(settings, [], 50).prompt).toContain("Digitize the specified original exam code");
  expect(() => checkOnlineExamPreferences(parsed, settings)).not.toThrow();
  expect(gradeOnlineQuestion(parsed.questions[16], { statements: { a: true, c: false } }).score).toBe(.5);
  expect(gradeOnlineQuestion(parsed.questions[16]).score).toBe(0);
  const adjusted = structuredClone(parsed);
  adjusted.questions[16].trueFalse!.scoreByCorrect = [0, .1, .25, .5, 1];
  expect(() => checkOnlineExamPreferences(adjusted, settings)).toThrow("Câu 17–19");
  expect(() => validateOnlineExam({ ...raw, totalPoints: 9 }, [studioSource()])).toThrow("Tổng điểm");
});

it("normalizes generated names and keeps Vietnamese text", () => {
  expect(generatedFileStem("MindCanvas_MindCanvas_Công thức: Sóng / Cơ.html", "Takenote")).toBe("MindCanvas_Công_thức_Sóng_Cơ");
  expect(generatedFileStem("???", "Lab")).toBe("MindCanvas_Lab");
});

it("imports a downloaded exam with its reference labels even without the original files", () => {
  const source = studioSource();
  const parsed = parseOnlineExam(JSON.stringify({ ...studioRawExam(), sourceInfos: [source] }), [], 50);
  expect(parsed.sources).toEqual([{ ...source, textOnly: true }]);
  expect(parsed.questions[0].references[0].fileId).toBe(source.id);
});

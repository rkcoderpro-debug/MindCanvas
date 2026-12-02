import type { SavedExam } from "@mindcanvas/shared";
import type { OnlineExam, OnlineQuestion } from "./examOnline";

export function savedExamAsOnline(saved: SavedExam): OnlineExam {
  const { id, updatedAt, draft, blueprint } = saved;
  const questions: OnlineQuestion[] = draft.sections.flatMap(section => section.questions.map(question => {
    const multipleChoice = question.type === "mcq";
    const type = multipleChoice ? "mcq" : question.type === "essay" ? "essay" : "short";
    const options = multipleChoice ? question.options : [];
    const prompt = multipleChoice || !question.options.length ? question.prompt
      : [question.prompt, ...question.options].join("\n");
    return {
      id: question.id, type, section: section.title, sectionInstructions: section.instructions, prompt,
      options, correctIndex: multipleChoice ? question.correctIndex : null, points: question.points,
      answer: multipleChoice && question.correctIndex != null ? options[question.correctIndex] : question.answer,
      explanation: question.explanation, rubric: question.rubric,
      references: question.references.map(({ sourceId, page, excerpt }) => ({ fileId: sourceId, page, excerpt })),
      acceptedAnswers: [], caseSensitive: false, blanks: [], numeric: null,
    };
  }));
  return {
    id, revision: updatedAt, title: draft.title, description: draft.description, createdAt: updatedAt,
    durationMinutes: blueprint.durationMinutes, questions, warnings: draft.warnings,
    sources: saved.sources.map(({ id, name, role }) => ({ id, name, role, mimeType: "", size: 0, textOnly: true })),
  };
}

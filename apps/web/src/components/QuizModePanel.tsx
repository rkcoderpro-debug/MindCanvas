import type { ReactNode } from "react";
import { useLanguage } from "../lib/i18n";
import type { QuizAnswerReveal, QuizMode, QuizOrder } from "../lib/quiz";

export const quizModeLabel = {
  learn: "quizModeLearn",
  practice: "quizModePractice",
  exam: "quizModeExam",
  review: "quizModeReview",
} as const;

type Props = {
  mode: QuizMode;
  order: QuizOrder;
  reveal: QuizAnswerReveal;
  includeReview?: boolean;
  actions?: ReactNode;
  onMode: (mode: QuizMode) => void;
  onOrder: (order: QuizOrder) => void;
  onReveal: (reveal: QuizAnswerReveal) => void;
};

export default function QuizModePanel({ mode, order, reveal, includeReview, actions, onMode, onOrder, onReveal }: Props) {
  const { t } = useLanguage();
  return <section className="quiz-mode-panel" aria-label={t("quizHowToStudy")}>
    <div><strong>{t("quizHowToStudy")}</strong><small>{t(mode === "review" ? "quizReviewModeHint" : "quizModesHint")}</small></div>
    <label>{t("quizMode")}<select value={mode} onChange={event => onMode(event.target.value as QuizMode)}>
      <option value="learn">{t("quizModeLearn")}</option>
      <option value="practice">{t("quizModePractice")}</option>
      <option value="exam">{t("quizModeExam")}</option>
      {includeReview && <option value="review">{t("quizModeReview")}</option>}
    </select></label>
    <label>{t("quizOrder")}<select value={order} onChange={event => onOrder(event.target.value as QuizOrder)}>
      <option value="sequential">{t("quizOrderSequential")}</option><option value="random">{t("quizOrderRandom")}</option>
    </select></label>
    <label>{t("quizRevealWhen")}<select value={reveal} onChange={event => onReveal(event.target.value as QuizAnswerReveal)}>
      <option value="instant">{t("quizRevealInstant")}</option><option value="submit">{t("quizRevealSubmit")}</option>
    </select></label>
    {actions}
  </section>;
}

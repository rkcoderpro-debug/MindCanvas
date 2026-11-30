import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "../lib/i18n";
import { allowsQuizNavigation, quizExamDuration, shuffleQuizQuestions, type QuizAnswerReveal, type QuizMode, type QuizOrder } from "../lib/quiz";
import { formatTimerTime } from "../lib/timer";
import { shareErrorText, shareQuizFeedback, shareSubmit, type ShareQuizFeedback, type ShareQuizResult, type ShareView } from "../lib/workspaceSharing";
import { ActivityViewport, BackButton, PageNavigation, useActivityFocus } from "./PageNavigation";
import { quizModeLabel } from "./QuizModePanel";
import QuizRunner, { QuizResult } from "./QuizRunner";

type Props = {
  item: Extract<ShareView, { kind: "quiz" }>;
  token: string;
  mode: QuizMode;
  order: QuizOrder;
  reveal: QuizAnswerReveal;
  onBack: () => void;
  onRetake: () => void;
};

export default function SharedQuizSession({ item, token, mode, order, reveal, onBack, onRetake }: Props) {
  const { t, language } = useLanguage();
  const [positions] = useState(() => {
    const indices = item.data.questions.map((_, index) => index);
    return order === "random" ? shuffleQuizQuestions(indices) : indices;
  });
  const [answers, setAnswers] = useState<Array<number | null>>(() => positions.map(() => null));
  const [feedback, setFeedback] = useState<Record<number, ShareQuizFeedback>>({});
  const [result, setResult] = useState<ShareQuizResult | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(() => mode === "exam" ? quizExamDuration(positions.length) : 0);
  const [endsAt] = useState(() => mode === "exam" ? Date.now() + quizExamDuration(positions.length) * 1000 : 0);
  const request = useRef<AbortController | null>(null);
  const autoSubmitted = useRef(false);
  const focus = useActivityFocus(true);
  const questions = positions.map(position => item.data.questions[position]);
  const revision = item.data.revision;
  const questionFeedback = feedback[index];
  const vi = language === "vi";

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!endsAt || result) return;
    const update = () => setSeconds(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [endsAt, result]);

  const run = useCallback(async (work: (signal: AbortSignal) => Promise<void>) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      await work(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(shareErrorText(cause, vi));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [vi]);

  const submit = useCallback(() => run(async signal => {
    const originalOrder = positions.map(() => null as number | null);
    positions.forEach((position, rank) => { originalOrder[position] = answers[rank]; });
    const grade = await shareSubmit(token, item.id, revision, originalOrder, signal);
    if (!signal.aborted) setResult(grade);
  }), [run, positions, answers, token, item.id, revision]);

  useEffect(() => {
    if (!endsAt || seconds > 0 || busy || result || autoSubmitted.current) return;
    autoSubmitted.current = true;
    void submit();
  }, [endsAt, seconds, busy, result, submit]);

  const choose = (option: number) => {
    if (request.current || questionFeedback || (endsAt && Date.now() >= endsAt)) return;
    const save = () => setAnswers(current => current.map((answer, rank) => rank === index ? option : answer));
    if (reveal === "submit") { save(); return; }
    void run(async signal => {
      const answer = await shareQuizFeedback(token, item.id, revision, positions[index], positions.length, option, signal);
      if (signal.aborted) return;
      save();
      setFeedback(current => ({ ...current, [index]: answer }));
    });
  };

  return <ActivityViewport ref={focus} className="activity-screen activity-quiz" aria-label={item.title}>
    <PageNavigation quickActions back={<BackButton onClick={onBack}>{vi ? "Về Quiz" : "Back to Quiz"}</BackButton>}
      title={item.title} context={<>
        <span>{t(quizModeLabel[mode])} · {t(reveal === "instant" ? "quizRevealInstant" : "quizRevealSubmit")}</span>
        <b>{index + 1} / {questions.length}</b>
        {!!endsAt && !result && <strong className="quiz-exam-clock">{formatTimerTime(seconds, true)}</strong>}
      </>}/>
    {result ? <div className="activity-content">
      <QuizResult score={result.score} total={result.total} answers={answers} questions={questions.map((question, rank) => {
        const grade = result.answers[positions[rank]];
        return { ...question, correctIndex: grade?.correct ?? -1, explanation: grade?.explanation };
      })} onRetake={onRetake}/>
    </div> : <QuizRunner questions={questions} answers={answers} index={index}
      freeNavigation={reveal === "submit" || allowsQuizNavigation(mode)}
      feedback={questionFeedback && { correctIndex: questionFeedback.correct, explanation: questionFeedback.explanation }}
      practiceHint={mode === "practice" && reveal === "submit"} examHint={mode === "exam" && reveal === "submit"}
      busy={busy} lockAnswer={busy || (!!endsAt && seconds === 0)} error={error}
      onPick={choose} onNavigate={setIndex} onSubmit={() => void submit()}/>}
  </ActivityViewport>;
}

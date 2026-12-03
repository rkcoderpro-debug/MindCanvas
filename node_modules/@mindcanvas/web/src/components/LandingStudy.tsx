import { useState } from "react";
import { ArrowRight, BookOpen, ClipboardCheck, RotateCcw } from "lucide-react";
import FlashcardReview from "./FlashcardReview";
import QuizRunner, { QuizResult } from "./QuizRunner";
import { lessonCards, lessonQuestions } from "../lib/landingLesson";
import { useLanguage } from "../lib/i18n";

export default function LandingStudy({ cards = lessonCards, questions = lessonQuestions, initialTab = "cards" }: { cards?: typeof lessonCards; questions?: typeof lessonQuestions; initialTab?: "cards" | "quiz" } = {}) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<"cards" | "quiz">(initialTab);
  const [cardIndex, setCardIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [direction, setDirection] = useState<"again" | "good">();
  const [mastered, setMastered] = useState<string[]>([]);
  const [missed, setMissed] = useState<typeof cards>([]);
  const [review, setReview] = useState<typeof cards | null>(null);
  const deck = review ?? cards;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>(() => questions.map(() => null));
  const [submitted, setSubmitted] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);

  const rate = (rating: "again" | "good") => {
    if (!revealed || !card) return;
    setDirection(rating);
    setCardIndex(value => Math.min(value + 1, deck.length));
    if (rating === "good") setMastered(value => value.includes(card.id) ? value : [...value, card.id]);
    else setMissed(value => [...value, card]);
    setRevealed(false);
  };
  const restartCards = () => {
    setDirection(undefined);
    setCardIndex(0);
    setMastered([]);
    setMissed([]);
    setReview(null);
    setRevealed(false);
  };
  const restartQuiz = () => {
    setSubmitted(false);
    setChecked([]);
    setIndex(0);
    setAnswers(questions.map(() => null));
  };
  const score = questions.filter((question, position) => question.correctIndex === answers[position]).length;
  const card = deck[cardIndex];
  const question = questions[index];
  const feedback = question && checked.includes(question.id) ? question : undefined;

  return <div className="landing-study-panel" data-tool={tab}>
    <div className="landing-study-tabs" role="group" aria-label="Công cụ ôn tập">
      <button type="button" aria-pressed={tab === "cards"} onClick={() => setTab("cards")}><BookOpen size={17}/> Flashcard</button>
      <button type="button" aria-pressed={tab === "quiz"} onClick={() => setTab("quiz")}><ClipboardCheck size={17}/> Quiz</button>
    </div>
    {tab === "cards" ? <div className="landing-flashcards intro-study-view">
      {card ? <div className="intro-card-stack" data-direction={direction} key={card.id}><FlashcardReview target={card} index={cardIndex} total={deck.length}
        scopedKeyboard showAnswer={revealed} onToggleAnswer={() => setRevealed(value => !value)} onSwipe={rate} t={t}
        revealedActions={<div className="landing-rating"><button type="button" className="secondary-button" onClick={() => rate("again")}>Ôn lại</button><button type="button" className="primary-button" onClick={() => rate("good")}>Đã nhớ</button></div>}/></div>
        : <div className="landing-cards-done"><h3>Đã nhớ {mastered.length}/{cards.length} thẻ</h3>
          {missed.length > 0 && <button type="button" className="primary-button" onClick={() => { setReview(missed); setMissed([]); setCardIndex(0); setRevealed(false); }}>Ôn {missed.length} thẻ chưa nhớ</button>}
          <button type="button" className="secondary-button" onClick={restartCards}><RotateCcw size={15}/> Lật lại từ đầu</button>
          <button type="button" className="primary-button" onClick={() => setTab("quiz")}>Thử quiz <ArrowRight size={16}/></button>
        </div>}
    </div> : <div className="landing-quiz intro-study-view">
      {submitted ? <QuizResult questions={questions} answers={answers} score={score} onRetake={restartQuiz}/>
        : <QuizRunner questions={questions} answers={answers} index={index} freeNavigation feedback={feedback}
          onCheckAnswer={() => { if (question && answers[index] != null) setChecked(old => old.includes(question.id) ? old : [...old, question.id]); }}
          onPick={option => setAnswers(values => values.map((value, position) => position === index ? option : value))}
          onNavigate={setIndex} onSubmit={() => setSubmitted(true)}/>}
    </div>}
  </div>;
}

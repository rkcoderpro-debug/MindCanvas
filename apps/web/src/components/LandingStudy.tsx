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
  const [mastered, setMastered] = useState<string[]>([]);
  const [missed, setMissed] = useState<typeof cards>([]);
  const [review, setReview] = useState<typeof cards | null>(null);
  const deck = review ?? cards;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>(() => questions.map(() => null));
  const [submitted, setSubmitted] = useState(false);

  const rate = (rating: "again" | "good") => {
    if (!revealed || !card) return;
    setCardIndex(value => Math.min(value + 1, deck.length));
    if (rating === "good") setMastered(value => value.includes(card.id) ? value : [...value, card.id]);
    else setMissed(value => [...value, card]);
    setRevealed(false);
  };
  const restartCards = () => {
    setCardIndex(0);
    setMastered([]);
    setMissed([]);
    setReview(null);
    setRevealed(false);
  };
  const restartQuiz = () => {
    setSubmitted(false);
    setIndex(0);
    setAnswers(questions.map(() => null));
  };
  const score = questions.filter((question, position) => question.correctIndex === answers[position]).length;
  const card = deck[cardIndex];

  return <div className="landing-study-panel">
    <div className="landing-study-tabs" role="group" aria-label="Công cụ ôn tập">
      <button type="button" aria-pressed={tab === "cards"} onClick={() => setTab("cards")}><BookOpen size={17}/> Flashcard</button>
      <button type="button" aria-pressed={tab === "quiz"} onClick={() => setTab("quiz")}><ClipboardCheck size={17}/> Quiz</button>
    </div>
    {tab === "cards" ? <div className="landing-flashcards">
      {card ? <FlashcardReview key={card.id} target={card} index={cardIndex} total={deck.length}
        scopedKeyboard showAnswer={revealed} onToggleAnswer={() => setRevealed(value => !value)} onSwipe={rate} t={t}
        revealedActions={<div className="landing-rating"><button type="button" className="secondary-button" onClick={() => rate("again")}>Ôn lại</button><button type="button" className="primary-button" onClick={() => rate("good")}>Đã nhớ</button></div>}/>
        : <div className="landing-cards-done"><h3>Đã nhớ {mastered.length}/{cards.length} thẻ</h3>
          {missed.length > 0 && <button type="button" className="primary-button" onClick={() => { setReview(missed); setMissed([]); setCardIndex(0); setRevealed(false); }}>Ôn {missed.length} thẻ chưa nhớ</button>}
          <button type="button" className="secondary-button" onClick={restartCards}><RotateCcw size={15}/> Lật lại từ đầu</button>
          <button type="button" className="primary-button" onClick={() => setTab("quiz")}>Thử quiz <ArrowRight size={16}/></button>
        </div>}
    </div> : <div className="landing-quiz">
      {submitted ? <QuizResult questions={questions} answers={answers} score={score} onRetake={restartQuiz}/>
        : <QuizRunner questions={questions} answers={answers} index={index} freeNavigation
          onPick={option => setAnswers(values => values.map((value, position) => position === index ? option : value))}
          onNavigate={setIndex} onSubmit={() => setSubmitted(true)}/>}
    </div>}
  </div>;
}

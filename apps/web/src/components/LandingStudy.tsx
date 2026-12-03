import { useState } from "react";
import { ArrowRight, BookOpen, ClipboardCheck, RotateCcw } from "lucide-react";
import FlashcardReview from "./FlashcardReview";
import QuizRunner, { QuizResult } from "./QuizRunner";
import { lessonCards, lessonQuestions } from "../lib/landingLesson";
import { useLanguage } from "../lib/i18n";

export default function LandingStudy() {
  const { t } = useLanguage();
  const [tab, setTab] = useState<"cards" | "quiz">("cards");
  const [cardIndex, setCardIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [remembered, setRemembered] = useState(0);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>(() => lessonQuestions.map(() => null));
  const [submitted, setSubmitted] = useState(false);

  const rate = (rating: "again" | "good") => {
    setCardIndex(value => Math.min(value + 1, lessonCards.length));
    if (rating === "good") setRemembered(value => value + 1);
    setRevealed(false);
  };
  const restartCards = () => {
    setCardIndex(0);
    setRemembered(0);
    setRevealed(false);
  };
  const restartQuiz = () => {
    setSubmitted(false);
    setIndex(0);
    setAnswers(lessonQuestions.map(() => null));
  };
  const score = lessonQuestions.filter((question, position) => question.correctIndex === answers[position]).length;
  const card = lessonCards[cardIndex];

  return <div className="landing-study-panel">
    <div className="landing-study-tabs" role="group" aria-label="Công cụ ôn tập">
      <button type="button" aria-pressed={tab === "cards"} onClick={() => setTab("cards")}><BookOpen size={17}/> Flashcard</button>
      <button type="button" aria-pressed={tab === "quiz"} onClick={() => setTab("quiz")}><ClipboardCheck size={17}/> Quiz</button>
    </div>
    {tab === "cards" ? <div className="landing-flashcards">
      {card ? <FlashcardReview key={card.id} target={card} index={cardIndex} total={lessonCards.length}
        scopedKeyboard showAnswer={revealed} onToggleAnswer={() => setRevealed(value => !value)} onSwipe={rate} t={t}
        revealedActions={<div className="landing-rating"><button type="button" className="secondary-button" onClick={() => rate("again")}>Ôn lại</button><button type="button" className="primary-button" onClick={() => rate("good")}>Đã nhớ</button></div>}/>
        : <div className="landing-cards-done"><h3>Đã nhớ {remembered}/{lessonCards.length} thẻ</h3>
          <button type="button" className="secondary-button" onClick={restartCards}><RotateCcw size={15}/> Lật lại từ đầu</button>
          <button type="button" className="primary-button" onClick={() => setTab("quiz")}>Thử quiz <ArrowRight size={16}/></button>
        </div>}
    </div> : <div className="landing-quiz">
      {submitted ? <QuizResult questions={lessonQuestions} answers={answers} score={score} onRetake={restartQuiz}/>
        : <QuizRunner questions={lessonQuestions} answers={answers} index={index} freeNavigation
          onPick={option => setAnswers(values => values.map((value, position) => position === index ? option : value))}
          onNavigate={setIndex} onSubmit={() => setSubmitted(true)}/>}
    </div>}
  </div>;
}

import { useLandingResource } from "../hooks/useLandingResource";
import { fetchLandingAsset, type LandingContent, type LandingAssetUrls } from "../lib/landingExperience";
import { parseLandingCards, selfStudyCards, selfStudyQuiz } from "../lib/landingDemoContent";
import { parseQuizImport } from "../lib/quiz";
import LandingStudy from "./LandingStudy";
export default function LandingStudyDemo({ content, urls, mode }: { content: LandingContent; urls: LandingAssetUrls; mode?: "cards" | "quiz" }) {
  const cardsAsset = content.assets.cards;
  const quizAsset = content.assets.quiz;
  const key = [cardsAsset?.path, quizAsset?.path].filter(Boolean).join(":");
  const result = useLandingResource(key, async signal => {
    const [cards, questions] = await Promise.all([
      cardsAsset ? fetchLandingAsset(urls[cardsAsset.path], signal).then(response => response.text()).then(parseLandingCards) : selfStudyCards,
      quizAsset ? fetchLandingAsset(urls[quizAsset.path], signal).then(response => response.text()).then(raw => parseQuizImport(raw).questions) : selfStudyQuiz,
    ]);
    return { cards, questions };
  });
  if (result.error) return <div className="landing-surface-loading" role="alert"><p>{result.error}</p><button type="button" onClick={result.retry}>Thử lại</button></div>;
  if (key && !result.value) return <p className="landing-surface-loading" role="status">Đang mở bài ôn tập…</p>;
  return <LandingStudy key={key} cards={result.value?.cards ?? selfStudyCards} questions={result.value?.questions ?? selfStudyQuiz} initialTab={mode}/>;
}

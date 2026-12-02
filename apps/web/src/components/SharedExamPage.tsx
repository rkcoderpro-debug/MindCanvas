import { useCallback, useEffect, useState } from "react";
import ExamOnlineRunner from "./ExamOnlineRunner";
import type { OnlineAttempt, OnlineExamPaper } from "../lib/examOnline";
import { openSharedExam, shareErrorText, submitSharedExam } from "../lib/workspaceSharing";

export default function SharedExamPage({ token, owner, onBack }: { token: string; owner: string | null; onBack: () => void }) {
  const [exam, setExam] = useState<OnlineExamPaper | null>(null);
  const [error, setError] = useState("");
  const [request, setRequest] = useState(0);
  const reload = () => { setError(""); setExam(null); setRequest(value => value + 1); };

  useEffect(() => {
    const controller = new AbortController();
    void openSharedExam(token, controller.signal).then(value => {
      if (!controller.signal.aborted) setExam(value);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(shareErrorText(cause, true));
    });
    return () => controller.abort();
  }, [token, request]);

  const getSolutions = useCallback(async (attempt: OnlineAttempt, signal: AbortSignal) => {
    try { return await submitSharedExam(token, attempt, signal); }
    catch (cause) { throw new Error(shareErrorText(cause, true)); }
  }, [token]);

  if (error) return <section className="empty-state">
    <h1>Đề thi được chia sẻ</h1><p role="alert">{error}</p>
    <button type="button" className="secondary-button" onClick={reload}>Thử mở lại</button>
  </section>;
  if (!exam) return <p role="status">Đang mở đề thi…</p>;
  return <ExamOnlineRunner key={JSON.stringify([owner, exam.id, exam.revision])} owner={owner} exam={exam}
    onBack={onBack} onReload={reload} getSolutions={getSolutions}/>;
}

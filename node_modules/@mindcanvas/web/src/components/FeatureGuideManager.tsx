import type { HubTab } from "../lib/learningNavigation";
import { useEffect, useRef, useState } from "react";
import FeatureGuideOverlay from "./FeatureGuideOverlay";
import FeatureGuideCelebration from "./FeatureGuideCelebration";
import { beginGuideSession, endGuideSession, finishGuide, FEATURE_GUIDE_ENTRIES, GUIDE_ACTION_EVENT, GUIDE_REQUEST_EVENT, guideForId, guideTarget, markGuideStarted, readGuideProgress, type FeatureGuideEntryId } from "../lib/featureGuides";
import { claimFeatureGuide, saveFeatureGuide, syncFeatureGuides } from "../lib/featureGuideCloud";

type Props = {
  ownerId: string | null;
  trigger?: string | null;
  manualGuideId?: string | null;
  onManualConsumed?: () => void;
  onPracticeDecision?: (decision: "keep" | "trash", resourceId: string) => void | Promise<void>;
  blocked?: boolean;
  paused?: boolean;
  autoplay?: boolean;
  activeBoardId?: string | null;
  onOpenPractice?: () => void;
  onRecover?: (guideId: string, tab?: HubTab) => void;
};

type ViewerContext = { documentId: string; viewerSessionId: string; kind: string };
type Entry = { id: FeatureGuideEntryId; viewer: ViewerContext | null; boardId?: string; url: string; requestedAt: number };

const currentUrl = () => {
  const url = new URL(location.href);
  // The Canvas link hook adds or removes this query parameter after navigation.
  url.searchParams.delete("canvas");
  return url.pathname + url.search;
};
const creationTabs: Partial<Record<FeatureGuideEntryId, string>> = {
  "create-quiz": "quiz", "create-flashcards": "flashcards", "create-takenote": "exams", "lab-simulation": "lab",
};

function isViewerMounted(context: ViewerContext) {
  return Array.from(document.querySelectorAll<HTMLElement>(".document-viewer")).some(viewer =>
    viewer.dataset.documentId === context.documentId &&
    viewer.dataset.viewerSessionId === context.viewerSessionId &&
    viewer.dataset.documentKind === context.kind,
  );
}

export default function FeatureGuideManager({ ownerId, trigger = null, manualGuideId = null, onManualConsumed, onPracticeDecision, blocked = false, paused = false, autoplay = true, activeBoardId, onOpenPractice, onRecover }: Props) {
  const [activeGuideId, setActiveGuideId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeManual, setActiveManual] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [automatic, setAutomatic] = useState<{ id: FeatureGuideEntryId; boardId?: string; step: number } | null>(null);
  const [activeViewerContext, setActiveViewerContext] = useState<ViewerContext | null>(null);
  const [celebrationGuideId, setCelebrationGuideId] = useState<string | null>(null);
  const [practiceResourceId, setPracticeResourceId] = useState<string | null>(null);
  const manualConsumed = useRef<string | null>(null);
  const canStart = !blocked && !paused;
  const starting = useRef<Promise<void> | null>(null);
  useEffect(() => () => { if (activeSessionId) endGuideSession(activeSessionId); }, [activeSessionId]);
  useEffect(() => { if (!autoplay) setEntry(null); }, [autoplay]);

  useEffect(() => {
    if (!ownerId) return;
    const sync = () => void syncFeatureGuides(ownerId).catch(() => {});
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [ownerId]);

  useEffect(() => {
    const handleGuideAction = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string; payload?: unknown; guideSessionId?: string | null }>).detail;
      if (detail?.name !== "canvas:practice-created" || activeGuideId !== "canvas-controls" || automatic) return;
      if (activeSessionId && detail.guideSessionId !== activeSessionId) return;
      const payload = detail.payload;
      if (!payload || typeof payload !== "object") return;
      const projectId = (payload as { projectId?: unknown }).projectId;
      if (typeof projectId === "string" && projectId) setPracticeResourceId(projectId);
    };
    window.addEventListener(GUIDE_ACTION_EVENT, handleGuideAction);
    return () => window.removeEventListener(GUIDE_ACTION_EVENT, handleGuideAction);
  }, [activeGuideId, activeSessionId, automatic]);

  useEffect(() => {
    const request = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ViewerContext> & { guideId?: string; boardId?: string }>).detail;
      const id = detail?.guideId as FeatureGuideEntryId | undefined;
      if (!id || !Object.hasOwn(FEATURE_GUIDE_ENTRIES, id) || !ownerId || !autoplay || activeManual) return;
      if (id === "canvas-controls" && !detail.boardId) return;
      let viewer: ViewerContext | null = null;
      if (id === "pdf-annotation") {
        if (detail?.kind !== "pdf" || !detail.documentId || !detail.viewerSessionId) return;
        viewer = { documentId: detail.documentId, viewerSessionId: detail.viewerSessionId, kind: detail.kind };
        if (!isViewerMounted(viewer)) return;
      }
      const url = currentUrl();
      const next = { id, viewer, boardId: detail.boardId, url, requestedAt: Date.now() };
      setEntry(previous => previous?.id === id && previous.url === url && previous.boardId === next.boardId &&
        previous.viewer?.viewerSessionId === viewer?.viewerSessionId ? previous : next);
    };
    window.addEventListener(GUIDE_REQUEST_EVENT, request);
    return () => window.removeEventListener(GUIDE_REQUEST_EVENT, request);
  }, [activeManual, autoplay, ownerId]);

  useEffect(() => {
    if (!manualGuideId) {
      manualConsumed.current = null;
      return;
    }
    if (!canStart || !manualGuideId || manualConsumed.current === manualGuideId) return;
    const guide = guideForId(manualGuideId);
    if (!guide) return;
    // An explicit Wiki launch is an opt-in replay, regardless of stored
    // progress. Only automatic/contextual launches use the once-only guard.
    const firstStep = guide.steps[0];
    const targetReady = firstStep?.preparePractice || !firstStep?.target || Boolean(firstStep.skipWhenRoute && trigger === firstStep.skipWhenRoute) || (() => {
      try { return Boolean(document.querySelector(firstStep.target)); } catch { return false; }
    })();
    let settled = false;
    const start = () => {
      if (settled || manualConsumed.current === manualGuideId) return;
      settled = true;
      manualConsumed.current = manualGuideId;
      setEntry(null);
      setAutomatic(null);
      setCelebrationGuideId(null);
      markGuideStarted(ownerId, guide.id);
      if (ownerId) void saveFeatureGuide(ownerId, guide.id, "active").catch(() => {});
      const sessionId = beginGuideSession();
      setActiveManual(true);
      setActiveViewerContext(null);
      setPracticeResourceId(null);
      setActiveSessionId(sessionId);
      setActiveGuideId(guide.id);
      onManualConsumed?.();
    };
    if (targetReady) {
      // Let the route render one frame before mounting the overlay. This keeps
      // a guide launched from the Wiki from flashing a false "target missing"
      // state while a lazy page is being mounted.
      const frame = window.requestAnimationFrame(start);
      return () => { settled = true; window.cancelAnimationFrame(frame); };
    }
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      let ready = false;
      try { ready = !firstStep?.target || Boolean(firstStep.skipWhenRoute && trigger === firstStep.skipWhenRoute) || Boolean(firstStep.target && document.querySelector(firstStep.target)); } catch { ready = false; }
      if (ready || Date.now() - startedAt >= 1800) {
        window.clearInterval(interval);
        start();
      }
    }, 60);
    return () => { settled = true; window.clearInterval(interval); };
  }, [canStart, manualGuideId, onManualConsumed, ownerId, trigger]);

  useEffect(() => {
    if (!ownerId || !entry || !autoplay || !canStart || manualGuideId || activeGuideId) return;
    const { id, viewer, boardId, url, requestedAt } = entry;
    const config = FEATURE_GUIDE_ENTRIES[id];
    const maximumWait = viewer ? 12000 : 5000;
    let cancelled = false;
    let timer = 0;
    const consume = () => setEntry(value => value === entry ? null : value);
    const stillRequested = () => !cancelled && (boardId || currentUrl() === url) && Date.now() - requestedAt <= maximumWait;
    const readyTarget = () => {
      if (!trigger || !config.routes.includes(trigger) || boardId && activeBoardId !== boardId) return null;
      const target = viewer ? Array.from(document.querySelectorAll<HTMLElement>(config.target)).find(element =>
        element.dataset.documentId === viewer.documentId && element.dataset.viewerSessionId === viewer.viewerSessionId &&
        !element.closest('[hidden], [inert], [aria-hidden="true"]')) : guideTarget(config.target, true);
      const topDialog = Array.from(document.querySelectorAll("dialog[open]")).at(-1);
      return target && (!topDialog || topDialog.contains(target)) ? target : null;
    };
    const startWhenReady = () => {
      const status = readGuideProgress(ownerId)[id]?.status;
      if (!stillRequested() || status && status !== "unseen") { consume(); return; }
      const target = readyTarget();
      if (!target || starting.current) {
        timer = window.setTimeout(startWhenReady, 80);
        return;
      }
      const attempt = crypto.randomUUID();
      const readyUrl = currentUrl();
      const step = id === "create-flashcards" && target.matches(".flashcard-studio") ? 3 : config.step;
      const release = () => saveFeatureGuide(ownerId, id, "cancelled", attempt).catch(() => {});
      starting.current = (async () => {
        try {
          if (!await claimFeatureGuide(ownerId, id, attempt)) return;
          if (!stillRequested() || currentUrl() !== readyUrl || readyTarget() !== target) { await release(); return; }
          markGuideStarted(ownerId, id);
          setPracticeResourceId(null);
          setCelebrationGuideId(null);
          setActiveViewerContext(viewer);
          setActiveSessionId(beginGuideSession());
          setAutomatic({ id, boardId, step });
          setActiveGuideId(id);
          void saveFeatureGuide(ownerId, id, "active", attempt).catch(() => {});
        } catch { await release(); }
        finally {
          starting.current = null;
          if (!cancelled) consume();
        }
      })();
    };
    timer = window.setTimeout(startWhenReady, 80);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [activeBoardId, activeGuideId, autoplay, canStart, entry, manualGuideId, ownerId, trigger]);

  useEffect(() => {
    if (!automatic) return;
    const { id, boardId } = automatic;
    const leave = () => {
      const tab = document.querySelector<HTMLElement>(".learning-space[data-guide-learning-tab]")?.dataset.guideLearningTab;
      const changedTab = creationTabs[id] && tab && creationTabs[id] !== tab;
      if (autoplay && trigger && FEATURE_GUIDE_ENTRIES[id].routes.includes(trigger) && !changedTab &&
          (id !== "canvas-controls" || activeBoardId === boardId) && (!activeViewerContext || isViewerMounted(activeViewerContext))) return;
      setAutomatic(null);
      setActiveGuideId(null);
      setActiveViewerContext(null);
      setActiveSessionId(null);
    };
    leave();
    const timer = window.setInterval(leave, 140);
    return () => window.clearInterval(timer);
  }, [activeBoardId, activeViewerContext, automatic, autoplay, trigger]);

  const close = (status: "completed" | "skipped") => {
    if (!activeGuideId) return;
    const completedId = activeGuideId;
    finishGuide(ownerId, completedId, status);
    if (ownerId) void saveFeatureGuide(ownerId, completedId, status).catch(() => {});
    endGuideSession(activeSessionId);
    setActiveGuideId(null);
    setAutomatic(null);
    setActiveManual(false);
    setPracticeResourceId(null);
    setActiveViewerContext(null);
    setActiveSessionId(null);
    if (status === "completed" && completedId !== "workspace-navigation" && completedId !== "canvas-controls") {
      setCelebrationGuideId(completedId);
    }
  };
  const originalGuide = guideForId(activeGuideId);
  const guide = automatic?.id === "canvas-controls" && originalGuide ? {
    ...originalGuide,
    steps: [{ ...originalGuide.steps[0], preparePractice: false,
      bodyVi: "Thanh công cụ có Bút và công cụ tạo hình. Bạn có thể thử ngay trên canvas đang mở.",
      bodyEn: "The toolbar has Pen and shape tools. You can try them on this canvas." }, ...originalGuide.steps.slice(2)],
  } : automatic?.id === "document-library" && originalGuide ? {
    ...originalGuide,
    steps: [originalGuide.steps[0], { target: '.workspace-folder-area[data-guide-files-view="all"]',
      completion: { type: "manual" as const }, titleVi: "Tìm tài liệu của bạn", titleEn: "Find your documents",
      bodyVi: "Tìm theo tên hoặc lọc theo định dạng. Nếu chưa có tệp, bấm Mới để tải tệp lên.",
      bodyEn: "Search by name or filter by format. If the library is empty, choose New to upload a file." }, ...originalGuide.steps.slice(1)],
  } : originalGuide;
  const celebrationGuide = guideForId(celebrationGuideId);
  if (!guide && !celebrationGuide) return null;
  return <>
    {guide && <FeatureGuideOverlay key={activeSessionId} guide={guide} paused={paused}
      initialStep={automatic && automatic.id === guide.id ? automatic.step : activeViewerContext ? Math.max(0, guide.steps.findIndex(step => step.id === "pdf-viewer")) : 0}
      onRecover={onRecover ? step => onRecover(guide.id, step.learningTab) : undefined}
      onOpenPdfGuide={guide.id === "document-library" && !automatic ? element => {
        const { documentId, viewerSessionId, documentKind } = element.dataset;
        if (!documentId || !viewerSessionId || documentKind !== "pdf") return;
        endGuideSession(activeSessionId);
        markGuideStarted(ownerId, "pdf-annotation");
        if (ownerId) void saveFeatureGuide(ownerId, "pdf-annotation", "active").catch(() => {});
        setActiveSessionId(beginGuideSession());
        setActiveViewerContext({ documentId, viewerSessionId, kind: documentKind });
        setActiveGuideId("pdf-annotation");
      } : undefined} onOpenPractice={onOpenPractice} activeBoardId={activeBoardId} guideSessionId={activeSessionId} currentRoute={trigger} practiceResourceId={practiceResourceId} expectedDocumentId={activeViewerContext?.documentId ?? null} expectedViewerSessionId={activeViewerContext?.viewerSessionId ?? null} expectedDocumentKind={activeViewerContext?.kind ?? null} onPracticeDecision={onPracticeDecision} onComplete={() => close("completed")} onSkip={() => close("skipped")}/>} 
    {celebrationGuide && !paused && <FeatureGuideCelebration guide={celebrationGuide} onClose={() => setCelebrationGuideId(null)}/>} 
  </>;
}

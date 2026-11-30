import type { HubTab } from "../lib/learningNavigation";
import { useEffect, useRef, useState } from "react";
import FeatureGuideOverlay from "./FeatureGuideOverlay";
import FeatureGuideCelebration from "./FeatureGuideCelebration";
import { beginGuideSession, endGuideSession, finishGuide, GUIDE_ACTION_EVENT, GUIDE_REQUEST_EVENT, guideForId, guideForTrigger, guideTarget, markGuideStarted, readGuideProgress } from "../lib/featureGuides";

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
  const [requestedGuideId, setRequestedGuideId] = useState<string | null>(null);
  const [requestedViewerContext, setRequestedViewerContext] = useState<ViewerContext | null>(null);
  const [activeViewerContext, setActiveViewerContext] = useState<ViewerContext | null>(null);
  const [celebrationGuideId, setCelebrationGuideId] = useState<string | null>(null);
  const [practiceResourceId, setPracticeResourceId] = useState<string | null>(null);
  const manualConsumed = useRef<string | null>(null);
  const canStart = !blocked && !paused;
  useEffect(() => () => { if (activeSessionId) endGuideSession(activeSessionId); }, [activeSessionId]);

  useEffect(() => {
    const handleGuideAction = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string; payload?: unknown; guideSessionId?: string | null }>).detail;
      if (detail?.name !== "canvas:practice-created" || activeGuideId !== "canvas-controls") return;
      if (activeSessionId && detail.guideSessionId !== activeSessionId) return;
      const payload = detail.payload;
      if (!payload || typeof payload !== "object") return;
      const projectId = (payload as { projectId?: unknown }).projectId;
      if (typeof projectId === "string" && projectId) setPracticeResourceId(projectId);
    };
    window.addEventListener(GUIDE_ACTION_EVENT, handleGuideAction);
    return () => window.removeEventListener(GUIDE_ACTION_EVENT, handleGuideAction);
  }, [activeGuideId, activeSessionId]);

  useEffect(() => {
    const request = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ViewerContext> & { guideId?: string }>).detail;
      const id = guideForId(detail?.guideId)?.id;
      if (!id || activeGuideId || activeManual) return;
      if (id === "pdf-annotation" && detail?.guideId !== "document-tools") {
        if (detail?.kind !== "pdf" || !detail.documentId || !detail.viewerSessionId) return;
        const context = { documentId: detail.documentId, viewerSessionId: detail.viewerSessionId, kind: detail.kind };
        if (!isViewerMounted(context)) return;
        setRequestedViewerContext(context);
      } else {
        setRequestedViewerContext(null);
      }
      setRequestedGuideId(id);
    };
    window.addEventListener(GUIDE_REQUEST_EVENT, request);
    return () => window.removeEventListener(GUIDE_REQUEST_EVENT, request);
  }, [activeGuideId, activeManual]);

  useEffect(() => {
    if (!canStart || !requestedGuideId || activeGuideId || activeManual) return;
    const guide = guideForId(requestedGuideId);
    setRequestedGuideId(null);
    const viewerContext = requestedViewerContext;
    setRequestedViewerContext(null);
    if (viewerContext && !isViewerMounted(viewerContext)) return;
    if (!autoplay || !guide || readGuideProgress(ownerId)[guide.id]?.status && readGuideProgress(ownerId)[guide.id]?.status !== "unseen") return;
    markGuideStarted(ownerId, guide.id);
    const sessionId = beginGuideSession();
    setActiveManual(false);
    setActiveViewerContext(viewerContext);
    setPracticeResourceId(null);
    setActiveSessionId(sessionId);
    setActiveGuideId(guide.id);
  }, [activeGuideId, activeManual, autoplay, canStart, ownerId, requestedGuideId, requestedViewerContext]);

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
      setCelebrationGuideId(null);
      markGuideStarted(ownerId, guide.id);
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
    if (!autoplay || !canStart || manualGuideId || requestedGuideId || activeGuideId || activeManual || !trigger) return;
    const guide = guideForTrigger(trigger);
    if (!guide) return;
    const status = readGuideProgress(ownerId)[guide.id]?.status;
    if (status && status !== "unseen") return;
    const step = guide.steps[0];
    let timer = 0;
    const startWhenReady = () => {
      if (step?.target && step.skipWhenRoute !== trigger && !guideTarget(step.target)) {
        timer = window.setTimeout(startWhenReady, 180);
        return;
      }
      const current = readGuideProgress(ownerId)[guide.id]?.status;
      if (current && current !== "unseen") return;
      markGuideStarted(ownerId, guide.id);
      const sessionId = beginGuideSession();
      setPracticeResourceId(null);
      setActiveViewerContext(null);
      setActiveSessionId(sessionId);
      setActiveGuideId(guide.id);
      setActiveManual(false);
    };
    timer = window.setTimeout(startWhenReady, 650);
    return () => window.clearTimeout(timer);
  }, [activeGuideId, activeManual, autoplay, canStart, manualGuideId, ownerId, requestedGuideId, trigger]);

  const close = (status: "completed" | "skipped") => {
    if (!activeGuideId) return;
    const completedId = activeGuideId;
    finishGuide(ownerId, completedId, status);
    endGuideSession(activeSessionId);
    setActiveGuideId(null);
    setActiveManual(false);
    setPracticeResourceId(null);
    setActiveViewerContext(null);
    setActiveSessionId(null);
    if (status === "completed" && completedId !== "workspace-navigation" && completedId !== "canvas-controls") {
      setCelebrationGuideId(completedId);
    }
  };
  const guide = guideForId(activeGuideId);
  const celebrationGuide = guideForId(celebrationGuideId);
  if (!guide && !celebrationGuide) return null;
  return <>
    {guide && <FeatureGuideOverlay key={activeSessionId} guide={guide} paused={paused}
      initialStep={activeViewerContext ? Math.max(0, guide.steps.findIndex(step => step.id === "pdf-viewer")) : 0}
      onRecover={onRecover ? step => onRecover(guide.id, step.learningTab) : undefined}
      onOpenPdfGuide={guide.id === "document-library" ? element => {
        const { documentId, viewerSessionId, documentKind } = element.dataset;
        if (!documentId || !viewerSessionId || documentKind !== "pdf") return;
        endGuideSession(activeSessionId);
        markGuideStarted(ownerId, "pdf-annotation");
        setActiveSessionId(beginGuideSession());
        setActiveViewerContext({ documentId, viewerSessionId, kind: documentKind });
        setActiveGuideId("pdf-annotation");
      } : undefined} onOpenPractice={onOpenPractice} activeBoardId={activeBoardId} guideSessionId={activeSessionId} currentRoute={trigger} practiceResourceId={practiceResourceId} expectedDocumentId={activeViewerContext?.documentId ?? null} expectedViewerSessionId={activeViewerContext?.viewerSessionId ?? null} expectedDocumentKind={activeViewerContext?.kind ?? null} onPracticeDecision={onPracticeDecision} onComplete={() => close("completed")} onSkip={() => close("skipped")}/>} 
    {celebrationGuide && !paused && <FeatureGuideCelebration guide={celebrationGuide} onClose={() => setCelebrationGuideId(null)}/>} 
  </>;
}

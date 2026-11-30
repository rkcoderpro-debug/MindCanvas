import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, Hand, MousePointer2, X } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { GUIDE_ACTION_EVENT, guideTarget, practiceActionsForGuide, type GuideDefinition, type GuideRequiredAction, type GuideStep, type GuideStepCompletion } from "../lib/featureGuides";

type Box = { left: number; top: number; width: number; height: number };
type Viewport = Box;
type Placement = Box & { maxHeight: number };
type CursorPlacement = { left: number; top: number; angle: number };

type Props = {
  guide: GuideDefinition;
  paused?: boolean;
  guideSessionId?: string | null;
  currentRoute?: string | null;
  practiceResourceId?: string | null;
  expectedDocumentId?: string | null;
  expectedViewerSessionId?: string | null;
  expectedDocumentKind?: string | null;
  activeBoardId?: string | null;
  onOpenPractice?: () => void;
  onComplete: () => void;
  onSkip: () => void;
  onPracticeDecision?: (decision: "keep" | "trash", resourceId: string) => void | Promise<void>;
};

function readViewport(): Viewport {
  const viewport = window.visualViewport;
  return { left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0,
    width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight };
}

function stepTarget(step: GuideStep) {
  const sheetTarget = step.alternatives?.length && step.target
    ? guideTarget(`.canvas-tools-sheet ${step.target}`)
    : null;
  if (sheetTarget) return { element: sheetTarget, alternative: undefined };
  const primary = guideTarget(step.target);
  if (primary || (step.preferToolbarScroll && guideTarget(step.target, true))) {
    return { element: primary, alternative: undefined };
  }
  for (const alternative of step.alternatives ?? []) {
    const element = guideTarget(alternative.target);
    if (element) return { element, alternative };
  }
  return { element: null, alternative: undefined };
}

function targetBox(target: Element | null, view: Viewport): Box | null {
  if (!target) return null;
  const rect = target.getBoundingClientRect();
  const left = Math.max(view.left, rect.left);
  const top = Math.max(view.top, rect.top);
  const width = Math.min(rect.right, view.left + view.width) - left;
  const height = Math.min(rect.bottom, view.top + view.height) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(min, max), Math.max(min, value));
}

function placePanel(view: Viewport, target: Box | null, contentHeight: number, lowerCorner: boolean): Placement {
  const margin = 12;
  const gap = 18;
  const left = view.left + margin;
  const right = view.left + view.width - margin;
  const top = view.top + margin;
  const bottom = view.top + view.height - margin;
  const shortPractice = lowerCorner && view.height < 480;
  const maxHeight = Math.max(64, shortPractice ? (bottom - top) * .55 : bottom - top);
  const width = Math.min(shortPractice ? 304 : 384, Math.max(1, right - left));
  const height = Math.min(contentHeight, maxHeight);
  if (!target) return { left: right - width, top: lowerCorner ? bottom - height : top, width, height, maxHeight };

  const x = clamp(target.left + (target.width - width) / 2, left, right - width);
  const y = clamp(target.top + (target.height - height) / 2, top, bottom - height);
  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const below = bottom - targetBottom - gap;
  const above = target.top - gap - top;
  if (below >= height) return { left: x, top: targetBottom + gap, width, height, maxHeight: below };
  if (above >= height) return { left: x, top: target.top - gap - height, width, height, maxHeight: above };
  if (lowerCorner && Math.max(above, below) < 104) {
    return { left: right - width, top: bottom - height, width, height, maxHeight };
  }
  if (right - targetRight - gap >= width) return { left: targetRight + gap, top: y, width, height, maxHeight };
  if (target.left - gap - left >= width) return { left: target.left - gap - width, top: y, width, height, maxHeight };

  const available = Math.max(above, below);
  if (available >= 76) return {
    left: x, top: below >= above ? targetBottom + gap : top, width,
    height: available, maxHeight: available,
  };
  // On short landscape viewports use a compact corner, leaving the target's
  // center clear even when the full panel cannot fit on one side.
  const narrow = Math.min(width, Math.max(142, view.width * .35));
  const anchorLeft = target.left + target.width / 2 > view.left + view.width / 2;
  return { left: anchorLeft ? left : right - narrow, top, width: narrow, height, maxHeight };
}

function cursorPlacement(box: Box, view: Viewport, panel: Placement): CursorPlacement | undefined {
  const size = 28;
  const gap = 12;
  const x = box.left + (box.width - size) / 2;
  const y = box.top + (box.height - size) / 2;
  const candidates = [
    { left: x, top: box.top - size - gap, angle: -135 },
    { left: x, top: box.top + box.height + gap, angle: 45 },
    { left: box.left - size - gap, top: y, angle: 135 },
    { left: box.left + box.width + gap, top: y, angle: -45 },
  ].map(candidate => ({
    ...candidate,
    left: clamp(candidate.left, view.left + 4, view.left + view.width - size - 4),
    top: clamp(candidate.top, view.top + 4, view.top + view.height - size - 4),
  }));
  const overlaps = (cursor: CursorPlacement, area: Box) =>
    cursor.left < area.left + area.width && cursor.left + size > area.left &&
    cursor.top < area.top + area.height && cursor.top + size > area.top;
  return candidates.find(cursor => !overlaps(cursor, box) && !overlaps(cursor, panel));
}

function sameBox(a: Box | null, b: Box | null) {
  return a === b || !!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function actionsForStep(guide: GuideDefinition, step: GuideStep, isPractice: boolean): GuideRequiredAction[] {
  const completion = step.completion;
  if (completion?.type === "action" || completion?.type === "manual") return completion.actions ?? [];
  return isPractice ? practiceActionsForGuide(guide.id) : [];
}

function completionForStep(step: GuideStep, isPractice: boolean): GuideStepCompletion {
  if (step.completion) return step.completion;
  if (isPractice) return { type: "manual", actions: [] };
  return { type: "click", selector: step.target };
}

function readInputReady(completion: Extract<GuideStepCompletion, { type: "input" }>) {
  const element = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(completion.selector);
  if (!element) return false;
  const value = "value" in element ? element.value : "";
  return value.trim().length >= (completion.minLength ?? 1);
}

function readStateReady(completion: Extract<GuideStepCompletion, { type: "state" }>) {
  const element = document.querySelector<HTMLElement>(completion.selector);
  if (!element) return false;
  if (!completion.attribute) return true;
  return element.getAttribute(completion.attribute) === (completion.value ?? "true");
}

export default function FeatureGuideOverlay({ guide, paused = false, guideSessionId = null, currentRoute = null, practiceResourceId = null, expectedDocumentId = null, expectedViewerSessionId = null, expectedDocumentKind = null, activeBoardId, onOpenPractice, onComplete, onSkip, onPracticeDecision }: Props) {
  const { language, t } = useLanguage();
  const [stepIndex, setStepIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [viewport, setViewport] = useState(readViewport);
  const [alternative, setAlternative] = useState<NonNullable<GuideStep["alternatives"]>[number]>();
  const [contentHeight, setContentHeight] = useState(190);
  const panel = useRef<HTMLElement | null>(null);
  const [portal] = useState(() => {
    const host = document.createElement("div");
    host.className = "feature-guide-host";
    return host;
  });
  const scrolledTool = useRef<Element | null>(null);
  const clickTimer = useRef(0);
  const actionTimer = useRef(0);
  const [actionNames, setActionNames] = useState<string[]>([]);
  const actionNamesRef = useRef<string[]>([]);
  const [readinessTick, setReadinessTick] = useState(0);
  const [practicePanelCollapsed, setPracticePanelCollapsed] = useState(false);
  const [decisionPending, setDecisionPending] = useState<"keep" | "trash" | null>(null);
  const [decisionError, setDecisionError] = useState("");
  const step = guide.steps[stepIndex] ?? guide.steps[0];
  const isPractice = step.kind === "practice" || !step.target;
  const completion = completionForStep(step, isPractice);
  const requiredActions = actionsForStep(guide, step, isPractice);
  const routeSkipped = Boolean(step.skipWhenRoute && currentRoute === step.skipWhenRoute);
  const copy = alternative ?? step;
  const title = language === "vi" ? copy.titleVi : copy.titleEn;
  const body = language === "vi" ? copy.bodyVi : copy.bodyEn;
  const canOpenPractice = Boolean(step.preparePractice && onOpenPractice);
  const practiceBoardMissing = guide.id === "canvas-controls" && !!guide.steps[0]?.preparePractice &&
    !step.preparePractice && (!practiceResourceId || activeBoardId !== practiceResourceId);
  const isCanvasPracticeFinal = guide.id === "canvas-controls" && isPractice && stepIndex === guide.steps.length - 1;
  const targetVisible = Boolean(box) && !practiceBoardMissing;
  const showBackdrop = targetVisible && !isPractice && !step.unobstructed;
  const targetMissing = !targetVisible && !routeSkipped && !isPractice && !canOpenPractice;

  const measure = useCallback(() => {
    const view = readViewport();
    const target = practiceBoardMissing ? { element: null, alternative: undefined } : stepTarget(step);
    if (!target.element && !practiceBoardMissing && step.alternatives?.length) {
      const primary = guideTarget(step.target, true);
      const clipped = (step.preferToolbarScroll ? primary : null) ??
        step.alternatives.map(item => guideTarget(item.target, true)).find(Boolean) ?? primary;
      if (clipped && scrolledTool.current !== clipped) {
        scrolledTool.current = clipped;
        clipped.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
      }
    }
    const modal = target.element?.closest("dialog[open]") ?? Array.from(document.querySelectorAll("dialog[open]")).at(-1);
    const parent = modal ?? document.body;
    if (portal.parentElement !== parent) {
      if (typeof portal.hidePopover === "function" && portal.matches(":popover-open")) portal.hidePopover();
      portal.removeAttribute("popover");
      parent.appendChild(portal);
      if (modal && typeof portal.showPopover === "function") {
        portal.setAttribute("popover", "manual");
        portal.showPopover();
      }
    }
    const next = targetBox(modal && !modal.contains(target.element) ? null : target.element, view);
    setViewport(current => sameBox(current, view) ? current : view);
    setBox(current => sameBox(current, next) ? current : next);
    setAlternative(target.alternative);
    if (step.completion?.type === "input" || step.completion?.type === "state") {
      setReadinessTick(value => value + 1);
    }
    const height = panel.current ? panel.current.scrollHeight + 2 : 0;
    if (height) setContentHeight(height);
  }, [portal, practiceBoardMissing, step]);

  useLayoutEffect(() => {
    if (paused) return;
    scrolledTool.current = null;
    setDecisionError("");
    measure();
    const interval = window.setInterval(measure, 140);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, [measure, paused]);

  useEffect(() => {
    const node = panel.current;
    if (document.activeElement === document.body) node?.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(clickTimer.current);
      window.clearTimeout(actionTimer.current);
      portal.remove();
    };
  }, [portal]);
  useEffect(() => {
    if (paused) return;
    const skipWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onSkip();
    };
    window.addEventListener("keydown", skipWithEscape, true);
    return () => window.removeEventListener("keydown", skipWithEscape, true);
  }, [onSkip, paused]);

  // A practice checklist belongs to the current practice step. Actions from
  // earlier guided steps must never satisfy the final hands-on task.
  useEffect(() => {
    actionNamesRef.current = [];
    setActionNames([]);
    setPracticePanelCollapsed(false);
  }, [stepIndex, isPractice]);

  useEffect(() => {
    const handleGuideAction = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string; payload?: unknown; guideSessionId?: string | null }>).detail;
      if (guideSessionId && detail?.guideSessionId !== guideSessionId) return;
      const name = detail?.name;
      if (!name || practiceBoardMissing) return;
      const viewerScoped = name === "tools:viewer-ready" || name.startsWith("pdf:");
      const payload = detail.payload && typeof detail.payload === "object" ? detail.payload as { documentId?: unknown; viewerSessionId?: unknown; sessionId?: unknown; kind?: unknown } : null;
      if (viewerScoped && expectedDocumentId && payload?.documentId !== expectedDocumentId) return;
      if (viewerScoped && expectedViewerSessionId && (payload?.viewerSessionId ?? payload?.sessionId) !== expectedViewerSessionId) return;
      if (viewerScoped && expectedDocumentKind && payload?.kind !== expectedDocumentKind) return;
      if (name.startsWith("docx:")) {
        const activeDocumentId = document.querySelector<HTMLElement>("[data-docx-editor]")?.dataset.documentId;
        const eventDocumentId = detail.payload && typeof detail.payload === "object" ? (detail.payload as { documentId?: unknown }).documentId : undefined;
        if (activeDocumentId && eventDocumentId !== activeDocumentId) return;
      }

      // Creation actions can replace the dialog (and even navigate to another
      // page) before the user has had a chance to press the overlay's
      // Continue button. Resolve the action against the current or a later
      // step so the guide never gets stranded on the old input target.
      const actionStepIndex = guide.steps.findIndex((candidate, index) => {
        if (index < stepIndex) return false;
        if ((guide.id === "workspace-navigation" || guide.steps[0]?.preparePractice) && index !== stepIndex) return false;
        const candidateCompletion = candidate.completion;
        return candidateCompletion?.type === "action" && candidateCompletion.actions?.some(action => action.id === name);
      });
      const belongsToCurrentPractice = requiredActions.some(action => action.id === name);
      if (actionStepIndex < 0 && !belongsToCurrentPractice) return;

      const next = actionNamesRef.current.includes(name) ? actionNamesRef.current : [...actionNamesRef.current, name];
      actionNamesRef.current = next;
      setActionNames(next);
      setReadinessTick(value => value + 1);

      // A real action is an acknowledgement, not a request to click the
      // same control again. Advance after the next render so the new route or
      // list item can mount before it is measured. Practice steps remain
      // manual and still require the keep/trash or Done decision.
      if (!isPractice && actionStepIndex >= 0) {
        const followingStep = actionStepIndex + 1;
        window.clearTimeout(actionTimer.current);
        actionTimer.current = window.setTimeout(() => {
          setStepIndex(current => {
            if (current > actionStepIndex) return current;
            // Keep a final action step visible so the user can review the
            // completed state and explicitly press Continue.
            if (followingStep >= guide.steps.length) return current;
            return followingStep;
          });
        }, 80);
      }
    };
    window.addEventListener(GUIDE_ACTION_EVENT, handleGuideAction);
    return () => window.removeEventListener(GUIDE_ACTION_EVENT, handleGuideAction);
  }, [expectedDocumentId, expectedDocumentKind, expectedViewerSessionId, guide.id, guide.steps, guideSessionId, isPractice, practiceBoardMissing, requiredActions, stepIndex]);

  const actionsReady = requiredActions.length > 0 && requiredActions.every(action => actionNames.includes(action.id));
  const ready = useMemo(() => {
    void readinessTick;
    if (practiceBoardMissing || alternative) return false;
    if (routeSkipped) return true;
    if (isPractice) return actionsReady || requiredActions.length === 0;
    // Successful actions often close their dialog or replace the current
    // page. Keep the step completed after its original target unmounts.
    if (completion.type === "action" && actionsReady) return true;
    if (completion.type === "route" && currentRoute === completion.route) return true;
    if (canOpenPractice && completion.type === "manual") return true;
    if (!targetVisible || completion.type === "click") return false;
    if (completion.type === "input") return readInputReady(completion);
    if (completion.type === "state") return readStateReady(completion);
    if (completion.type === "route") return currentRoute === completion.route;
    if (completion.type === "action") return actionsReady;
    return completion.actions?.every(action => actionNames.includes(action.id)) ?? true;
  }, [actionNames, actionsReady, alternative, canOpenPractice, completion, currentRoute, isPractice, practiceBoardMissing, readinessTick, requiredActions, routeSkipped, targetVisible]);

  const next = useCallback(() => {
    if (!ready || isCanvasPracticeFinal) return;
    if (stepIndex >= guide.steps.length - 1) onComplete();
    else setStepIndex(value => value + 1);
  }, [guide.steps.length, isCanvasPracticeFinal, onComplete, ready, stepIndex]);
  const advanceAfterClick = useCallback(() => {
    if (stepIndex >= guide.steps.length - 1) onComplete();
    else setStepIndex(value => value === stepIndex ? value + 1 : value);
  }, [guide.steps.length, onComplete, stepIndex]);

  useEffect(() => {
    if (isPractice || completion.type !== "click" || practiceBoardMissing) return;
    const handleTargetClick = (event: MouseEvent) => {
      const { element: target, alternative } = stepTarget(step);
      if (!target || alternative || target.matches(":disabled, [aria-disabled=true]") ||
          !(event.target instanceof Element) || !target.contains(event.target)) return;
      window.clearTimeout(clickTimer.current);
      clickTimer.current = window.setTimeout(advanceAfterClick, 90);
    };
    document.addEventListener("click", handleTargetClick, true);
    return () => {
      document.removeEventListener("click", handleTargetClick, true);
      // The click can itself update the parent's route and its callbacks.
      // The scheduled step is guarded by the original step index.
    };
  }, [advanceAfterClick, completion.type, isPractice, practiceBoardMissing, step]);

  useEffect(() => {
    if (completion.type === "route" && step.pointer && currentRoute === completion.route) next();
  }, [completion, currentRoute, next, step.pointer]);

  const openPractice = () => {
    onOpenPractice?.();
    if (completion.type === "manual") setStepIndex(value => value + 1);
  };

  const decidePractice = useCallback(async (decision: "keep" | "trash") => {
    if (!practiceResourceId || !ready || decisionPending) return;
    setDecisionPending(decision);
    setDecisionError("");
    try {
      await onPracticeDecision?.(decision, practiceResourceId);
      onComplete();
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : t("error"));
      setDecisionPending(null);
    }
  }, [decisionPending, onComplete, onPracticeDecision, practiceResourceId, ready, t]);

  const placementTarget = showBackdrop || step.unobstructed ? box : null;
  const placement = placePanel(viewport, placementTarget, contentHeight, isPractice || !!step.unobstructed);
  const needsPointer = !ready && (alternative || completion.type === "click" || step.pointer);
  const pointer = showBackdrop && box && needsPointer ? cursorPlacement(box, viewport, placement) : undefined;
  const statusText = practiceBoardMissing
    ? (language === "vi" ? "Mở lại canvas thực hành để tiếp tục." : "Reopen the practice canvas to continue.")
    : isPractice ? actionsReady ? t("guidePracticeReady") : requiredActions.length ? t("guidePracticeNeedsActions") : ""
      : routeSkipped ? t("guideRouteAlreadyOpen")
        : alternative ? t("guideWaitingForClick")
          : ready ? completion.type === "manual" ? "" : t("guideStepReady")
            : targetMissing ? t("guideWaitingForTarget")
              : completion.type === "action" && !step.pointer ? t("guideWaitingForAction") : t("guideWaitingForClick");
  const panelClass = ["feature-guide-popover", isPractice ? "feature-guide-practice-panel" : "", targetMissing ? "feature-guide-target-missing" : ""].filter(Boolean).join(" ");
  const { left, top, width, maxHeight } = placement;
  const showOpenPractice = canOpenPractice && (completion.type === "manual" || !targetVisible);
  const canGoBack = stepIndex > 0 && !(guide.steps[0]?.preparePractice
    ? !!practiceResourceId && stepIndex === 2 : guide.id === "workspace-navigation" && stepIndex >= 3);

  const overlay = <div className="feature-guide-root" hidden={paused} data-guide-id={guide.id} data-guide-step={stepIndex + 1} role="dialog" aria-modal="false" aria-label={title}>
    {showBackdrop && <div className="feature-guide-backdrop" aria-hidden="true"/>}
    {showBackdrop && box && <div className="feature-guide-focus" data-spotlight="full-region" aria-hidden="true"
      style={{ left: box.left - 5, top: box.top - 5, width: box.width + 10, height: box.height + 10 }}/>}
    {pointer && <div className="feature-guide-cursor" aria-hidden="true"
      style={{ left: pointer.left, top: pointer.top, "--cursor-angle": `${pointer.angle}deg` } as CSSProperties}>
      <MousePointer2 className="feature-guide-mouse" size={28}/><Hand className="feature-guide-touch" size={20}/>
    </div>}
    <section ref={panel} tabIndex={-1} className={panelClass} style={{ left, top, width, maxHeight }}>
      <header>
        <div><span className="feature-guide-kicker">{stepIndex + 1}/{guide.steps.length}</span><strong>{title}</strong></div>
        <div className="feature-guide-header-actions">
          {(isPractice || step.unobstructed) && <button type="button" className="icon-button" aria-label={practicePanelCollapsed ? t("guidePracticeExpand") : t("guidePracticeCollapse")} onClick={() => setPracticePanelCollapsed(value => !value)}>
            {practicePanelCollapsed ? <ChevronUp size={17}/> : <ChevronDown size={17}/>}
          </button>}
          <button type="button" className="text-button feature-guide-skip" onClick={onSkip}>{t("guideSkip")}<X size={15}/></button>
        </div>
      </header>
      {!practicePanelCollapsed && <>
        <p>{body}</p>
        {isPractice && requiredActions.length > 0 && <div className="feature-guide-checklist" aria-label={language === "vi" ? "Danh sách thao tác cần hoàn thành" : "Required actions"}>
          {requiredActions.map(action => <div className={actionNames.includes(action.id) ? "complete" : ""} key={action.id}><span>{actionNames.includes(action.id) ? <Check size={13}/> : <i/>}</span><small>{language === "vi" ? action.labelVi : action.labelEn}</small></div>)}
        </div>}
        {(decisionError || statusText) && <div className={`feature-guide-status ${ready ? "ready" : ""}`} role="status">{decisionError || statusText}</div>}
        <div className="feature-guide-progress" aria-label={`${stepIndex + 1}/${guide.steps.length}`}><i><b style={{ width: `${((stepIndex + 1) / guide.steps.length) * 100}%` }}/></i></div>
        {isCanvasPracticeFinal && practiceResourceId && <div className="feature-guide-practice-decision">
          <div><button type="button" className="secondary-button" disabled={!ready || !!decisionPending} onClick={() => void decidePractice("trash")}>{decisionPending === "trash" ? t("saving") : t("guidePracticeCanvasTrash")}</button>
            <button type="button" className="primary-button" disabled={!ready || !!decisionPending} onClick={() => void decidePractice("keep")}>{decisionPending === "keep" ? t("saving") : t("guidePracticeCanvasKeep")}</button></div>
        </div>}
        {(canGoBack || showOpenPractice || !isCanvasPracticeFinal && completion.type !== "click" || targetMissing || routeSkipped) && <div className="feature-guide-actions">
          {canGoBack && <button type="button" className="secondary-button" disabled={!!decisionPending} onClick={() => setStepIndex(value => Math.max(0, value - 1))}><ArrowLeft size={14}/>{t("guideBack")}</button>}
          {showOpenPractice
            ? <button type="button" className="primary-button feature-guide-next" onClick={openPractice}>{language === "vi" ? "Mở canvas thực hành" : "Open practice canvas"}<ArrowRight size={14}/></button>
            : (!isCanvasPracticeFinal || !practiceResourceId) && (completion.type !== "click" || targetMissing || routeSkipped) && <button type="button" className="primary-button feature-guide-next" disabled={!ready} onClick={next}>{isPractice || stepIndex === guide.steps.length - 1 ? t("guidePracticeDone") : t("guideNext")}<ArrowRight size={14}/></button>}
        </div>}
      </>}
    </section>
  </div>;

  return createPortal(overlay, portal);
}

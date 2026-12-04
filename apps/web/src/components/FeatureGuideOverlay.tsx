import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, ChevronUp, Hand, MousePointer2, X } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { GUIDE_ACTION_EVENT, guideTarget, practiceActionsForGuide, type GuideDefinition, type GuideRequiredAction, type GuideStep, type GuideStepCompletion } from "../lib/featureGuides";

type Box = { left: number; top: number; width: number; height: number };
type Viewport = Box;
type Placement = Box & { maxHeight: number };
type PanelSize = { height: number; readableHeight: number };
type ScrollDirection = "up" | "down" | "left" | "right";
type CursorPlacement = { left: number; top: number; angle: number };

type Props = {
  guide: GuideDefinition;
  paused?: boolean;
  initialStep?: number;
  onRecover?: (step: GuideStep) => void;
  onOpenPdfGuide?: (viewer: HTMLElement) => void;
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

function stepTarget(step: GuideStep, scope: ParentNode = document) {
  if (step.viewer && scope === document) return { element: null, alternative: undefined };
  const find = (selector?: string) => scope instanceof Element && selector && scope.matches(selector)
    ? scope
    : guideTarget(selector, true, scope);
  const sheetTarget = step.alternatives?.length && step.target
    ? guideTarget(`.canvas-tools-sheet ${step.target}`)
    : null;
  if (sheetTarget) return { element: sheetTarget, alternative: undefined };
  const primary = find(step.target);
  const toolbarClipsPrimary = primary?.closest(".drawing-toolbar-tools") && !guideTarget(step.target);
  if (primary && (!toolbarClipsPrimary || step.preferToolbarScroll || !step.alternatives?.length)) {
    return { element: primary, alternative: undefined };
  }
  for (const alternative of step.alternatives ?? []) {
    const element = find(alternative.target);
    if (element) return { element, alternative };
  }
  return { element: null, alternative: undefined };
}

function targetGeometry(target: Element | null, view: Viewport, actionable: boolean) {
  if (!target) return { box: null, direction: null };
  const rect = target.getBoundingClientRect();
  let left = view.left, top = view.top, right = view.left + view.width, bottom = view.top + view.height;
  const viewportRoot = target.closest('dialog[open], :fullscreen, [data-reader-overlay="true"]');
  for (let parent = target === viewportRoot ? null : target.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const bounds = parent.getBoundingClientRect();
    if (/(auto|scroll|overlay|hidden|clip)/.test(style.overflowX)) {
      left = Math.max(left, bounds.left);
      right = Math.min(right, bounds.right);
    }
    if (/(auto|scroll|overlay|hidden|clip)/.test(style.overflowY)) {
      top = Math.max(top, bounds.top);
      bottom = Math.min(bottom, bounds.bottom);
    }
    if (parent === viewportRoot) break;
  }
  if (actionable && rect.width <= right - left && rect.height <= bottom - top) {
    if (rect.bottom - 2 > bottom) return { box: null, direction: "down" as const };
    if (rect.top + 2 < top) return { box: null, direction: "up" as const };
    if (rect.right - 2 > right) return { box: null, direction: "right" as const };
    if (rect.left + 2 < left) return { box: null, direction: "left" as const };
  }
  const x = Math.max(left, rect.left), y = Math.max(top, rect.top);
  const width = Math.min(right, rect.right) - x, height = Math.min(bottom, rect.bottom) - y;
  if (width > 0 && height > 0) return { box: { left: x, top: y, width, height }, direction: null };
  const direction: ScrollDirection | null = rect.bottom <= top ? "up" : rect.top >= bottom ? "down" : rect.right <= left ? "left" : rect.left >= right ? "right" : null;
  return { box: null, direction };
}

function guideScope(viewerSessionId?: string | null, selectedDocument?: string | null): ParentNode {
  return Array.from(document.querySelectorAll<HTMLElement>(".document-viewer[data-guide-viewer]"))
    .find(element => !element.closest("[hidden], [inert], [aria-hidden=true]") &&
      (!viewerSessionId || element.dataset.viewerSessionId === viewerSessionId) &&
      (!selectedDocument || element.dataset.documentId === selectedDocument)) ?? document;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(min, max), Math.max(min, value));
}

function placePanel(view: Viewport, target: Box | null, size: PanelSize, lowerCorner: boolean, preferSidebar: boolean): Placement {
  const margin = 12;
  const gap = 18;
  const left = view.left + margin;
  const right = view.left + view.width - margin;
  const top = view.top + margin;
  const bottom = view.top + view.height - margin;
  const shortPractice = lowerCorner && view.height < 480;
  const availableHeight = bottom - top;
  const maxHeight = Math.max(64, shortPractice ? Math.max(128, availableHeight * .60) : availableHeight);
  const width = Math.min(shortPractice ? 304 : 384, Math.max(1, right - left));
  const height = Math.min(size.height, maxHeight);
  if (!target) return { left: right - width, top: lowerCorner ? bottom - height : top, width, height, maxHeight };

  const x = clamp(target.left + (target.width - width) / 2, left, right - width);
  const y = clamp(target.top + (target.height - height) / 2, top, bottom - height);
  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const below = bottom - targetBottom - gap;
  const above = target.top - gap - top;
  const leftSpace = target.left - gap - left;
  const rightSpace = right - targetRight - gap;
  const sideMinimum = Math.min(width, 224);
  const side = (onLeft: boolean, space: number): Placement => {
    const sideWidth = Math.min(width, space);
    return { left: onLeft ? target.left - gap - sideWidth : targetRight + gap, top: y, width: sideWidth, height, maxHeight };
  };

  if (preferSidebar && leftSpace >= sideMinimum) return side(true, leftSpace);
  if (below >= height) return { left: x, top: targetBottom + gap, width, height, maxHeight: below };
  if (above >= height) return { left: x, top: target.top - gap - height, width, height, maxHeight: above };

  // A narrower side still has room for the prose and controls when the
  // strips above and below the target are too short to read the guide.
  const sideSpace = Math.max(leftSpace, rightSpace);
  if (sideSpace >= sideMinimum) return side(leftSpace > rightSpace, sideSpace);

  const preferBottom = below > above;
  const available = Math.max(above, below);
  if (available >= Math.min(height, size.readableHeight)) return {
    left: x, top: preferBottom ? targetBottom + gap : top, width,
    height: available, maxHeight: available,
  };

  // On narrow screens there may be no empty side. Place a readable panel at
  // the edge farthest from the target and keep as much of the target in view.
  const cornerWidth = lowerCorner || preferSidebar ? width : Math.min(width, Math.max(224, view.width * .35));
  const anchorLeft = !lowerCorner && !preferSidebar && target.left + target.width / 2 > view.left + view.width / 2;
  return { left: anchorLeft ? left : right - cornerWidth, top: preferBottom ? bottom - height : top, width: cornerWidth, height, maxHeight };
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

function readStateReady(completion: Extract<GuideStepCompletion, { type: "state" }>, scope: ParentNode) {
  const element = scope instanceof Element && scope.matches(completion.selector) ? scope : guideTarget(completion.selector, true, scope);
  if (!element) return false;
  if (!completion.attribute) return true;
  return element.getAttribute(completion.attribute) === (completion.value ?? "true");
}

export default function FeatureGuideOverlay({ guide, paused = false, initialStep = 0, onRecover, onOpenPdfGuide, guideSessionId = null, currentRoute = null, practiceResourceId = null, expectedDocumentId = null, expectedViewerSessionId = null, expectedDocumentKind = null, activeBoardId, onOpenPractice, onComplete, onSkip, onPracticeDecision }: Props) {
  const { language, t } = useLanguage();
  const [stepIndex, setStepIndex] = useState(initialStep);
  const [scrollDirection, setScrollDirection] = useState<ScrollDirection | null>(null);
  const [wrongContext, setWrongContext] = useState(false);
  const viewerSession = useRef<string | null>(expectedViewerSessionId);
  const selectedDocument = useRef<string | null>(expectedDocumentId);
  const [viewerReadOnly, setViewerReadOnly] = useState(false);
  const [viewerUnavailable, setViewerUnavailable] = useState(false);
  const [viewerKind, setViewerKind] = useState<string>();
  const copyRegion = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [viewport, setViewport] = useState(readViewport);
  const [alternative, setAlternative] = useState<NonNullable<GuideStep["alternatives"]>[number]>();
  const [panelSize, setPanelSize] = useState<PanelSize>({ height: 190, readableHeight: 150 });
  const panel = useRef<HTMLElement | null>(null);
  const [portal] = useState(() => {
    const host = document.createElement("div");
    host.className = "feature-guide-host";
    return host;
  });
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
  const isCanvasPracticeFinal = guide.id === "canvas-controls" && Boolean(practiceResourceId || guide.steps[0]?.preparePractice) && isPractice && stepIndex === guide.steps.length - 1;
  const targetVisible = Boolean(box) && !practiceBoardMissing;
  const showBackdrop = targetVisible && !isPractice && !step.unobstructed;
  const targetMissing = !targetVisible && !routeSkipped && !isPractice && !canOpenPractice;

  const measure = useCallback(() => {
    const view = readViewport();
    const scope = step.viewer ? guideScope(viewerSession.current, selectedDocument.current) : document;
    if (scope instanceof HTMLElement && !viewerSession.current) viewerSession.current = scope.dataset.viewerSessionId ?? null;
    const contextMissing = Boolean(step.context && !guideTarget(step.context, true));
    const anotherViewer = selectedDocument.current && guideScope() !== document;
    const returnedToFiles = guideTarget(".workspace-folder-area", true);
    const missingViewer = Boolean(step.viewer && scope === document && (viewerSession.current || anotherViewer || returnedToFiles));
    const unavailableViewer = scope instanceof HTMLElement &&
      (scope.dataset.guideViewer === "error" ||
        (scope.dataset.guideViewer === "loading" && !!scope.querySelector('.form-error[role="alert"]')));
    setWrongContext(contextMissing || missingViewer);
    setViewerUnavailable(unavailableViewer);
    setViewerReadOnly(scope instanceof HTMLElement && scope.dataset.guideReadOnly === "true");
    setViewerKind(scope instanceof HTMLElement ? scope.dataset.documentKind : undefined);
    const target = practiceBoardMissing || contextMissing || routeSkipped || unavailableViewer
      ? { element: null, alternative: undefined } : stepTarget(step, scope);
    const fullscreen = document.fullscreenElement;
    const lastDialog = Array.from(document.querySelectorAll("dialog[open]")).filter(dialog => !fullscreen || fullscreen.contains(dialog)).at(-1);
    const modal = target.element?.closest("dialog[open]") ?? lastDialog;
    const parent = modal ?? fullscreen ?? document.body;
    if (portal.parentElement !== parent) {
      if (typeof portal.hidePopover === "function" && portal.matches(":popover-open")) portal.hidePopover();
      portal.removeAttribute("popover");
      parent.appendChild(portal);
      if ((modal || fullscreen) && typeof portal.showPopover === "function") {
        portal.setAttribute("popover", "manual");
        portal.showPopover();
      }
    }
    const eligible = target.element && (parent === document.body || parent.contains(target.element)) ? target.element : null;
    const actionable = completion.type !== "manual" && !step.unobstructed &&
      !!eligible?.matches('button, input, label, a, textarea, select, [role="button"], [role="toolbar"]');
    const { box: next, direction } = targetGeometry(eligible, view, actionable);
    setScrollDirection(direction);
    setViewport(current => sameBox(current, view) ? current : view);
    setBox(current => sameBox(current, next) ? current : next);
    setAlternative(target.alternative);
    if (step.completion?.type === "input" || step.completion?.type === "state") {
      setReadinessTick(value => value + 1);
    }
    const panelHeight = panel.current?.offsetHeight ?? 0;
    if (panelHeight) {
      const copy = copyRegion.current;
      const chromeHeight = panelHeight - (copy?.clientHeight ?? 0);
      const height = chromeHeight + (copy?.scrollHeight ?? 0);
      const descriptionHeight = copy?.querySelector("p")?.offsetHeight ?? 0;
      const readableHeight = Math.min(height, chromeHeight + descriptionHeight + 2);
      setPanelSize(current => current.height === height && current.readableHeight === readableHeight ? current : { height, readableHeight });
    }
  }, [completion.type, portal, practiceBoardMissing, routeSkipped, step]);

  useLayoutEffect(() => {
    if (paused) return;
    setDecisionError("");
    measure();
    const interval = window.setInterval(measure, 140);
    document.addEventListener("fullscreenchange", measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("fullscreenchange", measure);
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
      if (event.key !== "Escape" || event.isComposing || document.fullscreenElement || guideTarget(".document-viewer.is-fullscreen", true)) return;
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
      if (!name || practiceBoardMissing || wrongContext) return;
      const viewerScoped = name === "tools:viewer-ready" || name.startsWith("pdf:");
      const payload = detail.payload && typeof detail.payload === "object" ? detail.payload as { documentId?: unknown; viewerSessionId?: unknown; sessionId?: unknown; kind?: unknown } : null;
      if (viewerScoped && expectedDocumentId && payload?.documentId !== expectedDocumentId) return;
      const session = viewerSession.current ?? expectedViewerSessionId;
      if (viewerScoped && session && (payload?.viewerSessionId ?? payload?.sessionId) !== session) return;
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
        if (index < stepIndex || ((candidate.viewer || guide.id.startsWith("create-")) && index !== stepIndex)) return false;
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
  }, [expectedDocumentId, expectedDocumentKind, expectedViewerSessionId, guide.id, guide.steps, guideSessionId, isPractice, practiceBoardMissing, requiredActions, stepIndex, wrongContext]);

  const actionsReady = requiredActions.length > 0 && requiredActions.every(action => actionNames.includes(action.id));
  const ready = useMemo(() => {
    void readinessTick;
    if (practiceBoardMissing || alternative || wrongContext || viewerUnavailable) return false;
    if (routeSkipped) return true;
    if (isPractice) return actionsReady || requiredActions.length === 0;
    // Successful actions often close their dialog or replace the current
    // page. Keep the step completed after its original target unmounts.
    if (completion.type === "action" && actionsReady) return true;
    if (completion.type === "route" && currentRoute === completion.route) return true;
    if (canOpenPractice && completion.type === "manual") return true;
    if (completion.type === "state" && step.advanceWhenReady) {
      return readStateReady(completion, step.viewer ? guideScope(viewerSession.current, selectedDocument.current) : document);
    }
    if (!targetVisible || completion.type === "click") return false;
    if (completion.type === "input") return readInputReady(completion);
    if (completion.type === "state") return readStateReady(completion, step.viewer ? guideScope(viewerSession.current, selectedDocument.current) : document);
    if (completion.type === "route") return currentRoute === completion.route;
    if (completion.type === "action") return actionsReady;
    return completion.actions?.every(action => actionNames.includes(action.id)) ?? true;
  }, [actionNames, actionsReady, alternative, canOpenPractice, completion, currentRoute, isPractice, practiceBoardMissing, readinessTick, requiredActions, routeSkipped, step.advanceWhenReady, step.viewer, targetVisible, viewerUnavailable, wrongContext]);

  const next = useCallback(() => {
    if (!ready || isCanvasPracticeFinal) return;
    if (stepIndex >= guide.steps.length - 1) onComplete();
    else setStepIndex(value => value === stepIndex ? value + 1 : value);
  }, [guide.steps.length, isCanvasPracticeFinal, onComplete, ready, stepIndex]);
  const advanceAfterClick = useCallback(() => {
    if (stepIndex >= guide.steps.length - 1) onComplete();
    else setStepIndex(value => value === stepIndex ? value + 1 : value);
  }, [guide.steps.length, onComplete, stepIndex]);

  useEffect(() => {
    if (isPractice || completion.type !== "click" || practiceBoardMissing) return;
    const handleTargetClick = (event: MouseEvent) => {
      const { element: target, alternative } = stepTarget(step, step.viewer ? guideScope(viewerSession.current, selectedDocument.current) : document);
      if (wrongContext || !target || alternative || target.matches(":disabled, [aria-disabled=true]") ||
          !(event.target instanceof Element) || !target.contains(event.target)) return;
      if (target instanceof HTMLElement && target.dataset.documentId) {
        selectedDocument.current = target.dataset.documentId;
        viewerSession.current = null;
      }
      window.clearTimeout(clickTimer.current);
      clickTimer.current = window.setTimeout(advanceAfterClick, 90);
    };
    document.addEventListener("click", handleTargetClick, true);
    return () => {
      document.removeEventListener("click", handleTargetClick, true);
      // The click can itself update the parent's route and its callbacks.
      // The scheduled step is guarded by the original step index.
    };
  }, [advanceAfterClick, completion.type, isPractice, practiceBoardMissing, step, wrongContext]);

  useEffect(() => {
    if (!paused && (step.advanceWhenReady || completion.type === "route" && step.pointer && currentRoute === completion.route)) next();
  }, [completion, currentRoute, next, paused, step.advanceWhenReady, step.pointer]);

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
  const preferSidebar = completion.type === "manual" && (guide.id === "learning-hub" || guide.id === "folder-manager");
  const placement = placePanel(viewport, placementTarget, panelSize, isPractice || !!step.unobstructed, preferSidebar);
  const needsPointer = !ready && (alternative || completion.type === "click" || step.pointer);
  const pointer = showBackdrop && box && needsPointer ? cursorPlacement(box, viewport, placement) : undefined;
  const recover = onRecover && (wrongContext || viewerUnavailable || (guide.id === "pdf-annotation" && step.viewer && viewerReadOnly && step.id !== "pdf-viewer") || (guide.id === "learning-hub" && targetMissing &&
    !guideTarget("[data-guide-learning-tab]", true) && !guideTarget("[data-guide-target=learning-inbox-back]", true)));
  const scrollNames = { up: ["Lướt lên", "Scroll up"], down: ["Lướt xuống", "Scroll down"], left: ["Cuộn sang trái", "Scroll left"], right: ["Cuộn sang phải", "Scroll right"] };
  const scrollName = scrollDirection && scrollNames[scrollDirection][language === "vi" ? 0 : 1];
  const ScrollArrow = scrollDirection === "up" ? ArrowUp : scrollDirection === "down" ? ArrowDown : scrollDirection === "left" ? ArrowLeft : ArrowRight;
  const statusText = viewerUnavailable ? (language === "vi" ? "Tệp chưa đọc được. Hãy chọn lại tệp để tiếp tục." : "This file could not load. Choose it again to continue.")
    : recover ? (language === "vi" ? "Mở lại khu vực của bước này để tiếp tục." : "Reopen the area for this step to continue.")
    : practiceBoardMissing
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
    {scrollName && !ready && <div className="feature-guide-scroll-edge" data-direction={scrollDirection} aria-hidden="true">
      <ScrollArrow size={20}/>
    </div>}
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
        <div ref={copyRegion} className="feature-guide-copy">
          {scrollName && !ready && <div className="feature-guide-scroll-hint" data-direction={scrollDirection} role="status"><ScrollArrow size={16} aria-hidden="true"/>{scrollName}{language === "vi" ? " để thấy vùng được hướng dẫn" : " to find the highlighted area"}</div>}
          <p>{body}</p>
          {step.viewer && viewerKind === "pdf" && viewerReadOnly && <p>{language === "vi" ? "PDF này chỉ có quyền xem. Bạn có thể thu phóng hoặc mở rộng để đọc. Chọn một PDF của bạn để thực hành chú thích." : "You can zoom or expand this read-only PDF. Choose a PDF you own to practice annotating."}</p>}
          {guide.id === "document-library" && viewerKind && <p>{language === "vi" ? `Định dạng đang mở: ${viewerKind.toUpperCase()}.` : `Open format: ${viewerKind.toUpperCase()}.`}</p>}
          {isPractice && requiredActions.length > 0 && <div className="feature-guide-checklist" aria-label={language === "vi" ? "Danh sách thao tác cần hoàn thành" : "Required actions"}>
            {requiredActions.map(action => <div className={actionNames.includes(action.id) ? "complete" : ""} key={action.id}><span>{actionNames.includes(action.id) ? <Check size={13}/> : <i/>}</span><small>{language === "vi" ? action.labelVi : action.labelEn}</small></div>)}
          </div>}
          {(decisionError || (!scrollName && statusText)) && <div className={`feature-guide-status ${ready ? "ready" : ""}`} role="status">{decisionError || statusText}</div>}
          <div className="feature-guide-progress" aria-label={`${stepIndex + 1}/${guide.steps.length}`}><i><b style={{ width: `${((stepIndex + 1) / guide.steps.length) * 100}%` }}/></i></div>
        </div>
        {step.acceptExistingResult && !ready && <button type="button" className="secondary-button" onClick={advanceAfterClick}>
          {language === "vi" ? "Đã có kết quả hoặc muốn dùng mẫu" : "I have results or want to use a sample"}
        </button>}
        {recover && <button type="button" className="secondary-button" onClick={() => {
          viewerSession.current = null;
          selectedDocument.current = null;
          onRecover(step);
          if (guide.id !== "learning-hub") setStepIndex(0);
        }}>
          {language === "vi" ? (guide.id === "learning-hub" ? "Mở lại Không gian học tập" : viewerReadOnly ? "Chọn PDF của tôi" : "Mở lại khu vực") : (guide.id === "learning-hub" ? "Reopen Learning Space" : viewerReadOnly ? "Choose one of my PDFs" : "Reopen this area")}
        </button>}
        {step.viewer && ready && viewerKind === "pdf" && !viewerReadOnly && onOpenPdfGuide && <button type="button" className="secondary-button" onClick={() => {
          const viewer = guideScope(viewerSession.current, selectedDocument.current);
          if (viewer instanceof HTMLElement) onOpenPdfGuide(viewer);
        }}>{language === "vi" ? "Đọc và chú thích PDF" : "Read and annotate PDF"}</button>}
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

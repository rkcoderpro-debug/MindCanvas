// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quizGuideExample, flashcardGuideExample } from "./featureGuideExamples";
import { parseQuizImport } from "./quiz";
import { parseManualFlashcardsDraft } from "./manualAi";
import { GUIDE_ACTION_EVENT, GUIDE_CONTENT_VERSION, GUIDE_DEFINITIONS, emitGuideAction, finishGuide, guideForTrigger, markGuideStarted, mergeGuideProgress, pageHelpIsUnlocked, practiceActionsForGuide, readGuideProgress, resetGuideProgress } from "./featureGuides";

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key), clear: () => storage.clear() } });
});
afterEach(() => storage.clear());

describe("feature guides", () => {
  it("keeps a stable guide registry with first-use triggers and demos", () => {
    expect(GUIDE_CONTENT_VERSION).toBe("v5.10.1");
    expect(GUIDE_DEFINITIONS.length).toBeGreaterThanOrEqual(8);
    expect(guideForTrigger("canvas")?.id).toBe("canvas-controls");
    expect(guideForTrigger("documents")?.id).toBe("folder-manager");
    expect(GUIDE_DEFINITIONS.every(guide => guide.demo && (!guide.gifSrc || guide.gifSrc.endsWith(".gif")))).toBe(true);
    expect(GUIDE_DEFINITIONS.slice(0, 3).map(guide => guide.id)).toEqual(["create-quiz", "create-flashcards", "create-takenote"]);
    expect(GUIDE_DEFINITIONS.filter(guide => guide.id === "document-tools" || guide.id === "pdf-annotation")).toHaveLength(1);
    expect(GUIDE_DEFINITIONS.find(guide => guide.id === "ai-workflow")).toBeUndefined();
    expect(GUIDE_DEFINITIONS.every(guide => guide.steps.length >= 3)).toBe(true);
    expect(practiceActionsForGuide("canvas-controls").length).toBeGreaterThan(0);
    expect(GUIDE_DEFINITIONS.find(guide => guide.id === "lab-simulation")?.steps[0].target).toBe(".nav-learning");
    const canvas = guideForTrigger("canvas")!;
    expect(canvas.steps[0].preparePractice).toBe(true);
    expect(canvas.steps[1].completion?.type).toBe("action");
    expect(canvas.steps.find(step => step.target === '[data-tool="rect"]')?.alternatives?.some(step => step.target.includes("more-tools"))).toBe(true);
    expect(guideForTrigger("workspace")?.steps[0].completion?.type).toBe("manual");
    expect(GUIDE_DEFINITIONS.find(guide => guide.id === "learning-hub")?.steps.some(step => step.target === '.learning-space button[data-guide-tab="music"]')).toBe(true);
    expect(GUIDE_DEFINITIONS.find(guide => guide.id === "folder-manager")?.steps.map(step => step.target)).toContain(".files-new-menu > summary");
    expect(GUIDE_DEFINITIONS.find(guide => guide.id === "pdf-annotation")?.steps.slice(0, 2).map(step => step.target)).toEqual([
      ".manager-documents",
      '.document-library-list button[data-document-kind="pdf"]',
    ]);
    expect(GUIDE_DEFINITIONS.find(guide => guide.id === "tool-hold-shortcuts")?.steps.slice(0, 4).map(step => step.target)).toEqual([
      ".workspace-nav-row > button:first-child",
      ".workspace-create-button",
      ".guide-project-name-input",
      ".guide-project-create-submit",
    ]);
  });

  it("publishes explicit action events for practice verification", () => {
    const listener = vi.fn();
    window.addEventListener(GUIDE_ACTION_EVENT, listener);
    emitGuideAction("lab:run", { source: "test" });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.objectContaining({ name: "lab:run" }) }));
    window.removeEventListener(GUIDE_ACTION_EVENT, listener);
  });

  it("persists activated state per owner and can reset one guide", () => {
    markGuideStarted("user-a", "canvas-controls");
    expect(readGuideProgress("user-a")["canvas-controls"]?.status).toBe("active");
    expect(readGuideProgress("user-b")["canvas-controls"]).toBeUndefined();
    finishGuide("user-a", "canvas-controls", "completed");
    expect(readGuideProgress("user-a")["canvas-controls"]?.status).toBe("completed");
    expect(pageHelpIsUnlocked(readGuideProgress("user-a"), "canvas")).toBe(true);
    expect(pageHelpIsUnlocked(readGuideProgress("user-a"), "workspace")).toBe(true);
    resetGuideProgress("user-a", "canvas-controls");
    expect(readGuideProgress("user-a")["canvas-controls"]?.status).toBe("unseen");
  });

  it("merges cloud progress without downgrading completed or skipped guides or affecting another owner", () => {
    finishGuide("user-a", "canvas-controls", "completed");
    finishGuide("user-a", "folder-manager", "skipped");
    mergeGuideProgress("user-a", {
      "canvas-controls": { status: "skipped" }, "folder-manager": { status: "active" },
      "workspace-navigation": { status: "skipped" }, "pdf-annotation": { status: "completed" },
    });
    expect(readGuideProgress("user-a")).toMatchObject({
      "canvas-controls": { status: "completed" }, "folder-manager": { status: "skipped" },
      "workspace-navigation": { status: "skipped" }, "pdf-annotation": { status: "completed" },
    });
    expect(readGuideProgress("user-b")).toEqual({});
  });

  it("carries completed guides across releases without replaying them, while reset wins", () => {
    storage.set("mindcanvas:feature-guides:v5.10:guest", JSON.stringify({
      "workspace-navigation": { status: "completed", completedAt: "2026-09-21T00:00:00.000Z" },
    }));
    expect(pageHelpIsUnlocked(readGuideProgress(null), "workspace")).toBe(true);
    resetGuideProgress(null, "workspace-navigation");
    expect(readGuideProgress(null)["workspace-navigation"]?.status).toBe("unseen");
    expect(pageHelpIsUnlocked(readGuideProgress(null), "workspace")).toBe(true);
  });
  it("imports the practice examples through the normal result validators", () => {
    expect(parseQuizImport(quizGuideExample).questions).toHaveLength(3);
    expect(parseManualFlashcardsDraft(flashcardGuideExample).cards).toHaveLength(3);
  });

  it("merges PDF guide progress without replaying completions or treating one skip as two", () => {
    const key = `mindcanvas:feature-guides:${GUIDE_CONTENT_VERSION}:guest`;
    const set = (entries: object) => localStorage.setItem(key, JSON.stringify(entries));
    set({ "document-tools": { status: "completed" }, "pdf-annotation": { status: "skipped" } });
    expect(readGuideProgress(null)["pdf-annotation"]?.status).toBe("completed");
    resetGuideProgress(null, "pdf-annotation");
    expect(readGuideProgress(null)["pdf-annotation"]?.status).toBe("unseen");
    set({ "pdf-annotation": { status: "skipped" } });
    expect(readGuideProgress(null)["pdf-annotation"]).toBeUndefined();
    set({ "document-tools": { status: "skipped" }, "pdf-annotation": { status: "skipped" } });
    expect(readGuideProgress(null)["pdf-annotation"]?.status).toBe("skipped");
    expect(readGuideProgress("another-account")["pdf-annotation"]).toBeUndefined();
  });
});

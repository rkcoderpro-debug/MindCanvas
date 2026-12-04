// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FeatureGuideManager from "./FeatureGuideManager";
import { GUIDE_CONTENT_VERSION, readGuideProgress, requestFeatureGuide, type FeatureGuideEntryId } from "../lib/featureGuides";
import { claimFeatureGuide, saveFeatureGuide } from "../lib/featureGuideCloud";

vi.mock("../lib/featureGuideCloud", () => ({ claimFeatureGuide: vi.fn(), saveFeatureGuide: vi.fn(), syncFeatureGuides: async () => {} }));

vi.mock("./FeatureGuideOverlay", () => ({ default: ({ guide, onSkip, onComplete, initialStep, expectedDocumentId, expectedViewerSessionId }: any) =>
  <><button data-testid="guide" data-step={initialStep} data-document-id={expectedDocumentId ?? ""} data-viewer-session-id={expectedViewerSessionId ?? ""} onClick={onSkip}>{guide.id}</button>
    <button data-testid="complete" aria-label="complete" onClick={onComplete}/></> }));
vi.mock("./FeatureGuideCelebration", () => ({ default: () => null }));
let root: Root;
let host: HTMLDivElement;
let surface: HTMLDivElement;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  localStorage.clear();
  window.history.replaceState(null, "", "/?workspace=1");
  vi.mocked(claimFeatureGuide).mockReset().mockResolvedValue(true);
  vi.mocked(saveFeatureGuide).mockReset().mockResolvedValue(undefined);
  host = document.createElement("div"); document.body.append(host);
  surface = document.createElement("div"); document.body.append(surface);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove(); surface.remove(); vi.useRealTimers();
});

for (const id of ["workspace-navigation", "canvas-controls", "learning-hub", "folder-manager"]) {
  for (const status of ["skipped", "completed", "active"]) {
    it(`manually opens ${id} with stored ${status} progress and allows replay after closing`, async () => {
      localStorage.setItem(`mindcanvas:feature-guides:${GUIDE_CONTENT_VERSION}:guest`, JSON.stringify({ [id]: { status } }));
      const consumed = vi.fn();
      await act(async () => root.render(<FeatureGuideManager ownerId={null} manualGuideId={id} onManualConsumed={consumed}/>));
      await act(async () => vi.advanceTimersByTime(2000));
      expect(host.textContent).toBe(id);
      expect(consumed).toHaveBeenCalledTimes(1);
      // Mounting and missing targets must never mark a guide skipped.
      expect(readGuideProgress(null)[id]?.status).toBe(status);
      await act(async () => root.render(<FeatureGuideManager ownerId={null}/>));
      await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
      await act(async () => root.render(<FeatureGuideManager ownerId={null} manualGuideId={id}/>));
      await act(async () => vi.advanceTimersByTime(2000));
      expect(host.textContent).toBe(id);
    });
  }
}

const render = (props: Partial<ComponentProps<typeof FeatureGuideManager>> = {}) =>
  act(async () => root.render(<FeatureGuideManager key={props.ownerId ?? "owner"} ownerId="owner" trigger="workspace" {...props}/>));
const guideButton = () => host.querySelector<HTMLButtonElement>("[data-testid=guide]");
const tick = (ms = 240) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const entry = (id: FeatureGuideEntryId, context?: Parameters<typeof requestFeatureGuide>[1]) =>
  act(async () => requestFeatureGuide(id, context));
const target = (html: string) => {
  surface.innerHTML = html;
  for (const node of surface.querySelectorAll("*")) node.getBoundingClientRect = () => ({ width: 120, height: 40 }) as DOMRect;
};
const workspace = '<div class="home-controls"><input class="search-field"></div>';
const folders = '<div class="workspace-folder-area" data-guide-files-view="folder"></div>';

it.each([
  ["workspace-navigation", "workspace", workspace, 0],
  ["canvas-controls", "canvas", '<svg class="canvas-svg"></svg>', 0],
  ["learning-hub", "learning", '<div class="learning-space-home-content"></div>', 1],
  ["folder-manager", "documents", folders, 1],
  ["document-library", "documents", '<div class="workspace-folder-area" data-guide-files-view="all"></div>', 1],
  ["lab-simulation", "learning", '<dialog open class="lab-editor-dialog"></dialog>', 3],
  ["create-quiz", "learning", '<dialog open class="quiz-studio-dialog"></dialog>', 1],
  ["create-flashcards", "learning", '<dialog open class="flashcard-deck-dialog"></dialog>', 1],
  ["create-flashcards", "learning", '<dialog open class="flashcard-studio"></dialog>', 3],
  ["create-takenote", "learning", '<div class="takenote-builder"></div>', 1],
] as const)("starts %s at the appropriate step (%s, %s)", async (id, trigger, html, step) => {
  target(html);
  await render({ trigger, activeBoardId: "board" });
  await tick();
  expect(guideButton()).toBeNull();
  await entry(id, id === "canvas-controls" ? { boardId: "board" } : undefined);
  await tick();
  expect(guideButton()?.textContent).toBe(id);
  expect(guideButton()?.dataset.step).toBe(String(step));
  expect(claimFeatureGuide).toHaveBeenCalledTimes(1);
});

it("starts a PDF guide only for the exact mounted and ready viewer", async () => {
  await render({ trigger: "viewer" });
  target('<section class="document-viewer" data-document-id="current" data-document-kind="pdf" data-viewer-session-id="pdf-session" data-guide-viewer="loading"></section>');
  await entry("pdf-annotation", { documentId: "old", viewerSessionId: "old-session", kind: "pdf" });
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
  await entry("pdf-annotation", { documentId: "current", viewerSessionId: "pdf-session", kind: "pdf" });
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
  surface.querySelector<HTMLElement>("section")!.dataset.guideViewer = "ready";
  await tick();
  expect(guideButton()?.dataset.documentId).toBe("current");
  expect(guideButton()?.dataset.viewerSessionId).toBe("pdf-session");
});

it("waits for the feature, remembers Skip after remount, and starts a different guide", async () => {
  await render();
  await entry("workspace-navigation");
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
  target(workspace);
  await tick();
  await act(async () => guideButton()!.click());
  expect(readGuideProgress("owner")["workspace-navigation"]?.status).toBe("skipped");
  expect(saveFeatureGuide).toHaveBeenCalledWith("owner", "workspace-navigation", "skipped");
  await act(async () => root.unmount());
  root = createRoot(host);
  await render();
  await entry("workspace-navigation");
  await tick();
  expect(guideButton()).toBeNull();
  await render({ trigger: "documents" });
  target(folders);
  await entry("folder-manager");
  await tick();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-testid=complete]")!.click());
  expect(readGuideProgress("owner")["folder-manager"]?.status).toBe("completed");
  await entry("folder-manager");
  await tick();
  expect(claimFeatureGuide).toHaveBeenCalledTimes(2);
});

it("does not claim an automatic guide for a guest or when autoplay is disabled", async () => {
  target(workspace);
  await render({ ownerId: null });
  await entry("workspace-navigation");
  await tick();
  await render({ autoplay: false });
  await entry("workspace-navigation");
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
});

it("keeps the feature usable if another tab claimed the guide or the request fails", async () => {
  target(workspace);
  vi.mocked(claimFeatureGuide).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("offline"));
  await render();
  await entry("workspace-navigation");
  await tick();
  await entry("workspace-navigation");
  await tick();
  expect(guideButton()).toBeNull();
  expect(readGuideProgress("owner")["workspace-navigation"]).toBeUndefined();
  await entry("workspace-navigation");
  await tick();
  expect(guideButton()?.textContent).toBe("workspace-navigation");
});

it.each(["new route", "closed dialog", "new account"] as const)("releases a delayed claim on %s", async reason => {
  target('<dialog open class="quiz-studio-dialog"></dialog>');
  let resolveClaim!: (ok: boolean) => void;
  vi.mocked(claimFeatureGuide).mockImplementationOnce(() => new Promise(resolve => { resolveClaim = resolve; }));
  await render({ trigger: "learning" });
  await entry("create-quiz");
  await tick();
  const attempt = vi.mocked(claimFeatureGuide).mock.calls[0][2];
  if (reason === "new route") window.history.replaceState(null, "", "/?folders=all");
  if (reason === "closed dialog") surface.querySelector("dialog")!.removeAttribute("open");
  if (reason === "new account") await render({ ownerId: "other", trigger: "learning" });
  await act(async () => resolveClaim(true));
  expect(guideButton()).toBeNull();
  expect(saveFeatureGuide).toHaveBeenCalledWith("owner", "create-quiz", "cancelled", attempt);
  expect(readGuideProgress("owner")["create-quiz"]).toBeUndefined();
  expect(readGuideProgress("other")["create-quiz"]).toBeUndefined();
});


it("dismisses the Workspace guide when the user moves to My files", async () => {
  target(workspace);
  await render();
  await entry("workspace-navigation");
  await tick();
  expect(guideButton()?.textContent).toBe("workspace-navigation");
  await render({ trigger: "documents" });
  target(folders);
  expect(guideButton()).toBeNull();
  await entry("folder-manager");
  await tick();
  expect(guideButton()?.textContent).toBe("folder-manager");
});

it("drops a navigation request that was superseded before the feature mounted", async () => {
  await render({ trigger: "documents" });
  await entry("folder-manager");
  window.history.replaceState(null, "", "/?workspace=1&view=guides");
  await tick();
  target(folders);
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
  expect(guideButton()).toBeNull();
});

it("does not reserve a guide behind an unrelated dialog", async () => {
  target(workspace + "<dialog open></dialog>");
  await render();
  await entry("workspace-navigation");
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
  surface.querySelector("dialog")!.remove();
  await tick();
  expect(guideButton()?.textContent).toBe("workspace-navigation");
});

it("keeps an explicit Workspace request when leaving Canvas removes its URL parameter", async () => {
  window.history.replaceState(null, "", "/?workspace=1&canvas=123");
  await render({ trigger: "canvas" });
  await entry("workspace-navigation");
  await tick();
  expect(claimFeatureGuide).not.toHaveBeenCalled();
  window.history.replaceState(null, "", "/?workspace=1");
  target(workspace);
  await render({ trigger: "workspace" });
  await tick();
  expect(guideButton()?.textContent).toBe("workspace-navigation");
});

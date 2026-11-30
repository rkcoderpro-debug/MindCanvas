// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FeatureGuideOverlay from "./FeatureGuideOverlay";
import { GUIDE_ACTION_EVENT, type GuideDefinition } from "../lib/featureGuides";

let host: HTMLDivElement;
let root: Root;

function rect() {
  return { left: 100, top: 80, width: 120, height: 36, right: 220, bottom: 116, x: 100, y: 80, toJSON: () => ({}) } as DOMRect;
}

function guide(steps: GuideDefinition["steps"], id = "test-guide"): GuideDefinition {
  return { id, category: "canvas", titleVi: "Hướng dẫn", titleEn: "Guide", summaryVi: "", summaryEn: "", demo: "canvas", steps, gifSrc: "/guides/test.gif" };
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe("FeatureGuideOverlay strict completion", () => {
  it("does not offer a bypass when a target is not present", async () => {
    const complete = vi.fn();
    const definition = guide([{ target: ".not-on-this-page", titleVi: "Mở khu vực", titleEn: "Open area", bodyVi: "", bodyEn: "" }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: complete, onSkip: vi.fn() })));
    const next = document.body.querySelector<HTMLButtonElement>(".feature-guide-next");
    expect(next).not.toBeNull();
    expect(next?.disabled).toBe(true);
    expect(document.body.textContent).toContain("Hãy mở đúng khu vực");
    expect(document.body.querySelector(".feature-guide-backdrop")).toBeNull();
    expect(document.body.querySelector(".feature-guide-target-missing")).not.toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it("advances only after the highlighted control is actually clicked", async () => {
    const complete = vi.fn();
    const definition = guide([{ target: ".real-target", titleVi: "Bấm nút", titleEn: "Click button", bodyVi: "", bodyEn: "" }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: complete, onSkip: vi.fn() })));
    const target = document.createElement("button"); target.className = "real-target"; target.textContent = "Open"; target.getBoundingClientRect = rect; host.append(target);
    await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 220)); });
    expect(document.body.querySelector(".feature-guide-next")).toBeNull();
    expect(document.body.querySelector(".feature-guide-cursor")).not.toBeNull();
    expect(document.body.querySelector(".feature-guide-focus")?.getAttribute("data-spotlight")).toBe("full-region");
    expect(document.body.querySelector(".feature-guide-target-hint")).toBeNull();
    const other = document.createElement("button");
    host.append(other);
    await act(async () => { other.click(); await new Promise(resolve => window.setTimeout(resolve, 120)); });
    expect(complete).not.toHaveBeenCalled();
    await act(async () => { target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); await new Promise(resolve => window.setTimeout(resolve, 220)); });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("keeps an action step complete after its dialog target unmounts", async () => {
    const complete = vi.fn();
    const definition = guide([{ target: ".create-submit", completion: { type: "action", actions: [{ id: "created", labelVi: "Đã tạo", labelEn: "Created" }] }, titleVi: "Tạo", titleEn: "Create", bodyVi: "", bodyEn: "" }]);
    const target = document.createElement("button"); target.className = "create-submit"; target.getBoundingClientRect = rect; host.append(target);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: complete, onSkip: vi.fn() })));
    await act(async () => { window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "created" } })); target.remove(); await new Promise(resolve => window.setTimeout(resolve, 220)); });
    const next = document.body.querySelector<HTMLButtonElement>(".feature-guide-next")!;
    expect(next.disabled).toBe(false);
    expect(document.body.textContent).toContain("Đã hoàn tất bước");
    await act(async () => next.click());
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("jumps past a stale input step when creation completes directly", async () => {
    const definition = guide([
      { target: ".name-input", completion: { type: "input", selector: ".name-input", minLength: 1 }, titleVi: "Tên", titleEn: "Name", bodyVi: "", bodyEn: "" },
      { target: ".create-submit", completion: { type: "action", actions: [{ id: "created", labelVi: "Đã tạo", labelEn: "Created" }] }, titleVi: "Tạo", titleEn: "Create", bodyVi: "", bodyEn: "" },
      { target: ".after-create", titleVi: "Tiếp theo", titleEn: "Next", bodyVi: "", bodyEn: "" },
    ]);
    const input = document.createElement("input"); input.className = "name-input"; input.value = "Canvas mới"; input.getBoundingClientRect = rect;
    const submit = document.createElement("button"); submit.className = "create-submit"; submit.getBoundingClientRect = rect;
    host.append(input, submit);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: vi.fn(), onSkip: vi.fn() })));
    await act(async () => { window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "created" } })); input.remove(); submit.remove(); await new Promise(resolve => window.setTimeout(resolve, 160)); });
    expect(document.body.querySelector(".feature-guide-progress")?.getAttribute("aria-label")).toBe("3/3");
  });

  it("keeps the PDF guide on PDF when DOCX is listed first", async () => {
    const complete = vi.fn();
    const definition = guide([
      { target: '.document-file-table .file-row[data-document-kind="pdf"]', completion: { type: "action", actions: [{ id: "documents:open:pdf", labelVi: "Mở PDF", labelEn: "Open PDF" }] }, titleVi: "Mở PDF", titleEn: "Open PDF", bodyVi: "", bodyEn: "" },
      { target: ".document-fullscreen-toggle", titleVi: "Toàn màn hình", titleEn: "Fullscreen", bodyVi: "", bodyEn: "" },
    ], "pdf-annotation");
    const table = document.createElement("div"); table.className = "document-file-table";
    const docx = document.createElement("div"); docx.className = "file-row"; docx.dataset.documentKind = "docx"; docx.getBoundingClientRect = rect;
    const pdf = document.createElement("div"); pdf.className = "file-row"; pdf.dataset.documentKind = "pdf"; pdf.getBoundingClientRect = rect;
    table.append(docx, pdf); host.append(table);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: complete, onSkip: vi.fn() })));
    await act(async () => { window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "documents:open" } })); await new Promise(resolve => window.setTimeout(resolve, 160)); });
    expect(document.body.querySelector(".feature-guide-progress")?.getAttribute("aria-label")).toBe("1/2");
    await act(async () => { window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "documents:open:pdf", payload: { kind: "pdf" } } })); await new Promise(resolve => window.setTimeout(resolve, 160)); });
    expect(document.body.querySelector(".feature-guide-progress")?.getAttribute("aria-label")).toBe("2/2");
  });

  it("requires every declared practice action before completing", async () => {
    const complete = vi.fn();
    const definition = guide([{ kind: "practice", titleVi: "Thực hành", titleEn: "Practice", bodyVi: "", bodyEn: "", completion: { type: "manual", actions: [{ id: "one", labelVi: "Một", labelEn: "One" }, { id: "two", labelVi: "Hai", labelEn: "Two" }] } }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: complete, onSkip: vi.fn() })));
    expect(document.body.querySelector(".feature-guide-backdrop")).toBeNull();
    expect(document.body.querySelector(".feature-guide-practice-panel")).not.toBeNull();
    const next = () => document.body.querySelector<HTMLButtonElement>(".feature-guide-next")!;
    expect(next().disabled).toBe(true);
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "one" } })));
    expect(next().disabled).toBe(true);
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "two" } })));
    expect(next().disabled).toBe(false);
    await act(async () => next().click());
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("ignores actions from an older guide session", async () => {
    const definition = guide([{ kind: "practice", titleVi: "Phiên", titleEn: "Session", bodyVi: "", bodyEn: "", completion: { type: "manual", actions: [{ id: "fresh", labelVi: "Mới", labelEn: "Fresh" }] } }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, guideSessionId: "guide-new", onComplete: vi.fn(), onSkip: vi.fn() })));
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "fresh", guideSessionId: "guide-old" } })));
    expect(document.body.querySelector(".feature-guide-next")?.getAttribute("disabled")).not.toBeNull();
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "fresh", guideSessionId: "guide-new" } })));
    expect(document.body.querySelector(".feature-guide-next")?.getAttribute("disabled")).toBeNull();
  });

  it("ignores PDF actions from another document or viewer session", async () => {
    const definition = guide([{ kind: "practice", titleVi: "Vẽ", titleEn: "Draw", bodyVi: "", bodyEn: "", completion: { type: "manual", actions: [{ id: "pdf:draw", labelVi: "Đã vẽ", labelEn: "Drawn" }] } }], "pdf-annotation");
    await act(async () => root.render(createElement(FeatureGuideOverlay, {
      guide: definition,
      guideSessionId: "guide-current",
      expectedDocumentId: "doc-current",
      expectedViewerSessionId: "viewer-current",
      expectedDocumentKind: "pdf",
      onComplete: vi.fn(),
      onSkip: vi.fn(),
    })));
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "pdf:draw", guideSessionId: "guide-current", payload: { documentId: "doc-old", viewerSessionId: "viewer-old", kind: "pdf" } } })));
    expect(document.body.querySelector(".feature-guide-next")?.getAttribute("disabled")).not.toBeNull();
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "pdf:draw", guideSessionId: "guide-current", payload: { documentId: "doc-current", viewerSessionId: "viewer-current", kind: "pdf" } } })));
    expect(document.body.querySelector(".feature-guide-next")?.getAttribute("disabled")).toBeNull();
  });

  it("requires an explicit keep-or-trash choice for a practice canvas", async () => {
    const complete = vi.fn();
    const decision = vi.fn().mockRejectedValueOnce(new Error("Save failed"));
    const definition = guide([{ kind: "practice", titleVi: "Canvas", titleEn: "Canvas", bodyVi: "", bodyEn: "", completion: { type: "manual", actions: [{ id: "one", labelVi: "Một", labelEn: "One" }] } }], "canvas-controls");
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, practiceResourceId: "practice-1", onPracticeDecision: decision, onComplete: complete, onSkip: vi.fn() })));
    await act(async () => window.dispatchEvent(new CustomEvent(GUIDE_ACTION_EVENT, { detail: { name: "one" } })));
    const keep = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Giữ canvas");
    expect(keep).not.toBeUndefined();
    expect(keep?.disabled).toBe(false);
    await act(async () => keep?.click());
    expect(document.body.querySelector(".feature-guide-status")?.textContent).toBe("Save failed");
    expect(complete).not.toHaveBeenCalled();
    await act(async () => keep?.click());
    expect(decision).toHaveBeenCalledWith("keep", "practice-1");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("shows no pointer on explanation steps and keeps Skip available", async () => {
    const skip = vi.fn();
    const button = document.createElement("button");
    button.className = "explanation";
    button.getBoundingClientRect = rect;
    const definition = guide([{ target: ".explanation", completion: { type: "manual" },
      titleVi: "Tìm project", titleEn: "Find a project", bodyVi: "", bodyEn: "" }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: vi.fn(), onSkip: skip })));
    await act(async () => { host.append(button); await new Promise(resolve => window.setTimeout(resolve, 160)); });
    expect(document.body.querySelector(".feature-guide-focus")).not.toBeNull();
    expect(document.body.querySelector(".feature-guide-cursor")).toBeNull();
    expect(document.body.querySelector<HTMLButtonElement>(".feature-guide-next")?.disabled).toBe(false);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(skip).toHaveBeenCalledOnce();
  });

  it("indicates the scrolling direction until the control is visible in its panel", async () => {
    const scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    scroller.getBoundingClientRect = () => ({ ...rect(), top: 80, bottom: 160, height: 80 });
    const button = document.createElement("button");
    button.className = "scroll-target";
    let top = 190;
    button.getBoundingClientRect = () => ({ ...rect(), top, bottom: top + 36 });
    scroller.append(button);
    const definition = guide([{ target: ".scroll-target", titleVi: "Đi tới nút", titleEn: "Find the button", bodyVi: "", bodyEn: "" }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: vi.fn(), onSkip: vi.fn() })));
    await act(async () => {
      host.append(scroller);
      scroller.dispatchEvent(new Event("scroll"));
    });
    const edge = () => document.querySelector<HTMLElement>(".feature-guide-scroll-edge");
    expect(edge()?.dataset.direction).toBe("down");
    await act(async () => {
      top = 20;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(edge()?.dataset.direction).toBe("up");
    await act(async () => {
      top = 92;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(edge()).toBeNull();
    expect(document.querySelector(".feature-guide-cursor")).not.toBeNull();
  });

  it("moves a clipped panel beside the highlighted area or to a readable corner", async () => {
    const definition = guide([{ target: ".large-guide-target", completion: { type: "manual" },
      titleVi: "Giới thiệu", titleEn: "Overview", bodyVi: "Nội dung cần hiển thị đầy đủ.", bodyEn: "Show the full description." }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: vi.fn(), onSkip: vi.fn() })));
    const panel = document.querySelector<HTMLElement>(".feature-guide-popover")!;
    const copy = panel.querySelector<HTMLElement>(".feature-guide-copy")!;
    Object.defineProperty(panel, "offsetHeight", { value: 125 });
    Object.defineProperties(copy, { clientHeight: { value: 25 }, scrollHeight: { value: 160 } });
    Object.defineProperty(copy.querySelector("p")!, "offsetHeight", { value: 95 });
    const target = document.createElement("div");
    target.className = "large-guide-target";
    let targetLeft = 300;
    target.getBoundingClientRect = () => ({ ...rect(), left: targetLeft, right: 990, width: 990 - targetLeft, top: 150, height: 510, bottom: 660 });
    await act(async () => {
      host.append(target);
      window.dispatchEvent(new Event("resize"));
    });
    expect(Number.parseFloat(panel.style.maxHeight)).toBeGreaterThan(195);
    expect(Number.parseFloat(panel.style.left) + Number.parseFloat(panel.style.width)).toBeLessThan(targetLeft);
    await act(async () => {
      targetLeft = 90;
      window.dispatchEvent(new Event("resize"));
    });
    expect(Number.parseFloat(panel.style.maxHeight)).toBeGreaterThan(195);
    expect(panel.querySelector(".feature-guide-next")).not.toBeNull();
  });

  it("points to More tools until the real tool is visible and selected", async () => {
    const complete = vi.fn();
    const hidden = document.createElement("button");
    hidden.dataset.tool = "rect";
    const more = document.createElement("button");
    more.className = "more";
    more.getBoundingClientRect = rect;
    const actual = document.createElement("button");
    actual.dataset.tool = "rect";
    actual.getBoundingClientRect = rect;
    more.onclick = () => { more.remove(); host.append(actual); };
    const definition = guide([{ target: '[data-tool="rect"]',
      titleVi: "Chọn hình", titleEn: "Choose shape", bodyVi: "", bodyEn: "",
      alternatives: [{ target: ".more", titleVi: "Mở công cụ", titleEn: "Open tools", bodyVi: "", bodyEn: "" }] }]);
    await act(async () => root.render(createElement(FeatureGuideOverlay, { guide: definition, onComplete: complete, onSkip: vi.fn() })));
    await act(async () => { host.append(hidden, more); await new Promise(resolve => window.setTimeout(resolve, 160)); });
    expect(document.body.querySelector(".feature-guide-root")?.getAttribute("aria-label")).toBe("Mở công cụ");
    await act(async () => { more.click(); await new Promise(resolve => window.setTimeout(resolve, 160)); });
    expect(complete).not.toHaveBeenCalled();
    expect(document.body.querySelector(".feature-guide-root")?.getAttribute("aria-label")).toBe("Chọn hình");
    await act(async () => { actual.click(); await new Promise(resolve => window.setTimeout(resolve, 120)); });
    expect(complete).toHaveBeenCalledOnce();
  });
});

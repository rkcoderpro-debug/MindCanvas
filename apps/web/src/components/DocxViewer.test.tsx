// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../lib/i18n";
import DocxViewer from "./DocxViewer";
import type { CanvasFrameZoomHandler } from "../lib/canvasFrameZoom";

const mocked = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("../lib/docxView", () => ({ DOCX_FRAME_HTML: "<!doctype html><html><body></body></html>", renderDocxView: mocked.render }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem("mindcanvas:language", "en");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  mocked.render.mockReset();
  mocked.render.mockImplementation(async (_bytes, body: HTMLElement) => {
    body.innerHTML = '<section>First</section><section>Second</section>';
    const pages = Array.from(body.children) as HTMLElement[];
    pages.forEach(page => { page.getBoundingClientRect = () => ({ width: 800 } as DOMRect); });
    Object.defineProperty(body.ownerDocument.body, "scrollHeight", { configurable: true, value: 2400 });
    return { pages, oversized: false };
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); });
const sample = "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,AA==";
async function mount(dataUrl = sample, onReady?: () => void, onCanvasZoom?: CanvasFrameZoomHandler) {
  await act(async () => root.render(<LanguageProvider><DocxViewer dataUrl={dataUrl} onReady={onReady} onCanvasZoom={onCanvasZoom}/></LanguageProvider>));
  await act(async () => host.querySelector("iframe")!.dispatchEvent(new Event("load")));
}

describe("Word document viewer controls", () => {
  it("shows pages and zoom controls in a script-disabled isolated iframe", async () => {
    const ready = vi.fn(); await mount(undefined, ready);
    expect(host.textContent).toContain("Page 1 / 2");
    expect(host.querySelector(".docx-fit-width")?.getAttribute("aria-label")).toBe("Fit width");
    expect(host.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(ready).toHaveBeenCalled();
    await act(async () => (Array.from(host.querySelectorAll("button")).find(button => button.textContent === "100%")!).click());
    expect(host.querySelector("iframe")?.style.transform).toBe("scale(1)");
    await act(async () => (host.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement).click());
    expect(host.querySelector("iframe")?.style.transform).toBe("scale(1.25)");
    expect(mocked.render.mock.calls.length).toBeLessThanOrEqual(2); // iframe load can occur twice in jsdom
  });

  it("relays modified wheel and Safari gestures only when embedded on the canvas", async () => {
    const zoom = vi.fn<CanvasFrameZoomHandler>();
    await mount(sample, undefined, zoom);
    const frame = host.querySelector("iframe")!;
    const body = frame.contentDocument!.body;
    const wheel = (modifiers: WheelEventInit) => {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -80, deltaMode: 0,
        clientX: frame.contentWindow!.innerWidth / 2, clientY: frame.contentWindow!.innerHeight / 2, ...modifiers });
      body.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const gesture = (type: string, scale: number) => {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: 12, clientY: 18 });
      body.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(wheel({})).toBe(false);
    expect(zoom).not.toHaveBeenCalled();
    expect(wheel({ ctrlKey: true })).toBe(true);
    expect(wheel({ metaKey: true })).toBe(true);
    expect(zoom).toHaveBeenCalledWith(frame, { kind: "wheel", x: .5, y: .5, deltaY: -80, deltaMode: 0 });
    expect(gesture("gesturestart", 1)).toBe(true);
    expect(gesture("gesturechange", 1.25)).toBe(true);
    expect(zoom).toHaveBeenLastCalledWith(frame, expect.objectContaining({ kind: "pinch", factor: 1.25 }));
    expect(gesture("gestureend", 1.25)).toBe(true);
    await act(async () => root.render(<LanguageProvider><DocxViewer dataUrl={sample}/></LanguageProvider>));
    expect(wheel({ ctrlKey: true })).toBe(false);
    expect(gesture("gesturestart", 1)).toBe(false);
    expect(zoom).toHaveBeenCalledTimes(3);
  });

  it("offers a retry when rendering fails", async () => {
    mocked.render.mockRejectedValue(new Error("Malformed XML"));
    await mount();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not display");
    mocked.render.mockImplementation(async (_bytes, body: HTMLElement) => {
      body.innerHTML = "<section>First</section><section>Second</section>";
      return { pages: Array.from(body.children), oversized: false };
    });
    await act(async () => (host.querySelector('[role="alert"] button') as HTMLButtonElement).click());
    expect(host.textContent).toContain("Page 1 / 2");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("does not report a disposed document as ready when a newer one finishes first", async () => {
    let finishOld: (value: unknown) => void = () => {};
    mocked.render.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    const ready = vi.fn(); await mount(undefined, ready);
    await act(async () => root.render(<LanguageProvider><DocxViewer dataUrl="data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,AQ==" onReady={ready}/></LanguageProvider>));
    const count = ready.mock.calls.length;
    await act(async () => finishOld({ pages: [], oversized: false }));
    expect(ready).toHaveBeenCalledTimes(count);
    expect(host.textContent).toContain("Page 1 / 2");
  });
});

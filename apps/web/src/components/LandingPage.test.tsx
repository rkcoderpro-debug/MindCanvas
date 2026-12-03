// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import LandingPage from "./LandingPage";
import LandingEditor from "./LandingEditor";
import { loadLandingEditor, saveLandingEditor, publishLandingLab, publishLandingShowcase } from "../lib/api";
vi.mock("../lib/api",()=>({publishLandingShowcase:vi.fn(), publishLandingLab:vi.fn(),loadLandingEditor:vi.fn(),saveLandingEditor:vi.fn()}));
vi.mock("../lib/landing",async original=>({
  ...await original<typeof import("../lib/landing")>(),
  readShowcases:async()=>[{slot:"canvas",title:"Bài học của tôi",description:"Hai nguồn trên canvas",media_path:"canvas/test.mp4"}],
  readLandingLab:async()=>null,
  videoUrl:(path?:string)=>path ? "/demo/"+path : undefined
}));
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(loadLandingEditor).mockResolvedValue({revision:0,draft:null,published:null,hasPrevious:false});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
it("keeps the published clip alongside the interactive lesson", async () => {
  await act(async () => root.render(<LandingPage/>));
  expect([...host.querySelectorAll(".landing-content > section")].map(element => element.id)).toEqual(["intro","canvas","quiz","lab","takenote","exam","files","music","features","creator"]);
  expect(host.querySelector("h1")?.textContent).toContain("Một canvas vô hạn.");
  expect(host.querySelector("#canvas h2")?.textContent).toBe("Bài học của tôi");
  expect(host.querySelector("details video")?.getAttribute("src")).toBe("/demo/canvas/test.mp4");
  expect(host.querySelector("details")?.open).toBe(false);
});
it("publishes the selected frame and keeps copy-only updates free of video uploads",async()=>{
  await act(async()=>root.render(<LandingEditor/>));
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/?view=intro");
  const select=host.querySelector("select")!;
  await act(async()=>{select.value="3";select.dispatchEvent(new Event("change",{bubbles:true}))});
  vi.mocked(publishLandingShowcase).mockResolvedValue({slot:"mindmap",title:"Nối các ý thành sơ đồ",description:"Sơ đồ",media_path:null});
  await act(async()=>{host.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))});
  const [slot,body]=vi.mocked(publishLandingShowcase).mock.calls[0];
  expect(slot).toBe("mindmap");
  expect(body.get("video")).toBeNull();
  expect(host.querySelector('.mc-edit [role="status"]')?.textContent).toContain("Đã đăng");
});

it("previews a local HTML file and only publishes on confirmation", async () => {
  await act(async () => root.render(<LandingEditor/>));
  const slots = host.querySelector("select")!;
  await act(async () => { slots.value = "5"; slots.dispatchEvent(new Event("change",{bubbles:true})); });
  const form = host.querySelector(".landing-admin-lab")!;
  const file = {name:"Đồ thị.html",size:100,arrayBuffer:async () => new TextEncoder().encode("<html><main>Bản xem thử</main><script>1</script></html>").buffer};
  const input = form.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", {value:[file]});
  await act(async () => input.dispatchEvent(new Event("change",{bubbles:true})));
  expect(form.querySelector("iframe")?.getAttribute("title")).toBe("Đồ thị");
  expect(publishLandingLab).not.toHaveBeenCalled();
  vi.mocked(publishLandingLab).mockResolvedValue({ok:true});
  const button = [...form.querySelectorAll("button")].find(element => element.textContent === "Đăng Lab")!;
  await act(async () => button.click());
  expect(publishLandingLab).toHaveBeenCalledWith({title:"Đồ thị",html:"<html><main>Bản xem thử</main><script>1</script></html>"});
});

it("saves and publishes the current revision explicitly from the new editor", async () => {
  await act(async () => root.render(<LandingEditor/>));
  vi.mocked(saveLandingEditor).mockImplementation(async (revision, action, content) =>
    ({ revision:revision + 1, draft:content, published:action === "publish" ? content : null, hasPrevious:false }));
  const hero = host.querySelector<HTMLTextAreaElement>(".intro-admin-fields textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(hero, "Làm quen với Canvas");
    hero.dispatchEvent(new Event("input", {bubbles:true}));
  });
  const button = (label: string) => [...host.querySelectorAll("button")].find(control => control.textContent === label)!;
  await act(async () => button("Lưu nháp").click());
  expect(saveLandingEditor).toHaveBeenLastCalledWith(0, "draft", expect.objectContaining({copy:{hero:expect.objectContaining({title:"Làm quen với Canvas"})}}));
  await act(async () => button("Xuất bản").click());
  expect(saveLandingEditor).toHaveBeenLastCalledWith(1, "publish", expect.objectContaining({copy:{hero:expect.objectContaining({title:"Làm quen với Canvas"})}}));
});

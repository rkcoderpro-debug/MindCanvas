// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect,it,vi } from "vitest";
import LandingPage from "./LandingPage";
import LandingEditor from "./LandingEditor";
import { publishLandingShowcase } from "../lib/api";
vi.mock("../lib/api",()=>({publishLandingShowcase:vi.fn()}));
vi.mock("../lib/landing",async original=>({
  ...await original<typeof import("../lib/landing")>(),
  readShowcases:async()=>[{slot:"canvas",title:"Bài học của tôi",description:"Hai nguồn trên canvas",media_path:"canvas/test.mp4"}],
  videoUrl:(path?:string)=>path ? "/demo/"+path : undefined
}));
it("shows all six scenes and loads the published clip on demand",async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<LandingPage/>));
  expect(host.querySelectorAll("section")).toHaveLength(6);
  expect(host.querySelector("h1")?.textContent).toBe("Bài học của tôi");
  expect(host.querySelector("video")).toBeNull();
  await act(async()=>host.querySelector("button")!.click());
  expect(host.querySelector("video")?.getAttribute("src")).toBe("/demo/canvas/test.mp4");
  await act(async()=>root.unmount());
});
it("publishes the selected frame and keeps copy-only updates free of video uploads",async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host=document.createElement("div"),root=createRoot(host);
  await act(async()=>root.render(<LandingEditor/>));
  const select=host.querySelector("select")!;
  await act(async()=>{select.value="3";select.dispatchEvent(new Event("change",{bubbles:true}))});
  vi.mocked(publishLandingShowcase).mockResolvedValue({slot:"mindmap",title:"Nối các ý thành sơ đồ",description:"Sơ đồ",media_path:null});
  await act(async()=>{host.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))});
  const [slot,body]=vi.mocked(publishLandingShowcase).mock.calls[0];
  expect(slot).toBe("mindmap");
  expect(body.get("video")).toBeNull();
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Đã đăng");
  await act(async()=>root.unmount());
});

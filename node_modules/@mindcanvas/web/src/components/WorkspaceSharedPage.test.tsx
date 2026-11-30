// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach,afterEach,it,expect,vi } from "vitest";
import { LanguageProvider } from "../lib/i18n";
import { WorkspaceShareError } from "../lib/workspaceSharing";
import WorkspaceSharedPage from "./WorkspaceSharedPage";
import { workspaceShareToken,workspaceShareTarget,workspaceShareUrl,rememberWorkspaceShareSignIn,restoreWorkspaceShareSignIn } from "../lib/workspaceShareLinks";
const stubs=vi.hoisted(()=>({open:vi.fn(),submit:vi.fn(),feedback:vi.fn(),challenge:vi.fn(),verify:vi.fn(),edit:vi.fn(),download:vi.fn()}));
vi.mock("../lib/workspaceSharing",async(original)=>{
  const impl=await original<typeof import("../lib/workspaceSharing")>();
  return {...impl,shareOpen:stubs.open,shareSubmit:stubs.submit,shareQuizFeedback:stubs.feedback,shareChallenge:stubs.challenge,shareVerify:stubs.verify,shareEdit:stubs.edit,shareDownload:stubs.download};
});
const token="a".repeat(48),resource="66000000-0000-4000-8000-000000000001";
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  host=document.createElement("div");document.body.append(host);root=createRoot(host);
  sessionStorage.clear();vi.clearAllMocks();window.history.replaceState({},"","/");
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();window.history.replaceState({},"","/");});
const button=(title:string)=>[...host.querySelectorAll("button")].find(b=>b.textContent?.trim()===title || b.getAttribute("aria-label")===title)!;
const changeSetting=async(position:number,value:string)=>{
  const select=host.querySelectorAll("select")[position];
  await act(async()=>{select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));});
};
const quiz={
  state:"ok",kind:"quiz",id:resource,title:"Abacus",role:"viewer",
  data:{questions:[
    {id:"a",prompt:"2+2?",options:["4","3","7","11"]},
    {id:"b",prompt:"3+3?",options:["4","6","7","11"]},
  ],description:"Shared arithmetic quiz",revision:"r"},
};
const answerAt=(position:number)=>document.querySelectorAll<HTMLButtonElement>(".quiz-options button")[position];
const fullQuiz=()=>document.querySelector("body > .activity-screen.activity-quiz");
const sessionButton=(label:string)=>[...fullQuiz()!.querySelectorAll("button")].find(b=>b.textContent?.trim()===label)!;
const result={
  score:2,total:2,answers:[{correct:0,explanation:"First explanation"},{correct:1,explanation:"Second explanation"}],
};

it("opens on quiz settings and starts a shuffled guest quiz fullscreen with answers revealed after submitting",async()=>{
  stubs.open.mockResolvedValue(quiz);
  stubs.submit.mockResolvedValue(result);
  const random=vi.spyOn(Math,"random").mockReturnValue(0);
  const login=vi.fn();
  try {
    await act(async()=>root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={false} onSignIn={login}/></LanguageProvider>));
    expect(host.textContent).toContain("Abacus");
    expect(host.textContent).toContain("Chọn cách học");
    expect(button("Chỉnh sửa quiz")).toBeUndefined();
    expect(document.querySelector(".quiz-question-card")).toBeNull();
    await changeSetting(0,"practice");
    await changeSetting(1,"random");
    await act(async()=>button("Bắt đầu quiz").click());
    expect(fullQuiz()?.querySelector(".quiz-question-card h2")?.textContent).toBe("3+3?");
    expect(fullQuiz()?.textContent).toContain("Luyện tập");
    await act(async()=>answerAt(1).click());
    await act(async()=>sessionButton("Câu tiếp").click());
    await act(async()=>answerAt(0).click());
    expect(stubs.feedback).not.toHaveBeenCalled();
    expect(fullQuiz()?.textContent).not.toContain("First explanation");
    await act(async()=>sessionButton("Nộp bài").click());
    expect(stubs.submit).toHaveBeenCalledWith(token,resource,"r",[0,1],expect.any(AbortSignal));
    expect(fullQuiz()?.querySelector(".quiz-answer-review article")?.textContent).toContain("Second explanation");
    expect(login).not.toHaveBeenCalled();
  } finally { random.mockRestore(); }
});

it("reveals only the selected question in learn mode and returns to settings on Back",async()=>{
  stubs.open.mockResolvedValue(quiz);
  stubs.feedback.mockResolvedValue({correct:0,explanation:"First explanation"});
  await act(async()=>root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={true} onSignIn={vi.fn()} inWorkspace/></LanguageProvider>));
  await act(async()=>button("Bắt đầu quiz").click());
  expect(sessionButton("Câu tiếp").disabled).toBe(true);
  await act(async()=>answerAt(1).click());
  expect(stubs.feedback).toHaveBeenCalledWith(token,resource,"r",0,2,1,expect.any(AbortSignal));
  expect(stubs.submit).not.toHaveBeenCalled();
  expect(fullQuiz()?.textContent).toContain("First explanation");
  expect(fullQuiz()?.textContent).not.toContain("Second explanation");
  expect(answerAt(1).disabled).toBe(true);
  expect(sessionButton("Câu tiếp").disabled).toBe(false);
  await act(async()=>{
    const popped=new Promise(resolve=>window.addEventListener("popstate",resolve,{once:true}));
    sessionButton("Về Quiz").click();
    await popped;
  });
  expect(fullQuiz()).toBeNull();
  expect(button("Bắt đầu quiz")).toBeTruthy();
  expect((host.querySelector("select") as HTMLSelectElement).value).toBe("learn");
});

it("automatically submits the current answers once when a shared mock exam expires",async()=>{
  stubs.open.mockResolvedValue(quiz);
  stubs.submit.mockResolvedValue(result);
  const now=Date.now();
  const clock=vi.spyOn(Date,"now").mockReturnValue(now);
  try {
    await act(async()=>root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={false} onSignIn={vi.fn()}/></LanguageProvider>));
    await changeSetting(0,"exam");
    await act(async()=>button("Bắt đầu quiz").click());
    expect(fullQuiz()?.querySelector(".quiz-exam-clock")?.textContent).toBe("00:02:00");
    await act(async()=>answerAt(0).click());
    clock.mockReturnValue(now+120_001);
    await act(async()=>new Promise(resolve=>setTimeout(resolve,310)));
    expect(stubs.submit).toHaveBeenCalledOnce();
    expect(stubs.submit).toHaveBeenCalledWith(token,resource,"r",[0,null],expect.any(AbortSignal));
    expect(fullQuiz()?.querySelector(".quiz-result")).not.toBeNull();
  } finally { clock.mockRestore(); }
});
it("asks for sign-in and withholds edit controls even on a public editor link",async()=>{
  stubs.open.mockResolvedValue({state:"ok",kind:"file",id:resource,title:"lecture.cpp",role:"viewer",signInToEdit:true,data:{size:123,revision:"r"}});
  const login=vi.fn();
  stubs.download.mockResolvedValue(new Blob(["text"], { type: "text/plain" }));
  await act(async()=>root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={false} onSignIn={login}/></LanguageProvider>));
  expect(button("Tải xuống")).toBeTruthy();
  expect(host.querySelector("input[type=file]")).toBeNull();
  await act(async()=>button("Đăng nhập để chỉnh sửa").click());
  expect(login).toHaveBeenCalledOnce();
});
it("uses the Flashcard tab's review card when opening a shared deck link", async () => {
  stubs.open.mockResolvedValue({ state: "ok", kind: "flashcard", id: resource, title: "Study deck", role: "viewer",
    data: [{ id: "one", front: "First card", back: "First answer", revision: "r1" },
      { id: "two", front: "Second card", back: "Second answer", revision: "r2" }] });
  await act(async () => root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={false} onSignIn={vi.fn()}/></LanguageProvider>));
  const review = host.querySelector(".workspace-shared-study.activity-flashcards")!;
  expect(review.querySelector(".review-card-text")?.textContent).toBe("First card");
  await act(async () => review.querySelector<HTMLButtonElement>(".show-answer")!.click());
  expect(review.querySelector(".review-card-text")?.textContent).toBe("First answer");
  await act(async () => button("Thẻ sau").click());
  expect(review.querySelector(".review-card-text")?.textContent).toBe("Second card");
});
it("returns OAuth to the same scoped link without putting its token in the query sent to the server",()=>{
  window.history.replaceState({},"",workspaceShareUrl(token,{kind:"file",id:resource}));
  rememberWorkspaceShareSignIn();
  window.history.replaceState({},"","/");
  restoreWorkspaceShareSignIn();
  expect(window.location.search).toBe("?view=shared");
  expect(window.location.search).not.toContain(token);
  expect(workspaceShareToken()).toBe(token);
  expect(workspaceShareTarget()).toEqual({kind:"file",id:resource});
});

it("opens nested study folders and runs a Lab from the scoped share link", async () => {
  const child = "66000000-0000-4000-8000-000000000002";
  const lab = "66000000-0000-4000-8000-000000000003";
  stubs.open.mockResolvedValueOnce({ state: "ok", kind: "learning_folder", id: resource, title: "Study", role: "viewer",
    data: [{ kind: "learning_folder", id: child, title: "Practice" }] });
  stubs.open.mockResolvedValueOnce({ state: "ok", kind: "learning_folder", id: child, title: "Practice", role: "viewer",
    data: [{ kind: "lab", id: lab, title: "Vector Lab" }] });
  stubs.open.mockResolvedValueOnce({ state: "ok", kind: "lab", id: lab, title: "Vector Lab", role: "viewer",
    data: { html: "<!doctype html><html><body><p>Vector example</p></body></html>", allowExternalResources: true, viewerConfig: {} } });
  await act(async () => root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={false} onSignIn={vi.fn()}/></LanguageProvider>));
  await act(async () => button("Practice").click());
  await act(async () => {
    await import("./LabViewer");
    button("Vector Lab").click();
  });
  expect(workspaceShareTarget()).toEqual({ kind: "lab", id: lab });
  expect(host.querySelector("iframe")).toBeNull();
  await vi.waitFor(() => expect(button("Cho phép tải thư viện và chạy")).toBeTruthy());
  await act(async () => button("Cho phép tải thư viện và chạy").click());
  expect(host.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  expect(host.querySelector("iframe")?.getAttribute("srcdoc")).toContain("Vector example");
});
it("offers retry without loading document bytes if the sharing service denies access", async () => {
  stubs.open.mockRejectedValueOnce(new WorkspaceShareError("SHARE_NOT_FOUND", 404));
  stubs.open.mockResolvedValueOnce({ state: "sign-in", audience: "friend" });
  const login = vi.fn();
  await act(async () => root.render(<LanguageProvider><WorkspaceSharedPage token={token} signedIn={false} onSignIn={login}/></LanguageProvider>));
  expect(host.querySelector("h1")?.textContent).toBe("Không mở được nội dung chia sẻ");
  expect(stubs.download).not.toHaveBeenCalled();
  await act(async () => button("Thử lại").click());
  expect(host.querySelector("h1")?.textContent).toBe("Đăng nhập để mở tài liệu");
  expect(stubs.download).not.toHaveBeenCalled();
});

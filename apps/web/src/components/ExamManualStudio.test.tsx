// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { buildDocxPackage, DEFAULT_PAGE } from "../lib/docxModel";
import ExamManualStudio from "./ExamManualStudio";
import { getStudioOriginal, loadStudioWorkspace, listStudioItems } from "../lib/examStudioStore";
import { readLocalBytes } from "../lib/examManualSource";
import { studioRawExam } from "../lib/examStudioTestData";
const api = vi.hoisted(() => ({ clipboard: vi.fn(), quota: vi.fn(), read: vi.fn(), analyze: vi.fn(), generate: vi.fn() }));
const share = vi.hoisted(() => ({ read: vi.fn(), publish: vi.fn(), revoke: vi.fn() }));
vi.mock("../lib/workspaceSharing", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/workspaceSharing")>(),
  readExamShareLink: share.read, publishExamShare: share.publish, revokeExamShare: share.revoke,
}));
vi.mock("../lib/aiSource", () => ({ writeClipboardText: api.clipboard }));
vi.mock("../lib/api", () => ({ consumeAiManualUsage: api.quota, readExamFile: api.read, analyzeExamSources: api.analyze, generateExamDraft: api.generate }));
vi.mock("../lib/examStore", () => ({ listSavedExams: async () => [] }));
vi.mock("./DocxViewer", () => ({ default: ({ dataUrl }: { dataUrl: string }) => <div data-testid="word-preview">{dataUrl}</div> }));
let host: HTMLDivElement, root: Root, owner: string, caseId = 0;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement("div"); document.body.append(host); root = createRoot(host); owner = `studio-case-${++caseId}`; localStorage.clear();
  Object.values(api).forEach(mock => mock.mockReset()); api.quota.mockResolvedValue({ ok: true }); api.clipboard.mockResolvedValue(undefined);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); vi.restoreAllMocks(); });
async function waitUntil(check: () => boolean) { for (let n = 0; n < 100; n++) { if (check()) return; await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); }); } expect(check()).toBe(true); }
async function mount(user = owner) { await act(async () => root.render(<ExamManualStudio key={user} owner={user} onAuto={() => {}}/>)); }
function button(text: string) { const found = Array.from(host.querySelectorAll("button")).find(button => button.textContent === text); expect(found, text).toBeTruthy(); return found!; }
async function click(text: string) { await act(async () => button(text).click()); await waitUntil(() => host.querySelector(".exam-manual-studio")?.getAttribute("aria-busy") !== "true"); }
async function input(selector: string, value: string) {
  const field = host.querySelector(selector) as HTMLInputElement; expect(field).toBeTruthy();
  await act(async () => { const prototype = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : field.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
}
async function upload(selector: string, file: File) {
  const field = host.querySelector(selector) as HTMLInputElement; Object.defineProperty(field, "files", { configurable: true, value: [file] }); await act(async () => field.dispatchEvent(new Event("change", { bubbles: true })));
  await waitUntil(() => host.querySelector(".exam-manual-studio")?.getAttribute("aria-busy") !== "true");
}
async function prepareOnline() { await mount(); await input('[aria-label="Chế độ đề Manual"]', "online"); await click("Theo chủ đềTự chọn số câu và thang điểm"); await input('[aria-label="Số câu đề tương tác"]', "5"); await upload('[aria-label="File tài liệu Manual"]', new File(["UNIQUE ORIGINAL BODY MUST NOT BE IN PROMPT"], "notes.txt")); await click("Sao chép prompt"); }
function response() { const raw = studioRawExam(); raw.questions[0].references![0].fileId = loadStudioWorkspace(owner).session!.sources[0].id; return raw; }
function noAuto() { expect(api.read).not.toHaveBeenCalled(); expect(api.analyze).not.toHaveBeenCalled(); expect(api.generate).not.toHaveBeenCalled(); }
it("Word path needs only original template and preferences, without JSON or OCR confirmation", async () => {
  await mount(); expect(host.querySelector('[aria-label="JSON đề tương tác"]')).toBeNull(); expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  await upload('[aria-label="File đề mẫu Manual"]', new File(["SOURCE CONTENT NEVER EMBEDDED"], "Midterm.pdf")); await input('[aria-label="Mức độ Manual"]', "hard"); await click("Sao chép prompt");
  const prompt = (host.querySelector('[aria-label="Prompt Studio"]') as HTMLTextAreaElement).value; expect(prompt).toContain("de-thi.docx"); expect(prompt).toContain("hard"); expect(prompt).not.toContain("SOURCE CONTENT NEVER EMBEDDED"); expect(api.quota).toHaveBeenCalledTimes(1); noAuto();
});
it("image and scanned-file sources go directly to external AI with no intermediate OCR step", async () => {
  await mount(); await upload('[aria-label="File đề mẫu Manual"]', new File(["image bytes"], "template.png")); await click("Sao chép prompt"); expect(host.querySelector('[aria-label="Prompt Studio"]')).toBeTruthy(); expect(host.textContent).not.toContain("[UNREADABLE]"); expect(host.querySelector('[aria-label="Prompt OCR Manual"]')).toBeNull(); noAuto();
});
it("imports a mixed JSON exam, previews without solutions and enters a dedicated runner", async () => {
  await prepareOnline(); expect(api.quota).not.toHaveBeenCalled(); await input('[aria-label="JSON đề tương tác"]', JSON.stringify(response())); await click("Nhập đề tương tác");
  expect(host.querySelector(".exam-studio-preview")?.textContent).toContain("Mixed practice"); expect(host.querySelector(".exam-studio-preview")?.textContent).not.toContain("SOLUTION"); expect(api.quota).toHaveBeenCalledTimes(1);
  await click("Làm bài trên MindCanvas"); await waitUntil(() => Array.from(host.querySelectorAll("button")).some(button => button.textContent === "Bắt đầu làm bài")); expect(host.querySelector('[aria-label="JSON đề tương tác"]')).toBeNull(); expect(host.textContent).not.toContain("SOLUTION"); noAuto();
});
it("retains invalid JSON and previous preview without spending another quota request", async () => {
  await prepareOnline(); await input('[aria-label="JSON đề tương tác"]', JSON.stringify(response())); await click("Nhập đề tương tác"); const before = host.querySelector(".exam-studio-preview")!.textContent;
  const bad = response(); bad.questions[0].options!.pop(); const text = JSON.stringify(bad); await input('[aria-label="JSON đề tương tác"]', text); await click("Nhập đề tương tác");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Câu 1"); expect((host.querySelector('[aria-label="JSON đề tương tác"]') as HTMLTextAreaElement).value).toBe(text); expect(host.querySelector(".exam-studio-preview")?.textContent).toBe(before); expect(api.quota).toHaveBeenCalledTimes(1); noAuto();
});
it("retries quota failures with the same identity and retains valid input", async () => {
  await prepareOnline(); const text = JSON.stringify(response()); api.quota.mockRejectedValueOnce(new Error("Quota exceeded")); await input('[aria-label="JSON đề tương tác"]', text); await click("Nhập đề tương tác"); expect(host.querySelector(".exam-studio-preview")).toBeNull(); expect((host.querySelector('[aria-label="JSON đề tương tác"]') as HTMLTextAreaElement).value).toBe(text);
  await click("Nhập đề tương tác"); expect(api.quota.mock.calls[1][0]).toBe(api.quota.mock.calls[0][0]); noAuto();
});
it("reimports the same result without resetting the stored exam revision or spending quota twice", async () => {
  await prepareOnline(); await input('[aria-label="JSON đề tương tác"]', JSON.stringify(response())); await click("Nhập đề tương tác"); const before = (await listStudioItems(owner))[0]; await click("Nhập đề tương tác"); const after = (await listStudioItems(owner))[0];
  expect(after.id).toBe(before.id); expect(after.kind === "online" && before.kind === "online" && after.exam.revision === before.exam.revision).toBe(true); expect(api.quota).toHaveBeenCalledTimes(1); noAuto();
});
it("restores pending prompt, JSON and original files for the owner but not another account", async () => {
  await prepareOnline(); await input('[aria-label="JSON đề tương tác"]', "{unfinished JSON"); const session = loadStudioWorkspace(owner).session!; await mount("other-studio-account"); expect((host.querySelector('[aria-label="Prompt Studio"]') as HTMLTextAreaElement).value).not.toContain(session.sources[0].id);
  await mount(owner); expect((host.querySelector('[aria-label="JSON đề tương tác"]') as HTMLTextAreaElement).value).toBe("{unfinished JSON"); expect((host.querySelector('[aria-label="Prompt Studio"]') as HTMLTextAreaElement).value).toBe(session.prompt); expect(await getStudioOriginal(owner, session.sources[0].id)).not.toBeNull(); noAuto();
});
it("imports two real DOCX files, preserves exact bytes and shows answers only through their button", async () => {
  await mount(); const base64 = await buildDocxPackage({ schemaVersion: 1, blocks: [{ type: "paragraph", style: "Normal", runs: [{ text: "Exam layout", fontFamily: "Times New Roman", fontSize: 12 }] }], page: DEFAULT_PAGE, warnings: [] }); const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0)).buffer;
  await upload('[aria-label="Word đề kết quả"]', new File([bytes], "de-thi.docx")); await upload('[aria-label="Word đáp án kết quả"]', new File([bytes], "dap-an-loi-giai.docx")); await click("Lưu & xem Word"); await waitUntil(() => !!host.querySelector('[data-testid="word-preview"]'));
  expect(button("Đáp án & lời giải Word").getAttribute("aria-expanded")).toBe("false"); await click("Đáp án & lời giải Word"); await waitUntil(() => !host.textContent?.includes("Đang mở Word")); expect(button("Xem đề Word").getAttribute("aria-expanded")).toBe("true");
  const item = (await listStudioItems(owner))[0]; expect(item.kind).toBe("word"); if (item.kind !== "word") throw new Error("wrong item"); const file = await getStudioOriginal(owner, item.examFileId); expect(new Uint8Array(await readLocalBytes(file!))).toEqual(new Uint8Array(bytes)); expect(api.quota).not.toHaveBeenCalled(); noAuto();
});
it("rejects a text file renamed DOCX and leaves the library unchanged", async () => { await mount(); await upload('[aria-label="Word đề kết quả"]', new File(["not a Word file"], "fake.docx")); await click("Lưu & xem Word"); expect(host.querySelector('[role="alert"]')).toBeTruthy(); expect(await listStudioItems(owner)).toHaveLength(0); noAuto(); });
it("reads a returned JSON file without uploading it to Auto endpoints", async () => { await prepareOnline(); await upload('[aria-label="File JSON tương tác"]', new File([JSON.stringify(response())], "result.json")); await click("Nhập đề tương tác"); expect(host.querySelector(".exam-studio-preview")?.textContent).toContain("Mixed practice"); noAuto(); });
it("validates the exact selected types and count before quota", async () => { await prepareOnline(); await input('[aria-label="Số câu đề tương tác"]', "6"); await click("Sao chép prompt"); await input('[aria-label="JSON đề tương tác"]', JSON.stringify(response())); await click("Nhập đề tương tác"); expect(host.querySelector('[role="alert"]')?.textContent).toContain("Cần 6 câu"); expect(api.quota).not.toHaveBeenCalled(); noAuto(); });
it("shows a live prompt without uploads and copies the latest preferences once per Word session", async () => {
  await mount(); expect(host.querySelector(".exam-result-view")).toBeNull(); expect(host.querySelector(".exam-result-empty")).toBeNull();
  expect((host.querySelector('[aria-label="Prompt Studio"]') as HTMLTextAreaElement).value).toContain("attach the original");
  expect(api.quota).not.toHaveBeenCalled(); await input('[aria-label="Mức độ Manual"]', "hard"); await click("Sao chép prompt");
  expect(api.clipboard.mock.calls[0][0]).toContain('"difficulty":"hard"'); expect(api.clipboard.mock.calls[0][0]).toContain("de-thi.docx"); expect(host.textContent).toContain("Đã sao chép prompt");
  await click("Sao chép prompt"); expect(api.quota).toHaveBeenCalledTimes(1); noAuto();
});
it("imports a no-upload exam and returns from the result without losing JSON", async () => {
  await mount(); await input('[aria-label="Chế độ đề Manual"]', "online"); await click("Theo chủ đềTự chọn số câu và thang điểm"); await input('[aria-label="Số câu đề tương tác"]', "5"); await click("Sao chép prompt");
  const raw = studioRawExam(); raw.questions.forEach(q => q.references = []);
  await input('[aria-label="JSON đề tương tác"]', JSON.stringify(raw)); await click("Nhập đề tương tác");
  expect(host.querySelector(".exam-result-view")?.hasAttribute("hidden")).toBe(false); expect(host.querySelector(".exam-builder-controls")?.hasAttribute("hidden")).toBe(true);
  await click("Thiết lập đề"); expect(host.querySelector(".exam-result-view")?.hasAttribute("hidden")).toBe(true);
  expect((host.querySelector('[aria-label="JSON đề tương tác"]') as HTMLTextAreaElement).value).toContain("schemaVersion"); noAuto();
});
it("retries Word quota with a stable ID and keeps unfinished JSON when prompt settings change", async () => {
  await mount(); api.quota.mockRejectedValueOnce(new Error("Quota exceeded")); await click("Sao chép prompt"); expect(api.clipboard).not.toHaveBeenCalled();
  const id = api.quota.mock.calls[0][0]; await click("Sao chép prompt"); expect(api.quota.mock.calls[1][0]).toBe(id); expect(api.clipboard).toHaveBeenCalledTimes(1);
  await input('[aria-label="Chế độ đề Manual"]', "online"); await click("Theo chủ đềTự chọn số câu và thang điểm"); await input('[aria-label="JSON đề tương tác"]', "{unfinished"); await input('[aria-label="Mức độ Manual"]', "easy"); await click("Sao chép prompt");
  expect((host.querySelector('[aria-label="JSON đề tương tác"]') as HTMLTextAreaElement).value).toBe("{unfinished"); noAuto();
});

it("requires a confirmed blueprint, then rejects an incomplete template exam before charging quota", async () => {
  await mount();
  await input('[aria-label="Chế độ đề Manual"]', "online");
  expect(host.querySelector('[aria-label="Số câu đề tương tác"]')).toBeNull();
  expect(button("Sao chép prompt").disabled).toBe(true);
  const plan = {
    schemaVersion: 1, sourceTitle: "Đề mẫu ôn tập", examCode: "111", variant: "KHTN", pages: "1–4",
    durationMinutes: 45, totalPoints: 1, markingSource: "source",
    sections: [{ title: "Phần I. Trả lời ngắn", questions: [
      { id: "p1-q1", number: "1", type: "short", points: .5, skill: "Đọc đồ thị", visualKinds: ["wave"], responseFormat: "digitCode" },
      { id: "p1-q2", number: "2", type: "short", points: .5, skill: "Mã đáp án", visualKinds: [], responseFormat: "digitCode" },
    ] }],
  };
  await input('[aria-label="JSON ma trận đề mẫu"]', JSON.stringify(plan));
  await click("Xem ma trận");
  expect(host.querySelector(".exam-template-review")?.textContent).toContain("Mã 111");
  expect(button("Sao chép prompt").disabled).toBe(true);
  await act(async () => (host.querySelector(".exam-template-review input") as HTMLInputElement).click());
  await click("Sao chép prompt");
  expect(api.clipboard.mock.calls.at(-1)?.[0]).toContain('"visualKinds":["wave"]');
  const result = {
    schemaVersion: 2, title: "Đề luyện đồ thị", totalPoints: 1, durationMinutes: 45,
    questions: plan.sections[0].questions.map(slot => ({
      ...slot, section: plan.sections[0].title, prompt: "Câu hỏi " + slot.id, answer: "135", acceptedAnswers: ["135"],
      explanation: "Lời giải", visuals: [],
    })),
  };
  await input('[aria-label="JSON đề tương tác"]', JSON.stringify(result));
  await click("Nhập đề tương tác");
  expect(host.querySelector(".exam-repair")?.textContent).toContain("thiếu minh họa");
  expect(api.quota).not.toHaveBeenCalled();

  const completed = { ...result, questions: result.questions.map((question, index) => index ? question : {
    ...question, visuals: [{ kind: "wave", caption: "Dạng sóng", alt: "Đồ thị sóng", xLabel: "x", yLabel: "u", cycles: 2, markers: [{ x: .125, label: "A" }] }],
  }) };
  await input('[aria-label="JSON đề tương tác"]', JSON.stringify(completed));
  await click("Nhập đề tương tác");
  expect(host.querySelector(".exam-studio-preview svg[aria-label='Đồ thị sóng']")).toBeTruthy();
  expect(api.quota).toHaveBeenCalledTimes(1);
});

it("creates, updates and revokes the same exam link from the imported exam preview", async () => {
  const token = "9".repeat(48);
  share.read.mockReset().mockResolvedValue(null);
  share.publish.mockReset().mockResolvedValue({ token, revision: "fixed-revision" });
  share.revoke.mockReset().mockResolvedValue(null);
  Object.defineProperties(window.HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } },
  });
  await prepareOnline();
  await input('[aria-label="JSON đề tương tác"]', JSON.stringify(response()));
  await click("Nhập đề tương tác");
  const [saved] = await listStudioItems(owner);
  await click("Chia sẻ đề");
  await waitUntil(() => !!host.querySelector("dialog[open]") && host.textContent!.includes("Tạo link chia sẻ"));
  expect(share.read.mock.calls[0][0]).toBe(saved.id);
  await click("Tạo link chia sẻ");
  await waitUntil(() => !!host.querySelector('[aria-label="Link làm đề thi"]'));
  const link = host.querySelector<HTMLInputElement>('[aria-label="Link làm đề thi"]')!;
  expect(new URL(link.value).hash).toBe("#exam=" + token);
  expect(share.publish.mock.calls[0][0]).toBe(saved.id);
  await click("Cập nhật đề trên link");
  await waitUntil(() => share.publish.mock.calls.length === 2);
  expect(link.value).toContain(token);
  await click("Tắt link");
  await waitUntil(() => !host.querySelector('[aria-label="Link làm đề thi"]'));
  expect(share.revoke).toHaveBeenCalledWith(saved.id);
});

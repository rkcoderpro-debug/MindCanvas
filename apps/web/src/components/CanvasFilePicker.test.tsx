// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CanvasFilePicker, { type CanvasFileEntry, type CanvasFileFailure } from "./CanvasFilePicker";
import { LanguageProvider } from "../lib/i18n";

const { files } = vi.hoisted(() => ({ files: [
  { id: "root", name: "Đề ôn.html", folderId: null, createdAt: "2026-12-04", size: 10, ready: true },
  { id: "nested", name: "Đề ôn.html", folderId: "folder", createdAt: "2026-12-03", size: 10, ready: true },
  { id: "image", name: "Ảnh.png", folderId: "folder", createdAt: "2026-12-02", size: 10, ready: true },
] }));
vi.mock("../hooks/useWorkspaceFiles", () => ({ useWorkspaceFiles: () => ({ files, loading: false }) }));
vi.mock("../hooks/useDocumentLibrary", () => ({ useDocumentLibrary: () => ({ files: [], loading: false }) }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = async (onInsert: (entries: CanvasFileEntry[]) => Promise<CanvasFileFailure[]>) => {
  await act(async () => root.render(<LanguageProvider><CanvasFilePicker owner={null} documents={[]}
    folders={[{ id: "folder", name: "Ôn tập", parentId: null }]}
    mediaKind={name => name.endsWith(".png") ? "image" : null} maxBytes={() => 1000} onInsert={onInsert} onClose={() => {}}/>
  </LanguageProvider>));
};
const fileOptions = () => [...host.querySelectorAll<HTMLButtonElement>(".canvas-document-option[aria-pressed]")];

it("finds both copies by an unaccented query from the root folder and shows each path", async () => {
  await render(async () => []);
  await act(async () => host.querySelector<HTMLButtonElement>("nav button")!.click());
  expect(fileOptions()).toHaveLength(1);
  const search = host.querySelector<HTMLInputElement>("input")!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(search, "de on");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(fileOptions().map(option => option.querySelector("small")?.textContent)).toEqual([
    "Tệp của tôi · HTML", "Tệp của tôi › Ôn tập · HTML",
  ]);
});

it("keeps just the failed file selected when retrying a partial insert", async () => {
  const insert = vi.fn(async (entries: CanvasFileEntry[]) => entries.filter(entry => entry.file.id === "image")
    .map(entry => ({ entry, message: "Ảnh.png · Không đọc được tệp nguồn." })));
  await render(insert);
  const submit = host.querySelector<HTMLButtonElement>("footer .primary-button")!;
  await act(async () => { fileOptions()[0].click(); fileOptions()[2].click(); });
  await act(async () => submit.click());
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Ảnh.png");
  expect(fileOptions().map(option => option.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
  await act(async () => submit.click());
  expect(insert.mock.calls.map(([entries]) => entries.map(entry => entry.file.id))).toEqual([["root", "image"], ["image"]]);
});

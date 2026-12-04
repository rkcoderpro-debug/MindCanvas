// @vitest-environment jsdom
import { File as NodeFile } from "node:buffer";
import { IDBFactory } from "fake-indexeddb";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { addFolder, cacheProject, fetchFolders, waitForProjectCache } from "./lib/projectStore";
import { addWorkspaceFile, listWorkspaceFiles, moveWorkspaceFile } from "./lib/workspaceFiles";
import { listDocuments, saveDocument } from "./lib/documentStore";
import { workspaceFilePermalink } from "./lib/folderLinks";
import { blankBoard } from "./lib/board";
import { openProfileRoute } from "./lib/profileNavigation";
import { APP_VERSION_LABEL } from "./lib/appVersion";
import { STICKY_TOPBAR_KEY } from "./lib/uiPreferences";
let root: Root, host: HTMLDivElement;
async function waitForUI(check: () => void) {
  for (let attempt = 0; attempt < 75; attempt++) {
    try { check(); return; } catch { /* wait for IndexedDB and React to settle */ }
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  }
  check();
}
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; localStorage.clear(); window.history.replaceState({}, "", "/?workspace=1");
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); await waitForProjectCache(null); host.remove(); vi.restoreAllMocks(); });
describe("Public landing page", () => {
  it.each(["/?view=intro", "/?view=intro#lab", "/gioi-thieu", "/gioi-thieu/", "/"])(
    "renders the showcase at %s",
    async (path) => {
      window.history.replaceState({}, "", path);
      await act(async () => root.render(<App/>));
      expect(host.querySelectorAll(".landing-content > section")).toHaveLength(10);
      expect(host.querySelector<HTMLAnchorElement>(".mc-intro .landing-cta[href='/?workspace=1']")).toBeTruthy();
    },
  );
});
describe("Workspace UI", () => {
  it("opens folder bookmarks, creates nested folders and restores the folder on browser Back", async () => {
    const parent = await addFolder(null,"Kiến trúc máy tính");
    window.history.replaceState({}, "", `/?folders=${parent.id}`);
    const btn = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === label);
    const copy = vi.fn(async () => {});
    const clipboard = Object.getOwnPropertyDescriptor(navigator,"clipboard");
    Object.defineProperty(navigator,"clipboard",{ configurable:true,value:{ writeText:copy } });
    try {
      await act(async () => root.render(<App/>));
      await waitForUI(() => expect(host.querySelector('input[type=file][aria-label="Thêm tài liệu"]')).toBeTruthy());
      expect(host.querySelector(".files-heading h1")?.textContent).toBe(parent.name);
      expect(host.querySelector('input[aria-label="Thêm tài liệu"]')?.hasAttribute("accept")).toBe(false);
      await act(async () => btn("Sao chép link thư mục")!.click());
      expect(copy).toHaveBeenCalledWith(new URL(`/?folders=${parent.id}`,window.location.origin).href);
      await act(async () => btn("Tạo thư mục con")!.click());
      const name = host.querySelector<HTMLInputElement>(".guide-folder-name-input")!;
      const change = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!;
      await act(async () => { change.call(name,"MIPS bài tập"); name.dispatchEvent(new Event("input",{bubbles:true})); });
      await act(async () => host.querySelector<HTMLButtonElement>(".guide-folder-create-submit")!.click());
      const child = (await fetchFolders(null)).find(folder => folder.name === "MIPS bài tập")!;
      expect(child.parentId).toBe(parent.id);
      const childCard = host.querySelector<HTMLButtonElement>(".workspace-child-folders button")!;
      expect(childCard.textContent).toBe(child.name);
      await act(async () => childCard.click());
      await waitForUI(() => expect(host.querySelector(".workspace-folder-crumbs [aria-current=page]")?.textContent).toBe(child.name));
      expect(window.location.search).toBe(`?folders=${child.id}`);
      await act(async () => btn("Tất cả thư mục")!.click());
      await waitForUI(() => expect(host.querySelector(".workspace-folder-browser .workspace-folder-area")).toBeTruthy());
      expect(window.location.search).toBe("?folders=all");
      await act(async () => btn("Sao chép link thư mục")!.click());
      expect(copy).toHaveBeenLastCalledWith(new URL("/?folders=all",window.location.origin).href);
      await act(async () => window.history.back());
      await waitForUI(() => expect(host.querySelector(".workspace-folder-crumbs [aria-current=page]")?.textContent).toBe(child.name));
    } finally {
      if (clipboard) Object.defineProperty(navigator,"clipboard",clipboard);
      else Reflect.deleteProperty(navigator,"clipboard");
    }
  });

  it("keeps the tree and the current folder separate and lists immediate children only", async () => {
    const rootFolder = await addFolder(null,"DSA");
    const child = await addFolder(null,"Bài tập 4",rootFolder.id);
    await addFolder(null,"Bài con",child.id);
    const other = await addFolder(null,"Mạng");
    const canvas = blankBoard("Canvas của bài 4");
    const outside = blankBoard("Canvas của môn mạng");
    cacheProject(null,{board:canvas,id:canvas.id,title:canvas.title,folderId:child.id,updatedAt:canvas.updatedAt,pending:false});
    cacheProject(null,{board:outside,id:outside.id,title:outside.title,folderId:other.id,updatedAt:outside.updatedAt,pending:false});
    await addWorkspaceFile(null,child.id,new NodeFile(["int main() {}"],"bai4.cpp") as unknown as File);
    await addWorkspaceFile(null,other.id,new NodeFile(["capture"],"lab.pcapng") as unknown as File);
    window.history.replaceState({}, "", `/?folders=${rootFolder.id}`);
    await act(async () => root.render(<App/>));
    const branch = (id: string) => host.querySelector<HTMLElement>(`[data-folder-id="${id}"]`)!;
    const main = () => host.querySelector(".workspace-folder-area")!;
    await waitForUI(() => expect(main().querySelector("h1")?.textContent).toBe(rootFolder.name));
    expect(host.querySelector(".nav-list .manage-folders-button")).toBeTruthy();
    expect(host.querySelector(".folder-manager-side")).toBeNull();
    expect(main().textContent).toContain(child.name);
    expect(main().textContent).not.toContain("Bài con");
    expect(main().textContent).not.toContain("bai4.cpp");
    await act(async () => branch(other.id).querySelector<HTMLButtonElement>(":scope > .folder-row .folder-expand-toggle")!.click());
    expect(window.location.search).toBe(`?folders=${rootFolder.id}`);
    await waitForUI(() => expect(branch(other.id).textContent).toContain("lab.pcapng"));
    await act(async () => branch(child.id).querySelector<HTMLButtonElement>(":scope > .folder-row .folder-open")!.click());
    await waitForUI(() => {
      expect(main().querySelector("h1")?.textContent).toBe(child.name);
      expect(main().textContent).toContain("bai4.cpp");
      expect(main().textContent).toContain(canvas.title);
    });
    expect(main().textContent).toContain("Bài con");
    expect(main().textContent).not.toContain(outside.title);
    expect(main().textContent).not.toContain("lab.pcapng");
    expect(branch(child.id).textContent).toContain("bai4.cpp");
    expect(branch(other.id).querySelector(".folder-expand-toggle")?.getAttribute("aria-expanded")).toBe("true");
    const toolbar = main().querySelector(".workspace-folder-header");
    expect(toolbar?.querySelector("input[type=file]")).toBeTruthy();
    const fileRow = main().querySelector<HTMLButtonElement>(".workspace-document-list .workspace-file-open")!;
    await act(async () => fileRow.click());
    await waitForUI(() => expect(host.querySelector(".workspace-file-preview pre")?.textContent).toBe("int main() {}"));
    expect(host.querySelector("dialog[open]")).toBeNull();
    await act(async () => window.history.back());
    await waitForUI(() => expect(main()?.querySelector("h1")?.textContent).toBe(child.name));
    await act(async () => main().querySelector<HTMLButtonElement>(".manager-documents")!.click());
    await waitForUI(() => expect(host.querySelector(".document-library-list")?.textContent).toContain("lab.pcapng"));
    expect(window.location.search).toBe("?folders=library");
    expect(host.querySelector(".document-library-list")?.textContent).toContain("bai4.cpp");
    await act(async () => window.history.back());
    await waitForUI(() => expect(main().querySelector('.workspace-folder-crumbs [aria-current="page"]')?.textContent).toBe(child.name));
    await act(async () => {
      window.history.pushState({}, "", `/?folders=library&in=${child.id}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitForUI(() => expect(main().querySelector("h1")?.textContent).toBe(child.name));
    expect(main().querySelector(".document-library-list")?.textContent).toContain("bai4.cpp");
    expect(main().querySelector(".document-library-list")?.textContent).not.toContain("lab.pcapng");
  });

  it("renames and deletes entries from My files while preserving a removed folder's contents", async () => {
    const folder = await addFolder(null, "Ôn tập");
    const child = await addFolder(null, "Bài cũ", folder.id);
    const file = await addWorkspaceFile(null, folder.id, new NodeFile(["a,b"], "bai.csv") as unknown as File);
    const legacy = await saveDocument(null, {
      name: "Tài liệu.html", mimeType: "text/html", kind: "html", size: 14,
      dataUrl: "data:text/html,%3Ch1%3EB%C3%A0i%3C/h1%3E", folderId: folder.id,
    });
    window.history.replaceState({}, "", "/?folders=" + folder.id);
    await act(async () => root.render(<App/>));
    const click = async (scope: ParentNode, name: string) => {
      const button = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === name);
      expect(button).toBeTruthy();
      await act(async () => button!.click());
      if (scope instanceof HTMLDialogElement && name !== "Hủy") {
        await waitForUI(() => expect(host.querySelector("dialog[open]")).toBeNull());
      }
    };
    const openMenu = async (name: string) => {
      const summary = [...host.querySelectorAll<HTMLElement>(".workspace-folder-area summary")].find(item => item.getAttribute("aria-label") === name);
      expect(summary).toBeTruthy();
      await act(async () => summary!.click());
      return summary!.closest("details")!;
    };
    const dialog = () => host.querySelector<HTMLDialogElement>("dialog[open]")!;
    const rename = async (next: string) => {
      const input = dialog().querySelector<HTMLInputElement>("input")!;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      await act(async () => { set.call(input, next); input.dispatchEvent(new Event("input", { bubbles: true })); });
      await click(dialog(), "Lưu");
    };
    const browser = () => host.querySelector(".workspace-folder-area")!;
    await waitForUI(() => expect(browser().textContent).toContain(file.name));
    await click(await openMenu("Thao tác thư mục: Bài cũ"), "Đổi tên thư mục");
    await rename("Bài mới");
    expect((await fetchFolders(null)).find(item => item.id === child.id)?.name).toBe("Bài mới");
    await click(await openMenu("Thao tác tệp: bai.csv"), "Đổi tên");
    expect(dialog().textContent).toContain(".csv");
    await rename("kết quả");
    expect((await listWorkspaceFiles(null)).find(item => item.id === file.id)?.name).toBe("kết quả.csv");
    await click(await openMenu("Thao tác tệp: Tài liệu.html"), "Đổi tên");
    await rename("Tóm tắt");
    expect((await listDocuments(null)).find(item => item.id === legacy.id)?.name).toBe("Tóm tắt.html");

    await click(await openMenu("Thao tác thư mục: Ôn tập"), "Xóa thư mục");
    expect(dialog().textContent).toContain("cấp ngoài cùng");
    await click(dialog(), "Xóa thư mục");
    await waitForUI(() => expect(browser().querySelector("h1")?.textContent).toBe("Tệp của tôi"));
    expect(window.location.search).toBe("?folders=all");
    expect(browser().textContent).toContain("Bài mới");
    expect(browser().textContent).toContain("kết quả.csv");
    expect(browser().textContent).toContain("Tóm tắt.html");
    expect((await fetchFolders(null)).find(item => item.id === child.id)?.parentId).toBeNull();

    await click(await openMenu("Thao tác tệp: kết quả.csv"), "Xóa");
    await click(dialog(), "Hủy");
    expect((await listWorkspaceFiles(null)).some(item => item.id === file.id)).toBe(true);
    await click(await openMenu("Thao tác tệp: kết quả.csv"), "Xóa");
    await click(dialog(), "Xóa");
    expect((await listWorkspaceFiles(null)).some(item => item.id === file.id)).toBe(false);
    await click(await openMenu("Thao tác tệp: Tóm tắt.html"), "Xóa");
    await click(dialog(), "Xóa");
    expect((await listDocuments(null)).some(item => item.id === legacy.id)).toBe(false);
  });

  it("opens documents from the folder manager and sorts the complete library", async () => {
    const folder = await addFolder(null, "Học liệu");
    await addWorkspaceFile(null, folder.id, new NodeFile(["Read me"], "Z - Workspace.txt") as unknown as File);
    const notes = await saveDocument(null, { name: "A - Thiết bị.html", kind: "html", mimeType: "text/html", size: 12, folderId: null,
      dataUrl: "data:text/html,%3Cmain%3ENotes%3C%2Fmain%3E", updatedAt: "2025-01-01T00:00:00.000Z" });
    window.history.replaceState({}, "", "/?folders=all");
    await act(async () => root.render(<App/>));
    const column = () => host.querySelector(".workspace-folder-area .workspace-library-box");
    const deviceFile = () => column()?.querySelector<HTMLButtonElement>(`[data-document-id="${notes.id}"]`);
    await waitForUI(() => expect(deviceFile()).toBeTruthy());
    expect(column()?.textContent).not.toContain("Z - Workspace.txt");
    expect(column()?.querySelector(".workspace-child-folders")?.textContent).toContain(folder.name);
    await act(async () => column()!.querySelector<HTMLButtonElement>('[data-tool-tab="pdf"]')!.click());
    expect(deviceFile()).toBeFalsy();
    await act(async () => column()!.querySelector<HTMLButtonElement>('[data-tool-tab="html"]')!.click());
    expect(deviceFile()).toBeTruthy();
    await act(async () => deviceFile()!.click());
    await waitForUI(() => expect(host.querySelector(".document-reader-title h2")?.textContent).toBe(notes.name));
    expect(window.location.search).toBe("?folders=all");
    await act(async () => host.querySelector<HTMLButtonElement>(".topbar .shell-back")!.click());
    await waitForUI(() => expect(document.activeElement).toBe(deviceFile()));

    expect(column()?.querySelector('[data-tool-tab="html"]')?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => host.querySelector<HTMLButtonElement>(".manager-documents")!.click());
    const names = () => Array.from(host.querySelectorAll(".document-library-list button strong"), item => item.textContent);
    await waitForUI(() => expect(names()).toEqual(["Z - Workspace.txt", notes.name]));
    expect(host.querySelector(".manager-documents")?.getAttribute("aria-pressed")).toBe("true");
    const sort = host.querySelector<HTMLSelectElement>(".document-browse-sort select")!;
    await act(async () => { sort.value = "name"; sort.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(names()).toEqual([notes.name, "Z - Workspace.txt"]);
    await act(async () => host.querySelector<HTMLButtonElement>(".document-library-list button")!.click());
    await waitForUI(() => expect(host.querySelector(".document-reader-title h2")?.textContent).toBe(notes.name));
    await act(async () => host.querySelector<HTMLButtonElement>(".topbar .shell-back")!.click());
    expect(host.querySelector<HTMLSelectElement>(".document-browse-sort select")?.value).toBe("name");
    expect(names()).toEqual([notes.name, "Z - Workspace.txt"]);
    const recent = [...host.querySelectorAll<HTMLButtonElement>(".files-views button")].find(button => button.textContent === "Gần đây")!;
    await act(async () => recent.click());
    await waitForUI(() => expect(names()).toEqual(["Z - Workspace.txt", notes.name]));
    expect(new URLSearchParams(window.location.search).get("in")).toBe("recent");
  });

  it("uploads mixed batches from the full library and a folder, with per-file errors", async () => {
    const parent = await addFolder(null, "Tài liệu học");
    const folder = await addFolder(null, "Vật lý", parent.id);
    window.history.replaceState({}, "", "/?folders=library");
    await act(async () => root.render(<App/>));
    const picker = () => host.querySelector<HTMLInputElement>('.workspace-upload input[type="file"]');
    await waitForUI(() => expect(picker()?.multiple).toBe(true));
    expect(picker()?.hasAttribute("accept")).toBe(false);
    const files = ["de-thi.pdf", "loi-giai.docx", "so-tay.html", "tep-goc.zip", "qua-lon.zip"].map(name => new NodeFile(["sample"], name));
    Object.defineProperty(files.at(-1), "size", { value: 40 * 1024 * 1024 + 1 });
    const select = async (batch: NodeFile[]) => {
      Object.defineProperty(picker(), "files", { configurable: true, value: batch });
      await act(async () => picker()!.dispatchEvent(new Event("change", { bubbles: true })));
    };
    await select(files);
    const dialog = () => host.querySelector('dialog[open]');
    expect(dialog()?.querySelector(".folder-tree-trigger")?.textContent).toContain("Thư mục gốc");
    expect(host.querySelector("[data-upload-status]")).toBeNull();
    await act(async () => dialog()!.querySelector<HTMLButtonElement>(".folder-tree-trigger")!.click());
    await act(async () => dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Mở rộng Tài liệu học"]')!.click());
    const target = [...dialog()!.querySelectorAll<HTMLButtonElement>(".folder-tree-choice")].find(button => button.textContent === folder.name)!;
    await act(async () => target.click());
    await act(async () => dialog()!.querySelector<HTMLButtonElement>(".primary-button")!.click());
    await waitForUI(() => expect(host.querySelectorAll('[data-upload-status="done"]')).toHaveLength(4));
    expect(host.querySelector('[data-upload-status="failed"]')?.textContent).toContain("Vượt quá 40 MB");
    expect(host.querySelector(".workspace-upload-summary")?.textContent).toContain(folder.name);
    expect(host.querySelector(".document-library-list")?.textContent).toContain("tep-goc.zip");
    const destination = host.querySelector<HTMLButtonElement>(".files-location")!;
    await act(async () => destination.click());
    expect(new URLSearchParams(window.location.search).get("folders")).toBe(folder.id);
    await waitForUI(() => expect(host.querySelector(".document-library-list")?.textContent).toContain("loi-giai.docx"));
    await select([new NodeFile(["sample"], "du-lieu.json"), new NodeFile(["sample"], "phu-luc.zip")]);
    await waitForUI(() => expect(host.querySelectorAll('[data-upload-status="done"]')).toHaveLength(2));
    expect(dialog()).toBeNull();
    expect(host.querySelector(".document-library-list")?.textContent).toContain("du-lieu.json");
  });

  it("shares a project from its folder menu and moves it to Trash only after confirmation", async () => {
    const folder = await addFolder(null, "Bài tập");
    const board = blankBoard("Project cần quản lý");
    cacheProject(null, { board, id: board.id, title: board.title, folderId: folder.id, updatedAt: board.updatedAt, pending: false });
    const href = `?folders=${folder.id}`;
    window.history.replaceState({}, "", href);
    await act(async () => root.render(<App/>));
    const menu = () => host.querySelector<HTMLDetailsElement>(".folder-project-list .folder-more-menu")!;
    const button = (parent: ParentNode, name: string) => [...parent.querySelectorAll("button")].find(item => item.textContent?.trim() === name)!;
    const dialog = () => host.querySelector<HTMLDialogElement>("dialog[open]")!;
    const choose = async (name: string) => {
      await act(async () => menu().querySelector("summary")!.click());
      await act(async () => button(menu(), name).click());
    };
    await waitForUI(() => expect(menu()).toBeTruthy());
    await choose("Chia sẻ project");
    expect(dialog().querySelector("h2")?.textContent).toContain(board.title);
    expect(dialog().textContent).toContain("Đăng nhập");
    expect(window.location.search).toBe(href);
    await act(async () => dialog().querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!.click());
    await choose("Xóa");
    await act(async () => button(dialog(), "Hủy").click());
    expect(menu()).toBeTruthy();
    await choose("Xóa");
    await act(async () => dialog().querySelector<HTMLButtonElement>("button.danger-button")!.click());
    await waitForUI(() => expect(menu()).toBeNull());
    expect(window.location.search).toBe(href);
    await act(async () => host.querySelector<HTMLButtonElement>(".workspace-expand")!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.workspace-subnav button[title="Thùng rác"]')!.click());
    await waitForUI(() => expect(host.querySelector(".project-card .project-meta")?.textContent).toContain(board.title));
    await act(async () => host.querySelector<HTMLButtonElement>(".project-card-menu-trigger")!.click());
    await act(async () => button(host.querySelector(".project-menu")!, "Khôi phục").click());
    await act(async () => host.querySelector<HTMLButtonElement>(`[data-folder-id="${folder.id}"] .folder-open`)!.click());
    await waitForUI(() => expect(host.querySelector(".folder-project-list .workspace-file-name")?.textContent).toContain(board.title));
  });

  it("opens a stable private file link after the file is moved", async () => {
    const parent = await addFolder(null,"Tệp cũ");
    const destination = await addFolder(null,"Tệp mới");
    const file = await addWorkspaceFile(null,parent.id,new NodeFile([".text"],"thuchanh.asm") as unknown as File);
    const href = workspaceFilePermalink(file.id);
    expect(new URL(href).search).toBe(`?file=${file.id}`);
    await moveWorkspaceFile(null,file.id,destination.id);
    window.history.replaceState({},"",href);
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.querySelector(".workspace-file-preview pre")?.textContent).toBe(".text"));
    const detail = host.querySelector(".workspace-file-preview")!;
    expect(detail.textContent).toContain(file.name);
    const back = host.querySelector<HTMLButtonElement>(".topbar .shell-back")!;
    expect(back.textContent).toBe(destination.name);
    await act(async () => back.click());
    await waitForUI(() => expect(host.querySelector(".workspace-folder-area h1")?.textContent).toBe(destination.name));
    expect(window.location.search).toBe(`?folders=${destination.id}`);
  });

  it("shows an unavailable direct folder instead of displaying Workspace as if it were that folder", async () => {
    window.history.replaceState({},"","/?folders=eeeeeeee-0000-4000-8000-000000000123");
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.querySelector(".workspace-folder-unavailable h1")?.textContent).toBe("Không mở được thư mục"));
    expect(host.querySelector('input[aria-label="Thêm tài liệu"]')).toBeNull();
  });

  it("opens a bookmarked canvas, copies its URL, and restores it on browser Back", async () => {
    const board = blankBoard("Bookmarked canvas");
    cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
    const link = `/?canvas=${board.id}`;
    window.history.replaceState(null, "", link);
    const writeText = vi.fn(async () => {});
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      await import("./components/CanvasBoard");
      await act(async () => root.render(<App/>));
      await waitForUI(() => expect(host.querySelector(".canvas-open-mode")).not.toBeNull());
      const copy = [...host.querySelectorAll<HTMLButtonElement>(".canvas-editor-heading button")].find(button => button.textContent === "Sao chép link canvas");
      expect(copy).toBeTruthy();
      await act(async () => copy?.click());
      expect(writeText).toHaveBeenCalledWith(new URL(link, window.location.origin).toString());
      await act(async () => (host.querySelector(".brand") as HTMLButtonElement).click());
      await waitForUI(() => expect(window.location.search).toBe(""));
      await act(async () => window.history.back());
      await waitForUI(() => {
        expect(window.location.search).toBe(`?canvas=${board.id}`);
        expect(host.querySelector(".canvas-open-mode")).not.toBeNull();
      });
      await act(async () => window.history.forward());
      await waitForUI(() => expect(host.querySelector(".canvas-open-mode")).toBeNull());
      await act(async () => (host.querySelector(".project-open") as HTMLButtonElement).click());
      await waitForUI(() => expect(window.location.search).toBe(`?canvas=${board.id}`));
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("opens the personal profile as its own page and returns to the same canvas instance", async () => {
    const board = blankBoard("Canvas before profile");
    cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
    window.history.replaceState({}, "", `/?canvas=${board.id}`);
    await import("./components/CanvasBoard"); await import("./components/PersonalProfilePage");
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.querySelector(".canvas-editor-heading")).not.toBeNull());
    const editor = host.querySelector(".canvas-editor-heading");
    await act(async () => openProfileRoute());
    await waitForUI(() => expect(document.querySelector(".profile-screen")).not.toBeNull());
    expect(window.location.search).toContain("profile=1");
    expect(host.querySelector(".app-shell")?.hasAttribute("inert")).toBe(true);
    const back = document.querySelector<HTMLButtonElement>(".profile-screen .page-back-button")!;
    await act(async () => back.click());
    await waitForUI(() => expect(document.querySelector(".profile-screen")).toBeNull());
    expect(window.location.search).toBe(`?canvas=${board.id}`);
    expect(host.querySelector(".canvas-editor-heading")).toBe(editor);
  });
  it("does not open an unavailable local canvas from a URL", async () => {
    window.history.replaceState(null, "", "/?canvas=3f710a1f-840c-4e5e-97f4-ad50c1d69501");
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.textContent).toContain("Canvas này không có trên thiết bị hiện tại."));
    expect(host.querySelector(".canvas-open-mode")).toBeNull();
  });
  it("starts new users at 280px and keeps workspace shortcuts collapsed", async () => {
    await act(async () => root.render(<App/>));
    expect(localStorage.getItem("mindcanvas:sidebar-width")).toBe("280");
    expect(host.querySelector(".workspace-subnav")).toBeNull();
    await act(async () => (host.querySelector(".workspace-expand") as HTMLButtonElement).click());
    expect(host.querySelector(".workspace-subnav")?.textContent).toContain("Thùng rác");
  });
  it("shows contextual page help on the first visit without completing a guide", async () => {
    await act(async () => root.render(<App/>));
    const help = host.querySelector('button[aria-label="Trợ giúp trang này"]') as HTMLButtonElement;
    expect(help).not.toBeNull();
    await act(async () => { help.click(); await new Promise(resolve => window.requestAnimationFrame(resolve)); });
    expect(document.body.querySelector(".page-help-panel")?.textContent).toContain("Project mới");
    expect(document.body.querySelector(".page-help-panel")?.textContent).toContain("Tìm");
  });
  it("shows contextual help on canvas and Learning Hub without guide progress", async () => {
    const board = blankBoard("Help canvas");
    cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
    await import("./components/CanvasBoard");
    await act(async () => root.render(<App/>));
    await act(async () => (host.querySelector(".project-open") as HTMLButtonElement).click());
    expect(host.querySelector('button[aria-label="Trợ giúp trang này"]')).not.toBeNull();
    await act(async () => (host.querySelector(".brand") as HTMLButtonElement).click());
    await act(async () => ([...host.querySelectorAll<HTMLButtonElement>(".nav-list button")].find(button => button.textContent === "Không gian học tập") as HTMLButtonElement).click());
    expect(host.querySelector('button[aria-label="Trợ giúp trang này"]')).not.toBeNull();
  });
  it("favorites, duplicates, trashes and restores real projects from cards", async()=>{
    const board=blankBoard("Keep me");cacheProject(null,{id:board.id,title:board.title,board,folderId:null,updatedAt:board.updatedAt,pending:false});
    await act(async()=>root.render(<App/>));
    await act(async()=>(host.querySelector('[aria-label="Thêm yêu thích"]') as HTMLButtonElement).click());
    await waitForUI(() => expect(host.querySelector('[aria-label="Bỏ yêu thích"]')).not.toBeNull());
    const menu=()=>host.querySelector('[aria-label="Thao tác project: Keep me"]') as HTMLButtonElement;
    await waitForUI(() => expect(menu().disabled).toBe(false));
    await act(async()=>menu().click());
    await act(async()=>[...host.querySelectorAll(".project-menu button")].find(b=>b.textContent==="Nhân đôi")?.dispatchEvent(new MouseEvent("click",{bubbles:true})));
    await waitForUI(() => expect(host.querySelectorAll(".project-card")).toHaveLength(2));
    await waitForUI(() => expect(menu().disabled).toBe(false));
    await act(async()=>menu().click());await act(async()=>[...host.querySelectorAll(".project-menu button")].find(b=>b.textContent==="Đưa vào thùng rác")!.dispatchEvent(new MouseEvent("click",{bubbles:true})));
    await waitForUI(() => expect(host.querySelectorAll(".project-card")).toHaveLength(1));
    await act(async () => (host.querySelector(".workspace-expand") as HTMLButtonElement).click());
    await act(async()=>[...host.querySelectorAll("nav button")].find(b=>b.textContent==="Thùng rác")!.dispatchEvent(new MouseEvent("click",{bubbles:true})));
    expect(host.querySelector(".project-card")?.textContent).toContain("Keep me");
    await act(async()=>menu().click());await act(async()=>[...host.querySelectorAll(".project-menu button")].find(b=>b.textContent==="Khôi phục")!.dispatchEvent(new MouseEvent("click",{bubbles:true})));
    expect(host.querySelectorAll(".project-card")).toHaveLength(0);
  });
  it("renders real projects as home cards and opens a selected project", async () => {
    const board = blankBoard("My notes"); cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
    await import("./components/CanvasBoard");
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".project-card")?.textContent).toContain("My notes");
    expect(host.querySelector("svg.canvas-svg")).toBeNull();
    await act(async () => (host.querySelector(".project-open") as HTMLButtonElement).click());
    expect(host.querySelector("svg.canvas-svg")).not.toBeNull();
    await act(async () => (host.querySelector(".brand") as HTMLButtonElement).click());
    await waitForUI(() => expect(host.querySelector(".project-card")).not.toBeNull());
  });
  it("uses an in-app form for a new project, never window.prompt", async () => {
    const prompt = vi.spyOn(window, "prompt");
    await import("./components/CanvasBoard");
    await act(async () => root.render(<App/>));
    const create = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Project mới"))!;
    await act(async () => create.click());
    expect(host.querySelector("dialog[open] input")).not.toBeNull();
    await act(async () => host.querySelector("dialog form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(host.querySelector("svg.canvas-svg")).not.toBeNull();
    expect(prompt).not.toHaveBeenCalled();
  });
  it("switches the complete UI to English and persists preference without changing content", async () => {
    const board = blankBoard("Ghi chú của tôi"); cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
    await act(async () => root.render(<App/>));
    const languageButton = host.querySelector('button[aria-label="Ngôn ngữ"]') as HTMLButtonElement;
    await act(async () => languageButton.click());
    const english = [...host.querySelectorAll<HTMLButtonElement>(".language-popover button")].find(button => button.textContent === "English")!;
    await act(async () => english.click());
    expect(document.documentElement.lang).toBe("en"); expect(localStorage.getItem("mindcanvas:language")).toBe("en");
    await act(async () => (host.querySelector(".workspace-expand") as HTMLButtonElement).click());
    expect(host.textContent).toContain("Recent files"); expect(host.textContent).toContain("Ghi chú của tôi");
  });
  it("offers free and Plus grouped themes and applies a cool dark palette immediately", async () => {
    await act(async () => root.render(<App/>));
    const settings = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Cài đặt")) as HTMLButtonElement;
    await act(async () => settings.click());
    const options = [...host.querySelectorAll<HTMLButtonElement>(".theme-option")];
    expect(options).toHaveLength(30);
    expect(host.querySelector('[data-theme-group="light"] .theme-option')?.getAttribute("data-theme-option")).toBe("pure");
    expect(host.querySelector('[data-theme-group="dark"] .theme-option')?.getAttribute("data-theme-option")).toBe("black");
    expect(host.textContent).toContain("Theme sáng");
    expect(host.textContent).toContain("Theme tối");
    const cobalt = options.find(button => button.textContent?.includes("Đêm Cobalt"))!;
    await act(async () => cobalt.click());
    expect(cobalt.getAttribute("aria-pressed")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("cobalt");
    expect(document.documentElement.style.getPropertyValue("--theme-gradient-start")).toBe("#7bb6ff");
    expect(document.documentElement.style.getPropertyValue("--theme-gradient-end")).toBe("#22d3ee");
    expect(localStorage.getItem("mindcanvas:theme")).toBe("cobalt");
  });
  it("previews a theme on hover or focus without persisting until it is selected", async () => {
    await act(async () => root.render(<App/>));
    const settings = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Cài đặt")) as HTMLButtonElement;
    await act(async () => settings.click());
    const cobalt = [...host.querySelectorAll<HTMLButtonElement>(".theme-option")].find(button => button.textContent?.includes("Đêm Cobalt"))!;
    expect(document.documentElement.dataset.theme).toBe("light");
    await act(async () => cobalt.dispatchEvent(new Event("pointerover", { bubbles: true })));
    expect(document.documentElement.dataset.theme).toBe("cobalt");
    const roseSky = [...host.querySelectorAll<HTMLButtonElement>(".theme-option")].find(button => button.textContent?.includes("Rose Sky"))!;
    await act(async () => roseSky.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));
    expect(document.documentElement.dataset.theme).toBe("roseSky");
    await act(async () => cobalt.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
    expect(document.documentElement.dataset.theme).toBe("light");
    await act(async () => cobalt.focus());
    expect(document.documentElement.dataset.theme).toBe("cobalt");
    expect(localStorage.getItem("mindcanvas:theme")).toBe("light");
    await act(async () => cobalt.blur());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("mindcanvas:theme")).toBe("light");
    await act(async () => cobalt.click());
    expect(document.documentElement.dataset.theme).toBe("cobalt");
    expect(localStorage.getItem("mindcanvas:theme")).toBe("cobalt");
  });
  it("keeps sidebar theme preview alive while crossing adjacent choices", async () => {
    await act(async () => root.render(<App/>));
    await act(async () => (host.querySelector('button[aria-label="Giao diện"]') as HTMLButtonElement).click());
    const cobalt = [...host.querySelectorAll<HTMLButtonElement>(".theme-popover .theme-option")].find(button => button.textContent?.includes("Đêm Cobalt"))!;
    const roseSky = [...host.querySelectorAll<HTMLButtonElement>(".theme-popover .theme-option")].find(button => button.textContent?.includes("Rose Sky"))!;
    await act(async () => cobalt.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));
    expect(document.documentElement.dataset.theme).toBe("cobalt");
    await act(async () => { roseSky.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })); cobalt.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: roseSky })); });
    expect(document.documentElement.dataset.theme).toBe("roseSky");
    await act(async () => roseSky.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
    expect(document.documentElement.dataset.theme).toBe("light");
    const black = host.querySelector<HTMLButtonElement>('.theme-popover [data-theme-option="black"]')!;
    await act(async () => black.click());
    expect(host.querySelector(".theme-popover")).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("black");
    expect(localStorage.getItem("mindcanvas:theme")).toBe("black");
  });
  it("opens the Learning Hub without injecting demo decks or cards", async () => {
    await import("./components/LearningHubPage");
    await act(async () => root.render(<App/>));
    const button = [...host.querySelectorAll("nav button")].find(item => item.textContent === "Không gian học tập") as HTMLButtonElement;
    await act(async () => button.click());
    expect(host.querySelector(".learning-hub-page")).not.toBeNull();
    expect(host.textContent).toContain("Hôm nay bạn muốn học gì?");
    const flashcardTab = host.querySelector<HTMLButtonElement>('.learning-primary-tools [data-guide-tab="flashcards"]')!;
    await act(async () => flashcardTab.click());
    expect(host.textContent).toContain("Bộ thẻ");
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
      expect(host.textContent).toContain("Chưa có bộ thẻ");
    });
    expect(host.querySelector(".flashcard-row")).toBeNull();
  });
  it("opens secondary tools from home and finds Quiz by a Vietnamese alias in quick actions", async () => {
    await import("./components/LearningHubPage"); await act(async () => root.render(<App/>));
    await act(async () => ([...host.querySelectorAll<HTMLButtonElement>(".nav-list button")].find(button => button.textContent === "Không gian học tập")!).click());
    await act(async () => host.querySelector<HTMLButtonElement>('.learning-secondary-groups [data-guide-tab="classrooms"]')!.click());
    expect(host.querySelector(".learning-space-heading")).toBeNull(); expect(host.querySelector(".learning-hub-nav")).toBeNull();
    expect(host.textContent).toContain("Đăng nhập để tham gia lớp học");
    expect(host.querySelector(".learning-tool-picker")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>(".topbar .command-trigger")!.click());
    const search = host.querySelector<HTMLInputElement>(".command-search input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "trac nghiem");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector('.command-results [data-guide-tab="quiz"]')?.textContent).toContain("Quiz");
    await act(async () => search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(host.querySelector('.learning-tool-page[data-learning-tool="quiz"]')?.hasAttribute("hidden")).toBe(false);
    expect(host.querySelectorAll(".topbar .shell-back")).toHaveLength(1);
    await act(async () => host.querySelector<HTMLButtonElement>(".shell-back")!.click());
    expect(host.querySelector(".learning-space-heading")?.textContent).toContain("Không gian học tập");
  });
  it("goes to Learning Space from a direct tool URL and preserves the contextual parent", async () => {
    await import("./components/LearningHubPage"); window.history.replaceState({}, "", "/?learn=quiz");
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.querySelector('.learning-tool-page[data-learning-tool="quiz"]')?.hasAttribute("hidden")).toBe(false));
    expect(host.querySelector(".learning-space-heading")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>(".shell-back")!.click());
    expect(host.querySelector(".learning-space-heading")).not.toBeNull();
    expect(window.location.search).toBe("?learn=overview");
    expect(host.querySelector(".topbar .shell-back")?.textContent).toBe("Về Workspace");
  });
  it("opens the same sharing screen from the sidebar and Learning Hub", async () => {
    await import("./components/LearningHubPage");
    await act(async () => root.render(<App/>));
    await act(async () => host.querySelector<HTMLButtonElement>('.nav-list button[title="Được chia sẻ với tôi"]')!.click());
    await waitForUI(() => expect(host.querySelector(".shared-learning h2")?.textContent).toBe("Được chia sẻ với tôi"));
    const workspaceInbox = host.querySelector(".shared-learning")!.textContent;
    expect(window.location.search).toBe("?view=shared");
    expect(host.querySelector(".workspace-home")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>(".nav-learning")!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.learning-secondary-groups [data-guide-tab="shared"]')!.click());
    await waitForUI(() => expect(host.querySelector(".shared-learning")?.textContent).toBe(workspaceInbox));
    expect(window.location.search).toBe("?view=shared");
    await act(async () => window.history.back());
    await waitForUI(() => expect(host.querySelector(".learning-space-heading")).toBeTruthy());
    await act(async () => window.history.forward());
    await waitForUI(() => expect(host.querySelector(".shared-learning")?.textContent).toBe(workspaceInbox));
  });

  it("restores the Inbox from a bookmarked legacy Learning Hub URL", async () => {
    window.history.replaceState({}, "", "/?learn=shared");
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.querySelector(".main-area .shared-learning")).toBeTruthy());
    expect(window.location.search).toBe("?view=shared");
  });

  it("reads JSON from an old shared folder link inside Workspace and returns through folder history", async () => {
    const token = "a1".repeat(24);
    const folder = "11111111-1111-4111-8111-111111111111";
    const child = "22222222-2222-4222-8222-222222222222";
    const title = "quiz-rates.json";
    const json = '{"label":"<b>quiz</b>"}';
    const fetchShare = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (String(url).endsWith("/download")) return new Response(json, { headers: { "Content-Type": "application/json" } });
      const request = JSON.parse(String(options?.body));
      return Response.json(request.id === child
        ? { state: "ok", role: "viewer", kind: "file", id: child, title, data: { size: json.length, revision: "r" } }
        : { state: "ok", role: "viewer", kind: "folder", id: folder, title: "Học liệu", data: [{ id: child, kind: "file", title }] });
    });
    window.history.replaceState({}, "", `/#share=${token}`);
    await act(async () => root.render(<App/>));
    await waitForUI(() => expect(host.querySelector(".main-area .workspace-share-view.in-workspace h1")?.textContent).toBe("Học liệu"));
    expect(window.location.search).toBe("?view=shared");
    const item = host.querySelector<HTMLButtonElement>(".workspace-shared-items button")!;
    await act(async () => item.click());
    await waitForUI(() => expect(host.querySelector(".shared-document-reader pre")?.textContent).toBe(json));
    expect(host.querySelector(".shared-document-reader pre b")).toBeNull();
    expect(host.querySelector(".shared-document-reader .reader-primary-action")?.textContent).toBe("Tải xuống");
    expect(new URLSearchParams(window.location.hash.slice(1)).get("id")).toBe(child);
    expect(fetchShare.mock.calls.some(([url, options]) =>
      String(url).endsWith("/download") && JSON.parse(String(options?.body)).id === child)).toBe(true);
    await act(async () => window.history.back());
    await waitForUI(() => expect(host.querySelector(".workspace-shared-items button")?.getAttribute("aria-label")).toBe(title));
    await act(async () => host.querySelector<HTMLButtonElement>(".topbar .shell-back")!.click());
    await waitForUI(() => expect(host.querySelector(".workspace-share-view")).toBeNull());
    expect(window.location.search).toBe("?view=shared");
    expect(window.location.hash).toBe("");
  });
  it("restores the workspace and learning home when traversing their entry history", async () => {
    await import("./components/LearningHubPage"); await act(async () => root.render(<App/>));
    await act(async () => host.querySelector<HTMLButtonElement>(".nav-learning")!.click());
    expect(host.querySelector(".learning-space-heading")).not.toBeNull();
    await act(async () => { window.history.back(); await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(host.querySelector(".learning-hub-page")).toBeNull();
    await act(async () => { window.history.forward(); await new Promise(resolve => setTimeout(resolve, 30)); });
    await waitForUI(() => expect(host.querySelector(".learning-space-heading")).not.toBeNull());
  });
  it("opens the Lab library, previews HTML and preserves its session through fullscreen", async () => {
    await import("./components/LabPage");
    await act(async () => root.render(<App/>));
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".nav-list button")].find(b => b.textContent === "Không gian học tập")!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".learning-primary-tools button")].find(b => b.textContent?.includes("Lab"))!.click());
    await waitForUI(() => expect(host.querySelector<HTMLButtonElement>(".lab-add-button")?.disabled).toBe(false));
    expect(host.querySelector("iframe")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>(".lab-add-button")!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Dán / sửa HTML")!.click());
    const html=host.querySelector<HTMLTextAreaElement>('textarea[aria-label="HTML"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(html,"<html><body><script>document.body.dataset.ready='yes'</script></body></html>"); html.dispatchEvent(new Event("input",{bubbles:true})); });
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Xem thử")!.click());
    const frame=host.querySelector<HTMLIFrameElement>(".lab-player iframe")!, shell=host.querySelector<HTMLDivElement>(".lab-player")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts"); expect(frame.getAttribute("srcdoc")).toContain("dataset.ready");
    const requestFullscreen=vi.fn(async () => { Object.defineProperty(document,"fullscreenElement",{configurable:true,value:shell}); document.dispatchEvent(new Event("fullscreenchange")); });
    const exitFullscreen=vi.fn(async () => { Object.defineProperty(document,"fullscreenElement",{configurable:true,value:null}); document.dispatchEvent(new Event("fullscreenchange")); });
    Object.defineProperty(shell,"requestFullscreen",{configurable:true,value:requestFullscreen}); Object.defineProperty(document,"exitFullscreen",{configurable:true,value:exitFullscreen}); Object.defineProperty(document,"fullscreenElement",{configurable:true,value:null});
    await act(async () => shell.querySelector<HTMLButtonElement>('button[aria-label="Toàn màn hình"]')!.click());
    expect(requestFullscreen).toHaveBeenCalledTimes(1); expect(shell.querySelector("iframe")).toBe(frame);
    await act(async () => shell.querySelector<HTMLButtonElement>('button[aria-label="Thoát toàn màn hình"]')!.click());
    expect(exitFullscreen).toHaveBeenCalledTimes(1); expect(shell.querySelector("iframe")).toBe(frame);
  });
  it("saves an HTML-only Lab through the editor without requiring an AI request", async () => {
    await import("./components/LabPage"); await act(async () => root.render(<App/>));
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".nav-list button")].find(b => b.textContent === "Không gian học tập")!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".learning-primary-tools button")].find(b => b.textContent?.includes("Lab"))!.click());
    await waitForUI(() => expect(host.querySelector<HTMLButtonElement>(".lab-add-button")?.disabled).toBe(false));
    await act(async () => host.querySelector<HTMLButtonElement>(".lab-add-button")!.click());
    const name=host.querySelector<HTMLInputElement>(".lab-editor input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(name,"HTML-only Lab"); name.dispatchEvent(new Event("input",{bubbles:true})); });
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Dán / sửa HTML")!.click());
    const html=host.querySelector<HTMLTextAreaElement>('textarea[aria-label="HTML"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(html,"<html><body>HTML-only</body></html>"); html.dispatchEvent(new Event("input",{bubbles:true})); });
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Lưu Lab")!.click());
    await waitForUI(() => expect(host.querySelector('button[aria-label="Mở Lab: HTML-only Lab"]')).not.toBeNull());
    expect(host.querySelector(".lab-editor")).toBeNull();
  });
  it("opens V4.8.2 quick search and finds text stored inside a canvas", async () => {
    const board = { ...blankBoard("Biology"), texts: [{ id: "fact", text: "Mitochondria produces ATP", x: 20, y: 40, width: 240 }] };
    cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".beta")?.textContent).toBe(APP_VERSION_LABEL);
    expect(host.querySelector(".brand-copy .brand-name")?.textContent).toBe("MindCanvas");
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true })));
    const input = host.querySelector('dialog[open] input[aria-label="Tìm project và thao tác…"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    await act(async () => { input.value = "mitochondria"; input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(host.querySelector("dialog[open]")?.textContent).toContain("Biology");
  });
  it("collapses the desktop navigation to an icon rail and persists the preference", async () => {
    await act(async () => root.render(<App/>));
    const toggle = host.querySelector('[aria-label="Thu gọn thanh điều hướng"]') as HTMLButtonElement;
    await act(async () => toggle.click());
    expect(host.querySelector(".sidebar")?.classList.contains("sidebar-collapsed")).toBe(true);
    expect(localStorage.getItem("mindcanvas:sidebar-collapsed")).toBe("true");
    expect(host.querySelector('[aria-label="Mở rộng thanh điều hướng"]')).not.toBeNull();
  });
  it("keeps the sidebar expanded until the hamburger is clicked", async () => {
    await act(async () => root.render(<App/>));
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })));
    expect(host.querySelector(".sidebar")?.classList.contains("sidebar-collapsed")).toBe(false);
  });
  it("keeps the sidebar expanded when dragged to its narrowest width", async () => {
    await act(async () => root.render(<App/>));
    const handle = host.querySelector(".sidebar-resize-handle") as HTMLDivElement;
    await act(async () => handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 280 })));
    await act(async () => window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 0 })));
    expect(host.querySelector(".sidebar")?.classList.contains("sidebar-collapsed")).toBe(false);
    expect(host.querySelector(".sidebar")?.getAttribute("data-sidebar-density")).toBe("narrow");
    expect(localStorage.getItem("mindcanvas:sidebar-width")).toBe("154");
    await act(async () => window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 0 })));
  });
  it("constrains a saved wide sidebar when the desktop viewport becomes narrow", async () => {
    localStorage.setItem("mindcanvas:sidebar-width", "380");
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    try {
      await act(async () => root.render(<App/>));
      const sidebar = host.querySelector(".sidebar") as HTMLElement;
      expect(sidebar.style.getPropertyValue("--sidebar-width")).toBe("224px");
      expect(sidebar.dataset.sidebarDensity).toBe("comfortable");
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 650 });
      await act(async () => window.dispatchEvent(new Event("resize")));
      expect(sidebar.style.getPropertyValue("--sidebar-width")).toBe("182px");
      expect(sidebar.dataset.sidebarDensity).toBe("compact");
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    }
  });
  it("keeps one navigation toggle and exposes account actions in the topbar", async () => {
    await act(async () => root.render(<App/>));
    expect(host.querySelectorAll(".sidebar-toggle-button")).toHaveLength(1);
    expect(host.querySelector(".sidebar .profile-card")).toBeNull();
    const profile = host.querySelector(".topbar-profile-button") as HTMLButtonElement;
    expect(profile).not.toBeNull();
    await act(async () => profile.click());
    expect(host.querySelector(".topbar-profile-menu")?.textContent).toContain("Đăng nhập Google");
  });
  it("toggles and persists the V4.8.2 focus mode without losing the topbar exit control", async () => {
    await act(async () => root.render(<App/>));
    const toggle = host.querySelector('[aria-label="Chế độ tập trung"]') as HTMLButtonElement;
    await act(async () => toggle.click());
    expect(host.querySelector(".app-shell")?.classList.contains("focus-mode")).toBe(true);
    expect(localStorage.getItem("mindcanvas:focus-mode")).toBe("true");
    expect(host.querySelector('[aria-label="Thoát chế độ tập trung"]')).not.toBeNull();
    await act(async () => (host.querySelector('[aria-label="Thoát chế độ tập trung"]') as HTMLButtonElement).click());
    expect(host.querySelector(".app-shell")?.classList.contains("focus-mode")).toBe(false);
  });
  it("opens the plan cards and separate AI Manual add-on from the topbar", async () => {
    await import("./components/PlanUpgradeDialog");
    await act(async () => root.render(<App/>));
    await act(async () => (host.querySelector(".topbar-plan-button") as HTMLButtonElement).click());
    expect(host.querySelectorAll(".pricing-card")).toHaveLength(5);
    expect(host.querySelector(".pricing-card.current")?.textContent).toContain("Free");
    expect(host.querySelector(".pricing-card.current")?.textContent).toContain("AI Auto còn lại hôm nay");
    expect(host.querySelector(".pricing-card.current")?.textContent).toContain("AI Manual còn lại hôm nay");
    expect(host.querySelector(".pricing-card.current")?.textContent).toContain("1/1");
    expect(host.querySelector(".pricing-card.current")?.textContent).toContain("3/3");
    expect(host.textContent).toContain("0385287824");
    expect(host.querySelector('a[href="https://zalo.me/0385287824"]')).not.toBeNull();
  });
  it("finds the top bar setting without Vietnamese accents and persists the new choice across reloads", async () => {
    const openSettings = async () => {
      const trigger = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Cài đặt"))!;
      await act(async () => trigger.click());
    };
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".main-area")?.getAttribute("data-topbar-pinned")).toBe("false");
    expect(localStorage.getItem(STICKY_TOPBAR_KEY)).toBeNull();
    // v5.30.2 wrote "true" automatically even when the setting had never been touched.
    localStorage.setItem("mindcanvas:sticky-topbar:v1", "true");
    await act(async () => root.render(null));
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".main-area")?.getAttribute("data-topbar-pinned")).toBe("false");
    await openSettings();
    expect(host.querySelectorAll(".settings-categories button")).toHaveLength(6);
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "  thanh   tren ");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector(".settings-categories button")?.textContent).toContain("Ghim thanh trên khi cuộn");
    expect(host.querySelector(".settings-content [data-setting]")?.getAttribute("data-setting")).toBe("sticky-topbar");
    await act(async () => search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(search.value).toBe("");
    const toggle = host.querySelector<HTMLInputElement>('[data-setting="sticky-topbar"] [role="switch"]')!;
    expect(document.activeElement).toBe(toggle);
    expect(toggle.checked).toBe(false);
    await act(async () => toggle.click());
    expect(host.querySelector(".main-area")?.getAttribute("data-topbar-pinned")).toBe("true");
    expect(localStorage.getItem(STICKY_TOPBAR_KEY)).toBe("true");
    await act(async () => root.render(null));
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".main-area")?.getAttribute("data-topbar-pinned")).toBe("true");
    await openSettings();
    await act(async () => host.querySelector<HTMLInputElement>('[data-setting="sticky-topbar"] [role="switch"]')!.click());
    expect(host.querySelector(".main-area")?.getAttribute("data-topbar-pinned")).toBe("false");
    expect(localStorage.getItem(STICKY_TOPBAR_KEY)).toBe("false");
  });
  it("shows toolbar position controls in settings and persists the choice", async () => {
    await act(async () => root.render(<App/>));
    const settings = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Cài đặt")) as HTMLButtonElement;
    await act(async () => settings.click());
    const canvasSettings = [...host.querySelectorAll<HTMLButtonElement>(".settings-category")].find(button => button.querySelector("strong")?.textContent === "Canvas")!;
    await act(async () => canvasSettings.click());
    expect(host.querySelectorAll(".toolbar-position-options button")).toHaveLength(4);
    const left = [...host.querySelectorAll<HTMLButtonElement>(".toolbar-position-options button")].find(button => button.textContent === "Trái")!;
    await act(async () => left.click());
    expect(localStorage.getItem("mindcanvas:toolbar-position")).toBe("left");
  });
  it("does not expose the removed canvas hover-focus setting", async () => {
    await act(async () => root.render(<App/>));
    const settings = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Cài đặt")) as HTMLButtonElement;
    await act(async () => settings.click());
    const canvasSettings = [...host.querySelectorAll<HTMLButtonElement>(".settings-category")].find(button => button.querySelector("strong")?.textContent === "Canvas")!;
    await act(async () => canvasSettings.click());
    expect(host.querySelector('input[type="checkbox"][aria-label="Tự focus canvas khi rê chuột"]')).toBeNull();
    expect(localStorage.getItem("mindcanvas:canvas-hover-focus")).toBeNull();
  });
  it("keeps Share reachable from the iOS project menu for a local project", async () => {
    const originalUserAgent = navigator.userAgent;
    const originalPlatform = navigator.platform;
    const originalMaxTouchPoints = navigator.maxTouchPoints;
    try {
      Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
      Object.defineProperty(navigator, "platform", { configurable: true, value: "iPhone" });
      Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
      const board = blankBoard("iOS share");
      cacheProject(null, { board, id: board.id, title: board.title, updatedAt: board.updatedAt, folderId: null, pending: false });
      await import("./components/CanvasBoard");
      await act(async () => root.render(<App />));
      await act(async () => (host.querySelector(".project-open") as HTMLButtonElement).click());
      await act(async () => (host.querySelector(".mobile-project-menu-trigger") as HTMLButtonElement).click());
      expect([...host.querySelectorAll<HTMLButtonElement>(".mobile-project-sheet-grid button")].some(button => button.textContent?.includes("Chia sẻ project"))).toBe(true);
    } finally {
      Object.defineProperty(navigator, "userAgent", { configurable: true, value: originalUserAgent });
      Object.defineProperty(navigator, "platform", { configurable: true, value: originalPlatform });
      Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: originalMaxTouchPoints });
    }
  });
  it("hides the study pet even when an earlier session enabled it", async () => {
    localStorage.setItem("mindcanvas:pet-visible", "true");
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".pet-companion")).toBeNull();
    const settings = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Cài đặt"))!;
    await act(async () => settings.click());
    const focus = [...host.querySelectorAll<HTMLButtonElement>(".settings-category")].find(button => button.querySelector("strong")?.textContent === "Tập trung")!;
    await act(async () => focus.click());
    expect(host.querySelector('[data-setting="pet"]')).toBeNull();
    expect(host.querySelector('[data-setting="focus-timer"]')).not.toBeNull();
    expect(localStorage.getItem("mindcanvas:pet-visible")).toBe("true");
  });
  it("keeps the floating timer available across the workspace and supports minimize/hide", async () => {
    localStorage.setItem("mindcanvas:show-focus-timer:v1", "true");
    await act(async () => root.render(<App/>));
    expect(host.querySelector(".floating-timer")).not.toBeNull();
    await act(async () => (host.querySelector('[aria-label="Thu nhỏ"]') as HTMLButtonElement).click());
    expect(host.querySelector(".floating-timer")?.classList.contains("minimized")).toBe(true);
    await act(async () => (host.querySelector('[aria-label="Phóng to"]') as HTMLButtonElement).click());
    await act(async () => (host.querySelector('[aria-label="Ẩn"]') as HTMLButtonElement).click());
    expect(host.querySelector(".floating-timer")).toBeNull();
    await act(async () => (host.querySelector('[aria-label="Hiện bộ đếm"]') as HTMLButtonElement).click());
    expect(host.querySelector(".floating-timer")).not.toBeNull();
  });
});

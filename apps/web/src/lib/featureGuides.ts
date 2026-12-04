import type { HubTab } from "./learningNavigation";

export type GuideCategory =
  "workspace" | "canvas" | "learning" | "documents" | "tools" | "ai";

export type GuideDemo =
  "navigation" | "canvas" | "learning" | "lab" | "pdf" | "ai";

export type GuideStepKind = "target" | "practice";

export type GuideRequiredAction = {
  id: string;
  labelVi: string;
  labelEn: string;
};

export type GuideStepCompletion =
  | { type: "click"; selector?: string }
  | { type: "input"; selector: string; minLength?: number }
  | { type: "state"; selector: string; attribute?: string; value?: string }
  | { type: "route"; route: string }
  | { type: "action"; actions: GuideRequiredAction[] }
  | { type: "manual"; actions?: GuideRequiredAction[] };

export type GuideStep = {
  id?: string;
  target?: string;
  kind?: GuideStepKind;
  pointer?: boolean;
  unobstructed?: boolean;
  preferToolbarScroll?: boolean;
  preparePractice?: boolean;
  advanceWhenReady?: boolean;
  acceptExistingResult?: boolean;
  viewer?: boolean;
  context?: string;
  learningTab?: HubTab;
  alternatives?: Array<{ target: string; titleVi: string; titleEn: string; bodyVi: string; bodyEn: string }>;
  completion?: GuideStepCompletion;
  /** Let a navigation step be acknowledged when the requested route is already active. */
  skipWhenRoute?: string;
  titleVi: string;
  titleEn: string;
  bodyVi: string;
  bodyEn: string;
};

export type GuideDefinition = {
  id: string;
  trigger?: string;
  category: GuideCategory;
  titleVi: string;
  titleEn: string;
  summaryVi: string;
  summaryEn: string;
  gifSrc?: string;
  demo: GuideDemo;
  steps: GuideStep[];
  outcomeVi?: string;
  outcomeEn?: string;
};

export type GuideStatus = "unseen" | "active" | "completed" | "skipped";

export type GuideProgressEntry = {
  status: GuideStatus;
  startedAt?: string;
  completedAt?: string;
};

export type GuideProgress = Record<string, GuideProgressEntry>;

export type PageHelpScope = "workspace" | "canvas" | "learning" | "folders";

export function guideAutoplayEnabled(ownerId: string | null) {
  try { return localStorage.getItem(`mindcanvas:guide-autoplay:${ownerId ?? "guest"}`) !== "off"; }
  catch { return true; }
}

export function saveGuideAutoplay(ownerId: string | null, enabled: boolean) {
  try { localStorage.setItem(`mindcanvas:guide-autoplay:${ownerId ?? "guest"}`, enabled ? "on" : "off"); }
  catch { /* Storage can be unavailable in private browsing. */ }
}

export function guideTarget(selector?: string, allowClipped = false, root: ParentNode = document) {
  if (!selector) return null;
  try {
    return Array.from(root.querySelectorAll<HTMLElement | SVGElement>(selector)).find(element => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (!rect.width || !rect.height || style.visibility !== "visible" ||
          element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
      const track = element.closest(".drawing-toolbar-tools")?.getBoundingClientRect();
      return allowClipped || !track?.width ||
        (rect.left >= track.left - 1 && rect.right <= track.right + 1 && rect.top >= track.top - 1 && rect.bottom <= track.bottom + 1);
    }) ?? null;
  } catch { return null; }
}

export const GUIDE_PROGRESS_EVENT = "mindcanvas:feature-guide-progress";
export const GUIDE_REQUEST_EVENT = "mindcanvas:feature-guide-request";
export const FEATURE_GUIDE_ENTRIES = {
  "workspace-navigation": { target: ".home-controls .search-field", step: 0, routes: ["workspace", "canvas"] },
  "canvas-controls": { target: ".canvas-svg", step: 0, routes: ["canvas"] },
  "learning-hub": { target: ".learning-space-home-content", step: 1, routes: ["learning", "lab", "shared"] },
  "folder-manager": { target: '.workspace-folder-area[data-guide-files-view="folder"]', step: 1, routes: ["documents"] },
  "document-library": { target: '.workspace-folder-area[data-guide-files-view="all"]', step: 1, routes: ["documents", "viewer", "learning"] },
  "pdf-annotation": { target: '.document-viewer[data-guide-viewer="ready"][data-document-kind="pdf"]', step: 1, routes: ["viewer", "learning"] },
  "lab-simulation": { target: "dialog.lab-editor-dialog[open]", step: 3, routes: ["lab", "learning"] },
  "create-quiz": { target: "dialog.quiz-studio-dialog[open]", step: 1, routes: ["learning"] },
  "create-flashcards": { target: "dialog.flashcard-deck-dialog[open], dialog.flashcard-studio[open]", step: 1, routes: ["learning"] },
  "create-takenote": { target: ".takenote-builder", step: 1, routes: ["learning"] },
} satisfies Record<string, { target: string; step: number; routes: string[] }>;

export type FeatureGuideEntryId = keyof typeof FEATURE_GUIDE_ENTRIES;

export function requestFeatureGuide(guideId: FeatureGuideEntryId, context?: { boardId: string } | { documentId?: string; viewerSessionId: string; kind: string }) {
  window.dispatchEvent(new CustomEvent(GUIDE_REQUEST_EVENT, { detail: { ...context, guideId } }));
}
export const GUIDE_ACTION_EVENT = "mindcanvas:feature-guide-action";
export const GUIDE_CONTENT_VERSION = "v5.10.1";
// Guide completion is a user preference, not content that should reset on
// every release. Keep the current versioned key for migrations, but read the
// immediately preceding guide stores so a completed guide never auto-plays
// again after an update.
const LEGACY_GUIDE_VERSIONS = ["v5.10", "v5.9", "v5.8.1", "v5.8", "v5.7.4", "v5.7.3", "v5.7.2", "v5.7.1", "v5.7"];
let activeGuideSessionId: string | null = null;

function newSessionId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `guide-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function beginGuideSession() {
  activeGuideSessionId = newSessionId();
  return activeGuideSessionId;
}

export function endGuideSession(sessionId: string | null) {
  if (!sessionId || activeGuideSessionId === sessionId) activeGuideSessionId = null;
}

/**
 * Components publish meaningful user actions instead of letting a guide infer
 * completion from a random click. This keeps practice steps honest and also
 * makes the flow testable without coupling it to a particular layout.
 */
export function emitGuideAction(name: string, payload?: unknown) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(GUIDE_ACTION_EVENT, {
      detail: { name, payload, guideSessionId: activeGuideSessionId, at: Date.now() },
    }),
  );
}

export function practiceActionsForGuide(
  guideId: string,
): GuideRequiredAction[] {
  const actions: Record<string, GuideRequiredAction[]> = {
    "workspace-navigation": [
      {
        id: "workspace:project-created",
        labelVi: "Tạo project mới",
        labelEn: "Create a new project",
      },
      {
        id: "workspace:favorite",
        labelVi: "Thử nút Yêu thích",
        labelEn: "Try the Favorite button",
      },
      {
        id: "workspace:project-menu",
        labelVi: "Mở menu ba chấm",
        labelEn: "Open the three-dot menu",
      },
    ],
    "canvas-controls": [
      { id: "canvas:draw", labelVi: "Vẽ một nét", labelEn: "Draw a stroke" },
      {
        id: "canvas:pan",
        labelVi: "Pan canvas bằng Hand/Space",
        labelEn: "Pan the canvas with Hand/Space",
      },
      {
        id: "canvas:erase",
        labelVi: "Xóa một phần nét vẽ",
        labelEn: "Erase part of a stroke",
      },
      {
        id: "canvas:rectangle",
        labelVi: "Tạo hình chữ nhật",
        labelEn: "Create a rectangle",
      },
    ],
    "learning-hub": [
      { id: "learning:tab:overview", labelVi: "Về trang học tập", labelEn: "Back to learning home" },
      {
        id: "learning:tab:flashcards",
        labelVi: "Mở Flashcard",
        labelEn: "Open Flashcards",
      },
      { id: "learning:tab:quiz", labelVi: "Mở Quiz", labelEn: "Open Quiz" },
      {
        id: "learning:tab:plan",
        labelVi: "Mở Kế hoạch học",
        labelEn: "Open Study plan",
      },
      {
        id: "learning:tab:progress",
        labelVi: "Mở Tiến độ",
        labelEn: "Open Progress",
      },
      { id: "learning:tab:lab", labelVi: "Mở Lab", labelEn: "Open Lab" },
      {
        id: "learning:tab:shared",
        labelVi: "Mở Được chia sẻ với tôi",
        labelEn: "Open Shared with me",
      },
      { id: "learning:tab:music", labelVi: "Mở Nhạc", labelEn: "Open Music" },
      { id: "learning:tab:tools", labelVi: "Mở Công cụ", labelEn: "Open Tools" },
    ],
    "folder-manager": [
      {
        id: "folder:created",
        labelVi: "Tạo thư mục mới",
        labelEn: "Create a new folder",
      },
      {
        id: "documents:library",
        labelVi: "Mở Tài liệu đã tải lên",
        labelEn: "Open Uploaded documents",
      },
    ],
    "lab-simulation": [
      {
        id: "lab:prompt",
        labelVi: "Tạo prompt HTML",
        labelEn: "Create the HTML prompt",
      },
      {
        id: "lab:html-input",
        labelVi: "Đưa HTML vào runner",
        labelEn: "Put HTML into the runner",
      },
      {
        id: "lab:run",
        labelVi: "Chạy thử mô phỏng",
        labelEn: "Run the simulation",
      },
      { id: "lab:save", labelVi: "Lưu Lab", labelEn: "Save the Lab" },
    ],
    "document-library": [
      {
        id: "documents:open",
        labelVi: "Mở một tài liệu",
        labelEn: "Open a document",
      },
      {
        id: "documents:back",
        labelVi: "Quay lại danh sách",
        labelEn: "Return to the list",
      },
    ],
    "pdf-annotation": [
      {
        id: "pdf:draw",
        labelVi: "Vẽ một nét trên PDF",
        labelEn: "Draw a stroke on the PDF",
      },
      {
        id: "pdf:export",
        labelVi: "Xuất PDF mới",
        labelEn: "Export a new PDF",
      },
    ],
    "tool-hold-shortcuts": [
      { id: "canvas:draw", labelVi: "Vẽ bằng Bút", labelEn: "Draw with Pen" },
      {
        id: "canvas:erase",
        labelVi: "Tẩy bằng Eraser",
        labelEn: "Erase with Eraser",
      },
      {
        id: "canvas:pan",
        labelVi: "Pan bằng Hand/Space",
        labelEn: "Pan with Hand/Space",
      },
    ],
  };
  return actions[guideId] ?? [];
}

/**
 * The selectors deliberately point at stable semantic classes instead of
 * generated React structure. A guide can therefore survive a small layout
 * refactor and still focus the control that the user needs to click.
 */
const fileLibraryStep: GuideStep = {
  target: ".manager-documents",
  context: ".workspace-folder-area",
  completion: { type: "state", selector: '[data-guide-files-view="all"]' },
  advanceWhenReady: true, pointer: true,
  titleVi: "Mở Tất cả tài liệu", titleEn: "Open All documents",
  bodyVi: "Trong Tệp của tôi, bấm Tất cả tài liệu để xem các tệp bạn đã tải lên.",
  bodyEn: "In My files, choose All documents to see your uploaded files.",
};

function guideStep(target: string, titleVi: string, titleEn: string, bodyVi: string, bodyEn: string, options: Partial<GuideStep> = {}): GuideStep {
  return { target, titleVi, titleEn, bodyVi, bodyEn, ...options };
}

const stepState = (selector: string): Partial<GuideStep> => ({
  completion: { type: "state", selector }, advanceWhenReady: true, pointer: true,
});

const stepInput = (selector: string): Partial<GuideStep> => ({
  completion: { type: "input", selector },
});

const stepAction = (id: string, labelVi: string, labelEn: string): Partial<GuideStep> => ({
  completion: { type: "action", actions: [{ id, labelVi, labelEn }] }, pointer: true,
});

function createQuizGuide(): GuideDefinition {
  return {
    id: "create-quiz", category: "ai", demo: "ai",
    titleVi: "Tạo Quiz", titleEn: "Create a Quiz",
    summaryVi: "Soạn prompt, kiểm tra câu hỏi và mở Quiz vừa tạo.",
    summaryEn: "Compose a prompt, validate questions, and launch the new Quiz.",
    steps: [
      guideStep('[data-guide-target="quiz-create"]', "Mở trình tạo Quiz", "Open the Quiz creator", "Bấm Tạo Quiz ở góc trên danh sách.", "Choose Create Quiz above the library.", { context: '[data-guide-learning-tab="quiz"]' }),
      guideStep('[data-guide-target="quiz-ai-manual"]', "Chọn AI Manual", "Select AI Manual", "Dùng chế độ nhận kết quả JSON từ AI của bạn.", "Use the mode that imports JSON from your AI tool.", stepState('[data-guide-target="quiz-ai-manual"][aria-selected="true"]')),
      guideStep('[data-guide-target="quiz-copy"]', "Thiết lập và sao chép prompt", "Set up and copy the prompt", "Chọn số câu, ngôn ngữ và thêm yêu cầu. Bấm Sao chép prompt. Bạn có thể dùng JSON mẫu ở bước sau.", "Set the question count and language, then copy the prompt. Sample JSON is available in the next step.", { ...stepAction("quiz-guide:copy", "Sao chép prompt", "Copy the prompt"), acceptExistingResult: true }),
      guideStep("dialog.quiz-studio-dialog .quiz-studio-json", "Nhập JSON", "Import JSON", "Dán nội dung hoặc dùng JSON mẫu bên dưới. Bấm Tiếp tục khi ô đã có nội dung.", "Paste the results or use the sample JSON below. Continue once the field contains JSON.", stepInput('[data-guide-target="quiz-json"]')),
      guideStep('[data-guide-target="quiz-validate"]', "Kiểm tra kết quả", "Validate results", "Bấm Kiểm tra kết quả để mở bản xem trước và kiểm tra đáp án.", "Validate the result to preview the questions and their answers.", stepAction("quiz-guide:validate", "Kiểm tra kết quả", "Validate results")),
      guideStep('[data-guide-target="quiz-save"]', "Lưu Quiz", "Save the Quiz", "Chỉnh câu hỏi hoặc đáp án nếu cần rồi bấm Tạo Quiz.", "Edit the questions or answers if needed, then choose Create Quiz.", stepAction("quiz-guide:save", "Lưu Quiz", "Save the Quiz")),
      guideStep('[data-guide-target="quiz-practice-open"]', "Mở Quiz vừa tạo", "Open the new Quiz", "Bấm Bắt đầu trên thẻ Quiz vừa lưu, rồi bấm Hoàn tất.", "Start the newly saved Quiz, then choose Done.", stepAction("quiz-guide:open", "Mở Quiz", "Open the Quiz")),
    ],
  };
}

function createFlashcardsGuide(): GuideDefinition {
  return {
    id: "create-flashcards", category: "ai", demo: "learning",
    titleVi: "Tạo Flashcard", titleEn: "Create Flashcards",
    summaryVi: "Tạo bộ thẻ, nhập kết quả JSON, xem trước hai mặt và ôn thử.",
    summaryEn: "Create a deck, import JSON, preview both sides, and start reviewing.",
    steps: [
      guideStep('[data-guide-target="flash-deck-new"]', "Chọn bộ thẻ thực hành", "Choose a practice deck", "Mở một bộ thẻ hoặc bấm Bộ thẻ mới nếu bạn muốn tạo bộ riêng để thực hành.", "Open an existing deck or choose New deck to make a separate one.", stepState('.flashcard-deck-dialog[open], .flashcards-content:not([hidden]) .flashcards-ai-trigger')),
      guideStep('[data-guide-target="flash-deck-save"]', "Mở bộ thẻ", "Open the deck", "Nếu đang tạo bộ mới, đặt tên rồi bấm Lưu.", "If you are creating a deck, name it and choose Save.", stepState(".flashcards-content:not([hidden]) .flashcards-ai-trigger")),
      guideStep(".flashcards-ai-trigger", "Mở trình tạo thẻ", "Open the card generator", "Bấm nút tạo thẻ bằng AI trong bộ thẻ đang mở.", "Open the AI card generator for the selected deck."),
      guideStep('.flashcard-studio [data-guide-target="ai-manual"]', "Chọn AI Manual", "Select AI Manual", "Chọn chế độ nhập kết quả JSON.", "Select the mode that imports JSON.", stepState('.flashcard-studio [data-guide-target="ai-manual"][aria-selected="true"]')),
      guideStep('[data-guide-target="flash-copy"]', "Sao chép prompt", "Copy the prompt", "Chọn số thẻ, thêm yêu cầu rồi sao chép prompt. Có thể dùng JSON mẫu ở bước sau.", "Set the card count and requirements, then copy the prompt. Sample JSON is available in the next step.", { ...stepAction("flash-guide:copy", "Sao chép prompt", "Copy the prompt"), acceptExistingResult: true }),
      guideStep("dialog.flashcard-studio .quiz-studio-json", "Nhập JSON", "Import JSON", "Dán kết quả hoặc dùng JSON mẫu. Bấm Tiếp tục khi ô có nội dung.", "Paste the results or use the sample JSON, then choose Continue.", stepInput('[data-guide-target="flash-json"]')),
      guideStep('[data-guide-target="flash-validate"]', "Kiểm tra hai mặt thẻ", "Preview both sides", "Bấm Kiểm tra kết quả để xem mặt trước và mặt sau.", "Validate the results to see the front and back of each card.", stepAction("flash-guide:validate", "Mở bản xem trước", "Open the preview")),
      guideStep('[data-guide-target="flash-save"]', "Thêm thẻ vào bộ", "Add the cards to the deck", "Kiểm tra bản xem trước rồi lưu thẻ vào bộ đang mở.", "Check the preview and add the cards to the selected deck.", stepAction("flash-guide:save", "Lưu thẻ", "Save the cards")),
      guideStep('[data-guide-target="flash-study-menu"]', "Mở chế độ học", "Open study options", "Bấm Bắt đầu học để thấy các cách ôn tập.", "Open the study options for this deck."),
      guideStep('[data-guide-target="flash-study"]', "Ôn thử", "Start reviewing", "Chọn học theo thứ tự để mở thẻ đầu tiên, rồi bấm Hoàn tất.", "Study in order to open the first card, then choose Done.", stepAction("flash-guide:review", "Bắt đầu ôn tập", "Start reviewing")),
    ],
  };
}

function createTakenoteGuide(): GuideDefinition {
  return {
    id: "create-takenote", category: "ai", demo: "ai",
    titleVi: "Tạo Takenote", titleEn: "Create a Takenote",
    summaryVi: "Tạo ghi chú kiến thức hoặc bài học HTML rồi lưu vào Tài liệu.",
    summaryEn: "Create study notes or an HTML lesson and save it to Documents.",
    steps: [
      guideStep('[data-guide-target="takenote-create"]', "Mở Takenote", "Open Takenote", "Chọn Takenote trong trang Tạo tài liệu.", "Choose Takenote in Create documents.", stepState(".takenote-builder")),
      guideStep(".note-format-options", "Chọn cách trình bày", "Choose a format", "Chọn Takenote kiến thức hoặc Learning Hub HTML rồi bấm Tiếp tục.", "Choose study notes or Learning Hub HTML, then continue.", { completion: { type: "manual" } }),
      guideStep('.takenote-builder [data-guide-target="ai-manual"]', "Chọn AI Manual", "Select AI Manual", "Chọn chế độ nhập kết quả từ AI do bạn sử dụng.", "Choose the mode that imports the results from your AI tool.", stepState('.takenote-builder [data-guide-target="ai-manual"][aria-pressed="true"]')),
      guideStep('[data-guide-target="note-copy"]', "Chuẩn bị và sao chép prompt", "Set up and copy the prompt", "Chọn thuộc tính và thêm nguồn nếu cần. Bấm sao chép prompt. Bước sau có mẫu Markdown và HTML để thực hành.", "Choose settings and add sources if needed. Copy the prompt. Markdown and HTML examples are available in the next step.", { ...stepAction("note-guide:copy", "Sao chép prompt", "Copy the prompt"), acceptExistingResult: true }),
      guideStep(".note-import-panel", "Nhập và xem Takenote", "Import and preview the Takenote", "Chọn tệp đúng định dạng hoặc dán Markdown hay HTML. Với nội dung dán hoặc nội dung mẫu, bấm Nhập & xem để mở bản xem trước.", "Choose a file in the selected format or paste Markdown or HTML. For pasted or sample content, choose Import and preview.", stepState(".note-result:not([hidden])")),
      guideStep('[data-guide-target="note-save"]', "Lưu vào Tài liệu", "Save to Documents", "Xem lại nội dung, bấm Lưu vào Tài liệu rồi Hoàn tất.", "Review the content, save it to Documents, then choose Done.", stepAction("note-guide:save", "Lưu vào Tài liệu", "Save to Documents")),
    ],
  };
}

export const GUIDE_DEFINITIONS: GuideDefinition[] = [
  createQuizGuide(),
  createFlashcardsGuide(),
  createTakenoteGuide(),
  {
    id: "workspace-navigation",
    trigger: "workspace",
    category: "workspace",
    titleVi: "Làm quen Workspace",
    titleEn: "Meet your Workspace",
    summaryVi:
      "Tìm project, tạo canvas đầu tiên và quay về danh sách.",
    summaryEn:
      "Find projects, create your first canvas, and return to the list.",
    gifSrc: "/guides/workspace-navigation.gif",
    demo: "navigation",
    outcomeVi:
      "Tạo được project đầu tiên trong Workspace.",
    outcomeEn: "Create your first project in Workspace.",
    steps: [
      {
        target: ".home-controls .search-field",
        completion: { type: "manual" },
        titleVi: "Tìm project",
        titleEn: "Find a project",
        bodyVi: "Dùng ô này để tìm theo tên project hoặc chữ đã lưu trong canvas.",
        bodyEn: "Use this field to find projects by name or text saved on a canvas.",
      },
      {
        target: ".workspace-create-button",
        titleVi: "Mở hộp tạo project",
        titleEn: "Open the new project form",
        bodyVi: "Bấm Project mới để chọn loại canvas và đặt tên.",
        bodyEn: "Select New project to choose a canvas type and enter a name.",
      },
      {
        target: ".guide-project-create-submit",
        pointer: true,
        completion: { type: "action", actions: [{ id: "workspace:project-created", labelVi: "Tạo project", labelEn: "Create project" }] },
        titleVi: "Tạo project đầu tiên",
        titleEn: "Create your first project",
        bodyVi: "Đặt tên hoặc dùng tên có sẵn, rồi bấm Tạo. Bước này hoàn tất khi canvas mới mở.",
        bodyEn: "Enter a name or keep the default, then select Create. This step ends when the new canvas opens.",
      },
      {
        target: ".mobile-canvas-back, .canvas-desktop-topbar .shell-back",
        pointer: true,
        completion: { type: "route", route: "workspace" },
        titleVi: "Quay về Workspace",
        titleEn: "Return to Workspace",
        bodyVi: "Bấm nút quay lại để thấy project vừa tạo trong danh sách.",
        bodyEn: "Select Back to find your new project in the list.",
      },
    ],
  },
  {
    id: "canvas-controls",
    trigger: "canvas",
    category: "canvas",
    titleVi: "Điều khiển canvas",
    titleEn: "Canvas controls",
    summaryVi: "Thử Bút và Hình chữ nhật trên một canvas thực hành.",
    summaryEn: "Try Pen and Rectangle on a practice canvas.",
    gifSrc: "/guides/canvas-controls.gif",
    demo: "canvas",
    outcomeVi: "Vẽ nét và tạo hình trên canvas.",
    outcomeEn: "Draw a stroke and create a shape on a canvas.",
    steps: [
      {
        target: ".drawing-toolbar",
        preparePractice: true,
        completion: { type: "manual" },
        titleVi: "Làm quen thanh công cụ",
        titleEn: "Meet the drawing toolbar",
        bodyVi: "Bút và công cụ tạo hình nằm trong thanh này. Mở một canvas mới để thực hành.",
        bodyEn: "This toolbar contains Pen and shape tools. Open a new canvas to practise.",
      },
      {
        target: ".guide-project-create-submit",
        preparePractice: true,
        pointer: true,
        completion: { type: "action", actions: [{ id: "canvas:practice-created", labelVi: "Tạo canvas thực hành", labelEn: "Create practice canvas" }] },
        titleVi: "Tạo canvas thực hành",
        titleEn: "Create a practice canvas",
        bodyVi: "Đặt tên rồi bấm Tạo. Cuối bài, bạn có thể giữ canvas này hoặc đưa vào Thùng rác.",
        bodyEn: "Name the canvas and select Create. At the end, you can keep it or move it to Trash.",
      },
      {
        target: '[data-tool="pen"]',
        pointer: true,
        completion: { type: "action", actions: [{ id: "canvas:tool:pen", labelVi: "Chọn Bút", labelEn: "Choose Pen" }] },
        preferToolbarScroll: true,
        alternatives: [
          { target: '.toolbar-toggle[aria-expanded="false"]', titleVi: "Mở thanh công cụ", titleEn: "Expand the toolbar", bodyVi: "Bấm để hiện Bút và các công cụ vẽ.", bodyEn: "Select this button to reveal Pen and other drawing tools." },
          { target: '.canvas-more-tools-trigger[aria-expanded="false"]', titleVi: "Mở Thêm công cụ", titleEn: "Open More tools", bodyVi: "Bấm để tìm Bút trong danh sách công cụ.", bodyEn: "Select this button to find Pen in the tools list." },
        ],
        titleVi: "Chọn Bút",
        titleEn: "Choose Pen",
        bodyVi: "Bấm Bút để chuyển sang vẽ tự do.",
        bodyEn: "Select Pen to start freehand drawing.",
      },
      {
        target: ".canvas-svg",
        unobstructed: true,
        completion: { type: "action", actions: [{ id: "canvas:draw", labelVi: "Vẽ một nét", labelEn: "Draw a stroke" }] },
        titleVi: "Vẽ một nét",
        titleEn: "Draw a stroke",
        bodyVi: "Kéo chuột, ngón tay hoặc bút trên vùng trống của canvas.",
        bodyEn: "Drag a mouse, finger, or stylus across a blank area of the canvas.",
      },
      {
        target: '[data-tool="rect"]',
        pointer: true,
        completion: { type: "action", actions: [{ id: "canvas:tool:rect", labelVi: "Chọn Hình chữ nhật", labelEn: "Choose Rectangle" }] },
        alternatives: [
          { target: '.canvas-more-tools-trigger[aria-expanded="false"]', titleVi: "Mở Thêm công cụ", titleEn: "Open More tools", bodyVi: "Bấm để tìm Hình chữ nhật trong danh sách.", bodyEn: "Select this button to find Rectangle in the tools list." },
          { target: '.toolbar-toggle[aria-expanded="false"]', titleVi: "Mở thanh công cụ", titleEn: "Expand the toolbar", bodyVi: "Bấm để hiện các công cụ vẽ.", bodyEn: "Select this button to reveal the drawing tools." },
        ],
        titleVi: "Chọn Hình chữ nhật",
        titleEn: "Choose Rectangle",
        bodyVi: "Bấm Hình chữ nhật để chuyển sang công cụ tạo hình.",
        bodyEn: "Select Rectangle to switch to the shape tool.",
      },
      {
        kind: "practice",
        target: ".canvas-svg",
        unobstructed: true,
        completion: { type: "manual", actions: [{ id: "canvas:rectangle", labelVi: "Vẽ hình chữ nhật", labelEn: "Draw a rectangle" }] },
        titleVi: "Vẽ hình chữ nhật",
        titleEn: "Draw a rectangle",
        bodyVi: "Kéo trên canvas để vẽ hình chữ nhật. Sau đó chọn giữ hoặc đưa canvas thực hành vào Thùng rác.",
        bodyEn: "Drag across the canvas to draw a rectangle. Then keep the practice canvas or move it to Trash.",
      },
    ],
  },
  {
    id: "learning-hub",
    trigger: "learning",
    category: "learning",
    titleVi: "Không gian học tập",
    titleEn: "Learning Space",
    summaryVi: "Mở từng tính năng học tập và xem chính khu vực vừa chọn.",
    summaryEn: "Open each learning feature and review the selected area.",
    gifSrc: "/guides/learning-hub.gif",
    demo: "learning",
    outcomeVi:
      "Biết vị trí và công dụng của mọi khu vực trong Không gian học tập.",
    outcomeEn: "Know where every Learning Space area is and what it does.",
    steps: [
      {
        target: ".nav-learning",
        skipWhenRoute: "learning",
        titleVi: "Mở Không gian học tập",
        titleEn: "Open Learning Space",
        bodyVi: "Bấm Không gian học tập trên thanh bên.",
        bodyEn: "Click Learning Space in the sidebar.",
      },
      {
        target: ".learning-space-home-content",
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        completion: { type: "manual" },
        titleVi: "Tổng quan",
        titleEn: "Overview",
        bodyVi:
          "Trang chủ giúp chọn công cụ học, xem kế hoạch hôm nay và tiếp tục mục vừa mở.",
        bodyEn:
          "The home page shows learning tools, today’s plan and the most recently opened area.",
      },
      {
        target: '.learning-space button[data-guide-tab="flashcards"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Flashcard",
        titleEn: "Open Flashcards",
        bodyVi: "Bấm Flashcard để xem khu vực tạo bộ thẻ và ôn tập.",
        bodyEn: "Click Flashcards to open deck creation and review.",
      },
      {
        target: ".flashcards-page",
        learningTab: "flashcards",
        context: '[data-guide-learning-tab="flashcards"]',
        completion: { type: "manual" },
        titleVi: "Flashcard",
        titleEn: "Flashcards",
        bodyVi:
          "Tại đây bạn có thể tạo bộ thẻ bằng file hoặc thủ công, chỉnh sửa thẻ và bắt đầu phiên ôn tập.",
        bodyEn:
          "Create decks from a file or manually, edit cards and start a review session here.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="quiz"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Quiz",
        titleEn: "Open Quiz",
        bodyVi: "Bấm Quiz để xem khu vực bài kiểm tra.",
        bodyEn: "Click Quiz to open the test area.",
      },
      {
        target: ".quiz-page",
        learningTab: "quiz",
        context: '[data-guide-learning-tab="quiz"]',
        completion: { type: "manual" },
        titleVi: "Quiz",
        titleEn: "Quiz",
        bodyVi:
          "Quiz hỗ trợ tạo câu hỏi, chọn chế độ học/luyện thi và xem giải thích sau khi trả lời.",
        bodyEn:
          "Quiz supports question creation, study or exam modes and answer explanations.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="plan"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Kế hoạch học",
        titleEn: "Open Study plan",
        bodyVi: "Bấm Kế hoạch học để thiết kế lịch học theo ngày.",
        bodyEn: "Click Study plan to design a daily schedule.",
      },
      {
        target: ".study-planner-panel",
        learningTab: "plan",
        context: '[data-guide-learning-tab="plan"]',
        completion: { type: "manual" },
        titleVi: "Kế hoạch học",
        titleEn: "Study plan",
        bodyVi:
          "Chọn bộ thẻ, nhiệm vụ, mục tiêu và ngày nghỉ; bạn cũng có thể nhờ AI gợi ý kế hoạch.",
        bodyEn:
          "Choose decks, tasks, targets and rest days, or ask AI to suggest a plan.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="progress"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Tiến độ",
        titleEn: "Open Progress",
        bodyVi: "Bấm Tiến độ để xem kết quả học tập.",
        bodyEn: "Click Progress to review learning results.",
      },
      {
        target: ".progress-panel",
        learningTab: "progress",
        context: '[data-guide-learning-tab="progress"]',
        completion: { type: "manual" },
        titleVi: "Tiến độ học",
        titleEn: "Learning progress",
        bodyVi:
          "Khu vực này tổng hợp chuỗi học, số thẻ đã ôn, điểm Quiz và lịch sử gần đây.",
        bodyEn:
          "This area summarizes streaks, reviewed cards, Quiz scores and recent history.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="lab"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Lab",
        titleEn: "Open Lab",
        bodyVi: "Bấm Lab để tạo và chạy mô phỏng HTML tương tác.",
        bodyEn: "Click Lab to create and run interactive HTML simulations.",
      },
      {
        target: ".lab-page",
        learningTab: "lab",
        context: '[data-guide-learning-tab="lab"]',
        completion: { type: "manual" },
        titleVi: "Lab tương tác",
        titleEn: "Interactive Lab",
        bodyVi:
          "Lab giúp tạo prompt, nhận file HTML, chạy thử trong sandbox, lưu và tải mô phỏng.",
        bodyEn:
          "Lab creates prompts, accepts HTML files, runs them in a sandbox, and saves or downloads simulations.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="shared"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Được chia sẻ với tôi",
        titleEn: "Open Shared with me",
        bodyVi:
          "Bấm mục này để xem Flashcard, Quiz và Lab được người khác chia sẻ.",
        bodyEn:
          "Open this area to see Flashcards, Quizzes and Labs shared by other people.",
      },
      {
        target: ".shared-learning",
        learningTab: "shared",
        context: ".shared-learning",
        completion: { type: "manual" },
        titleVi: "Học liệu được chia sẻ",
        titleEn: "Shared learning",
        bodyVi:
          "Bạn có thể mở và học nội dung được chia sẻ mà không sửa bản gốc của chủ sở hữu.",
        bodyEn:
          "Open and study shared content without changing the owner's original.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="music"]',
        completion: {
          type: "action",
          actions: [
            {
              id: "learning:tab:music",
              labelVi: "Mở Nhạc",
              labelEn: "Open Music",
            },
          ],
        },
        titleVi: "Mở Nhạc",
        titleEn: "Open Music",
        bodyVi: "Bấm Nhạc để mở thư viện âm thanh học tập.",
        bodyEn: "Click Music to open the study soundtrack library.",
      },
      {
        target: ".music-page",
        learningTab: "music",
        context: '[data-guide-learning-tab="music"]',
        completion: { type: "manual" },
        titleVi: "Nhạc học tập",
        titleEn: "Study music",
        bodyVi:
          "Thêm file hoặc link YouTube, YouTube Music, Spotify, SoundCloud; sau đó dùng phát, tạm dừng, âm lượng, lặp và Dynamic Island.",
        bodyEn:
          "Add a file or YouTube, YouTube Music, Spotify or SoundCloud link, then use play, pause, volume, repeat and Dynamic Island.",
      },
      {
        target: '[data-guide-target="learning-overview"], [data-guide-target="learning-inbox-back"]',
        advanceWhenReady: true,
        completion: { type: "state", selector: '[data-guide-learning-tab="overview"]' },
        titleVi: "Về trang học tập", titleEn: "Back to learning home",
        bodyVi: "Quay về trang chủ để chọn công cụ tiếp theo. Nội dung đang mở được giữ trong phiên này.",
        bodyEn: "Return home to choose another tool. Your open content stays in this visit.",
      },
      {
        target: '.learning-space button[data-guide-tab="tools"]',
        learningTab: "overview",
        context: '[data-guide-learning-tab="overview"]',
        titleVi: "Mở Công cụ",
        titleEn: "Open Tools",
        bodyVi: "Bấm Công cụ để mở trình xem tài liệu dùng chung thư viện đã tải lên.",
        bodyEn: "Click Tools to open the document viewer backed by the shared uploaded library.",
      },
      {
        target: ".workspace-folder-area, .document-tools-page",
        learningTab: "tools",
        context: '[data-guide-learning-tab="tools"]',
        completion: { type: "manual" },
        titleVi: "Bộ công cụ tài liệu",
        titleEn: "Document tools",
        bodyVi: "Xem tài liệu trong thư viện; PDF có thể chú thích và xuất thành bản sao.",
        bodyEn: "View documents from the library; PDFs can be annotated and exported as copies.",
      },
    ],
  },
  {
    id: "folder-manager",
    trigger: "documents",
    category: "documents",
    titleVi: "Quản lý thư mục",
    titleEn: "Folder Manager",
    summaryVi: "Tạo thư mục, sắp xếp project và mở lại tài liệu đã tải lên.",
    summaryEn:
      "Create folders, organize projects and reopen uploaded documents.",
    gifSrc: "/guides/document-library.gif",
    demo: "navigation",
    outcomeVi: "Tạo được thư mục và biết cách mở thư viện tài liệu.",
    outcomeEn: "Create a folder and know how to open the document library.",
    steps: [
      {
        target: ".manage-folders-button",
        skipWhenRoute: "documents",
        titleVi: "Mở Quản lý thư mục",
        titleEn: "Open Folder Manager",
        bodyVi:
          "Bấm Quản lý thư mục trên thanh bên để mở khu vực sắp xếp dữ liệu.",
        bodyEn:
          "Click Folder Manager in the sidebar to open the organization area.",
      },
      {
        target: ".workspace-folder-browser",
        completion: { type: "manual" },
        titleVi: "Quản lý thư mục",
        titleEn: "Folder Manager",
        bodyVi:
          "Cây thư mục ở thanh bên trái. Khung chính hiển thị thư mục con, tài liệu và project ở cấp đang mở.",
        bodyEn:
          "The sidebar contains the folder tree. The main area shows the subfolders, files and projects in the current folder.",
      },
      {
        target: ".files-new-menu > summary",
        titleVi: "Tạo thư mục mới",
        titleEn: "Create a folder",
        bodyVi: "Bấm + Mới, rồi chọn Thư mục mới.",
        bodyEn: "Open + New and choose New folder.",
      },
      {
        target: ".guide-folder-name-input",
        completion: {
          type: "input",
          selector: ".guide-folder-name-input",
          minLength: 1,
        },
        titleVi: "Đặt tên thư mục",
        titleEn: "Name the folder",
        bodyVi: "Nhập tên cho thư mục mới.",
        bodyEn: "Enter a name for the new folder.",
      },
      {
        target: ".guide-folder-create-submit",
        completion: {
          type: "action",
          actions: [
            {
              id: "folder:created",
              labelVi: "Tạo thư mục mới",
              labelEn: "Create a new folder",
            },
          ],
        },
        titleVi: "Bấm Tạo",
        titleEn: "Choose Create",
        bodyVi: "Bấm Tạo và chờ thư mục xuất hiện trong danh sách.",
        bodyEn: "Click Create and wait for the folder to appear in the list.",
      },
      {
        target: ".manager-documents",
        completion: {
          type: "action",
          actions: [
            {
              id: "documents:library",
              labelVi: "Mở Tài liệu đã tải lên",
              labelEn: "Open Uploaded documents",
            },
          ],
        },
        titleVi: "Mở Tài liệu đã tải lên",
        titleEn: "Open Uploaded documents",
        bodyVi:
          "Bấm Tất cả tài liệu để xem tệp ở gốc và trong các thư mục.",
        bodyEn:
          "Select All documents to see files in the root and in folders.",
      },
      {
        target: ".workspace-library-box",
        completion: { type: "manual" },
        titleVi: "Thư viện tài liệu",
        titleEn: "Document library",
        bodyVi:
          "Danh sách hiển thị tên, loại và ngày cập nhật. Bấm một dòng hoặc biểu tượng con mắt để mở viewer; sau đó có thể quay lại danh sách.",
        bodyEn:
          "The list shows name, type and update date. Click a row or the eye icon to open its viewer, then return to the list.",
      },
    ],
  },
  {
    id: "lab-simulation",
    trigger: "lab",
    category: "ai",
    titleVi: "Tạo Lab tương tác",
    titleEn: "Build an interactive Lab",
    summaryVi:
      "Yêu cầu AI trả về file HTML, tải lên, chạy thử và lưu lại mô phỏng.",
    summaryEn:
      "Ask AI for an HTML file, upload it, run it safely and save the simulation.",
    gifSrc: "/guides/lab-simulation.gif",
    demo: "lab",
    outcomeVi: "Chạy thử và lưu được một mô phỏng HTML có thể tải xuống.",
    outcomeEn: "Run and save a downloadable HTML simulation.",
    steps: [
      {
        target: ".nav-learning",
        skipWhenRoute: "lab",
        advanceWhenReady: true,
        titleVi: "Đi tới Không gian học tập",
        titleEn: "Go to Learning Space",
        bodyVi:
          "Bước này cần thao tác thật: bấm Không gian học tập ở sidebar. Guide sẽ chờ đến khi trang học tập mở, không tự nhảy qua.",
        bodyEn:
          "This step requires a real action: click Learning Space in the sidebar. The guide waits until the study page opens.",
      },
      {
        target: '.learning-space button[data-guide-tab="lab"]',
        skipWhenRoute: "lab",
        advanceWhenReady: true,
        titleVi: "Mở tab Lab",
        titleEn: "Open the Lab tab",
        bodyVi:
          "Trong Không gian học tập, bấm đúng tab Lab. Khi tab đã mở, bước tiếp theo mới xuất hiện.",
        bodyEn:
          "In Learning Space, click the Lab tab. The next step appears only after the tab is actually open.",
      },
      {
        target: ".lab-add-button",
        ...stepState("dialog.lab-editor-dialog[open]"),
        titleVi: "Thêm Lab", titleEn: "Add Lab",
        bodyVi: "Thư viện hiển thị các Lab đã lưu. Bấm Thêm Lab để mở hộp thoại tạo nội dung.",
        bodyEn: "The library shows saved Labs. Click Add Lab to open the editor.",
      },
      {
        target: '[data-guide-target="lab-ai"]',
        context: "dialog.lab-editor-dialog[open]",
        ...stepState('[data-guide-target="lab-ai"][aria-selected="true"]'),
        titleVi: "Tạo bằng AI", titleEn: "Create with AI",
        bodyVi: "Chọn Tạo bằng AI, rồi chọn chế độ và nhập yêu cầu. Nếu đã có HTML, bạn có thể nhập trực tiếp.",
        bodyEn: "Choose Create with AI, select a mode and enter your request. Existing HTML can also be imported directly.",
      },
      {
        target: '[data-guide-target="lab-name"]',
        context: "dialog.lab-editor-dialog[open]",
        completion: {
          type: "input",
          selector: '[data-guide-target="lab-name"]',
          minLength: 2,
        },
        titleVi: "Chuẩn bị yêu cầu",
        titleEn: "Prepare the request",
        bodyVi:
          "Nhập tên Lab (ít nhất 2 ký tự), sau đó guide mới cho phép sang bước tạo prompt. Bạn vẫn có thể bổ sung môn học, nguồn và yêu cầu chi tiết.",
        bodyEn:
          "Enter a Lab name (at least 2 characters), then the guide allows the prompt step. You can also fill the subject, source and detailed request.",
      },
      {
        target: '[data-guide-target="lab-prompt"]',
        context: "dialog.lab-editor-dialog[open]",
        pointer: true,
        completion: {
          type: "action",
          actions: [
            {
              id: "lab:prompt",
              labelVi: "Tạo prompt HTML",
              labelEn: "Create the HTML prompt",
            },
          ],
        },
        titleVi: "Tạo prompt HTML",
        titleEn: "Create the HTML prompt",
        bodyVi:
          "Bấm nút này, sao chép prompt và gửi cho AI bạn chọn. Nhắc AI trả về file .html hoàn chỉnh để dễ tải xuống.",
        bodyEn:
          "Click this button, copy the prompt and send it to your AI provider. Ask for a complete .html file that can be downloaded.",
      },
      {
        target: ".lab-run-card",
        context: "dialog.lab-editor-dialog[open]",
        completion: {
          type: "action",
          actions: [
            {
              id: "lab:html-input",
              labelVi: "Đưa HTML vào runner",
              labelEn: "Put HTML into the runner",
            },
          ],
        },
        titleVi: "Đưa file HTML vào runner",
        titleEn: "Bring the HTML file into the runner",
        bodyVi:
          "Chọn file HTML AI trả về; hoặc chọn Dán / sửa HTML để nhập văn bản. Guide chờ đến khi đã có nội dung HTML.",
        bodyEn:
          "Choose the returned .html file or paste the complete document into Simulation HTML. The guide advances only after real HTML is received.",
      },
      {
        target: '[data-guide-target="lab-preview"]',
        context: "dialog.lab-editor-dialog[open]",
        pointer: true,
        completion: {
          type: "action",
          actions: [
            {
              id: "lab:run",
              labelVi: "Chạy thử mô phỏng",
              labelEn: "Run the simulation",
            },
          ],
        },
        titleVi: "Kiểm tra và chạy",
        titleEn: "Check and run",
        bodyVi:
          "Bấm Xem thử để kiểm tra Lab trong khung xem. Lỗi HTML được hiển thị ngay trong hộp thoại.",
        bodyEn:
          "Click Preview to open the preview panel. Unsafe external resources are reported before execution.",
      },
      {
        target: '[data-guide-target="lab-save"]',
        context: "dialog.lab-editor-dialog[open]",
        pointer: true,
        completion: {
          type: "action",
          actions: [
            { id: "lab:save", labelVi: "Lưu Lab", labelEn: "Save the Lab" },
          ],
        },
        titleVi: "Lưu Lab",
        titleEn: "Save the Lab",
        bodyVi:
          "Bấm nút Lưu Lab ở chân trang hoặc trên runner. Guide chờ xác nhận lưu thành công, không chỉ chờ click.",
        bodyEn:
          "Click Save Lab in the footer or runner. The guide waits for a successful save confirmation, not just a click.",
      },
      {
        kind: "practice",
        titleVi: "Tự tạo Lab của bạn",
        titleEn: "Build your own Lab",
        bodyVi:
          "Hãy tạo một prompt, chạy một file HTML nhỏ, thử một điều khiển trong preview và lưu Lab. Khi xong, bấm nút bên dưới.",
        bodyEn:
          "Create a prompt, run a small HTML file, try one control in the preview and save the Lab. When finished, use the button below.",
      },
    ],
  },
  {
    id: "document-library",
    category: "documents",
    titleVi: "Thư viện tài liệu",
    titleEn: "Document library",
    summaryVi: "Tìm tệp trong Tệp của tôi, mở đúng trình xem và quay lại danh sách.",
    summaryEn: "Find a file in My files, open its viewer, and return to the list.",
    gifSrc: "/guides/document-library.gif",
    demo: "pdf",
    steps: [
      fileLibraryStep,
      {
        target: '.document-library-list button:is([data-document-kind="pdf"], [data-document-kind="docx"], [data-document-kind="html"], [data-document-kind="pptx"], [data-document-kind="xlsx"])',
        context: ".workspace-folder-area",
        titleVi: "Chọn tài liệu", titleEn: "Choose a document",
        bodyVi: "Chọn một tệp PDF, DOCX, HTML, PPTX hoặc Excel. Nếu danh sách trống, hãy bỏ bộ lọc hoặc tải tệp lên.",
        bodyEn: "Choose a PDF, DOCX, HTML, PPTX, or Excel file. Clear the filter or upload a file if the list is empty.",
      },
      {
        viewer: true, target: '.document-viewer[data-guide-viewer="ready"]',
        completion: { type: "manual" },
        titleVi: "Đọc trong trình xem", titleEn: "Read in the viewer",
        bodyVi: "Cuộn để đọc. Dùng nút mở rộng ở thanh tiêu đề. Với PDF, bạn có thể thu phóng và chuyển trang. Các thao tác khác tùy định dạng tệp.",
        bodyEn: "Scroll to read. Use the expand button in the title bar. PDF supports zoom and page navigation. Other controls depend on the file format.",
      },
      {
        target: '[data-guide-target="document-back"], .document-viewer .document-viewer-actions [data-guide-target="document-close"]',
        completion: { type: "state", selector: ".workspace-folder-area" },
        advanceWhenReady: true, pointer: true,
        titleVi: "Quay lại danh sách", titleEn: "Return to the list",
        bodyVi: "Bấm nút quay lại để mở đúng thư mục hoặc danh sách vừa xem.", bodyEn: "Use Back to return to the folder or list you came from.",
      },
      {
        kind: "practice", completion: { type: "manual" },
        titleVi: "Hoàn tất", titleEn: "Finish",
        bodyVi: "Bạn đã mở và đọc một tệp trong Thư viện tài liệu.", bodyEn: "You opened and read a file in the Document library.",
      },
    ],
  },
  {
    id: "pdf-annotation",
    category: "documents",
    titleVi: "Đọc và chú thích PDF",
    titleEn: "Read and annotate PDF",
    summaryVi: "Mở PDF, bật công cụ vẽ trong chế độ mở rộng rồi xuất một bản sao đã chú thích.",
    summaryEn: "Open a PDF, enable drawing in expanded view, and export an annotated copy.",
    gifSrc: "/guides/pdf-annotation.gif",
    demo: "pdf",
    steps: [
      fileLibraryStep,
      {
        target: '.document-library-list button[data-document-kind="pdf"]',
        context: ".workspace-folder-area",
        titleVi: "Chọn PDF", titleEn: "Choose a PDF",
        bodyVi: "Chọn PDF bạn có quyền chú thích. Nếu chưa thấy PDF, bỏ bộ lọc hoặc tải lên một tệp để thực hành.",
        bodyEn: "Choose a PDF you can annotate. Clear the filter or upload a PDF if none are listed.",
      },
      {
        id: "pdf-viewer",
        viewer: true, target: '.document-viewer[data-document-kind="pdf"]',
        completion: { type: "state", selector: '.document-viewer[data-guide-viewer="ready"][data-document-kind="pdf"]' },
        advanceWhenReady: true,
        titleVi: "Mở trình xem PDF", titleEn: "Open the PDF viewer",
        bodyVi: "Đợi PDF tải xong để tiếp tục.", bodyEn: "Wait for the PDF to finish loading.",
      },
      {
        viewer: true, target: ".document-fullscreen-toggle",
        completion: { type: "state", selector: '.document-viewer[data-guide-pdf-tools="true"]' },
        advanceWhenReady: true, pointer: true,
        titleVi: "Mở rộng trình xem", titleEn: "Expand the viewer",
        bodyVi: "Bấm nút mở rộng để dùng công cụ chú thích.", bodyEn: "Expand the viewer to access annotation tools.",
      },
      {
        viewer: true, target: ".document-draw-toggle",
        completion: { type: "state", selector: '.document-viewer[data-guide-pdf-drawing="true"]' },
        advanceWhenReady: true, pointer: true,
        titleVi: "Bật Vẽ trên PDF", titleEn: "Enable Draw on PDF",
        bodyVi: "Bấm biểu tượng bút để hiện thanh chú thích.", bodyEn: "Click the pen icon to reveal the annotation toolbar.",
      },
      {
        viewer: true, target: '[data-guide-target="pdf-pen"]', pointer: true,
        completion: { type: "action", actions: [{ id: "pdf:tool:pen", labelVi: "Chọn Bút", labelEn: "Choose Pen" }] },
        titleVi: "Chọn Bút", titleEn: "Choose Pen",
        bodyVi: "Bấm Bút để thực hành. Bạn cũng có thể đổi sang Tô sáng hoặc Tẩy sau khi vẽ.",
        bodyEn: "Choose Pen to practice. You can switch to Highlighter or Eraser after drawing.",
      },
      {
        viewer: true, target: ".document-pdf-body", unobstructed: true,
        completion: { type: "action", actions: [{ id: "pdf:draw", labelVi: "Vẽ một nét", labelEn: "Draw a stroke" }] },
        titleVi: "Vẽ một nét trên PDF", titleEn: "Draw a stroke on the PDF",
        bodyVi: "Kéo trên một trang PDF để tạo nét chú thích.", bodyEn: "Drag on a PDF page to draw an annotation.",
      },
      {
        viewer: true, target: ".document-export-pdf", pointer: true,
        completion: { type: "action", actions: [{ id: "pdf:export", labelVi: "Xuất PDF", labelEn: "Export PDF" }] },
        titleVi: "Xuất bản sao PDF", titleEn: "Export a PDF copy",
        bodyVi: "Bấm Xuất PDF. Sau khi bản sao được tải xuống, bấm Hoàn tất.",
        bodyEn: "Click Export PDF. After the copy downloads, choose Done.",
      },
    ],
  },
  {
    id: "tool-hold-shortcuts",
    category: "canvas",
    titleVi: "Tool tạm thời bằng nhấn giữ",
    titleEn: "Temporary tools with press-and-hold",
    summaryVi:
      "Bấm nhanh để chọn lâu dài; nhấn giữ tool hoặc phím tắt để dùng tạm rồi tự quay về tool trước.",
    summaryEn:
      "Click quickly to keep a tool; hold a tool or shortcut for a temporary mode that restores on release.",
    gifSrc: "/guides/canvas-controls.gif",
    demo: "canvas",
    outcomeVi:
      "Dùng nhanh bút, eraser, highlight và hand mà không mất tool đang chọn.",
    outcomeEn:
      "Use pen, eraser, highlight and hand without losing your selected tool.",
    steps: [
      {
        target: ".workspace-nav-row > button:first-child",
        titleVi: "Quay về Workspace",
        titleEn: "Return to Workspace",
        bodyVi:
          "Bấm Workspace để tới nơi tạo canvas thực hành. Guide sẽ chờ trang Workspace hiện ra trước khi chỉ tool.",
        bodyEn:
          "Click Workspace to open a practice canvas. The guide waits for the Workspace page before pointing to a tool.",
      },
      {
        target: ".workspace-create-button",
        titleVi: "Tạo canvas thực hành",
        titleEn: "Create a practice canvas",
        bodyVi:
          "Bấm Tạo project mới, đặt tên rồi mở canvas. Ở cuối guide bạn có thể giữ hoặc đưa canvas vào thùng rác.",
        bodyEn:
          "Create and name a new project, then open its canvas. At the end you can keep it or move it to Trash.",
      },
      {
        target: ".guide-project-name-input",
        completion: {
          type: "input",
          selector: ".guide-project-name-input",
          minLength: 1,
        },
        titleVi: "Đặt tên canvas",
        titleEn: "Name the canvas",
        bodyVi: "Nhập tên bất kỳ. Nút Tạo sẽ sáng khi tên hợp lệ.",
        bodyEn:
          "Enter any name. Create becomes available once the name is valid.",
      },
      {
        target: ".guide-project-create-submit",
        titleVi: "Mở canvas mới",
        titleEn: "Open the new canvas",
        bodyVi:
          "Bấm Tạo để mở thanh công cụ thật. Guide sẽ chờ canvas tải xong.",
        bodyEn:
          "Click Create to open the real toolbar. The guide waits for the canvas to load.",
      },
      {
        target: '[data-tool="pen"]',
        titleVi: "Bấm nhanh để chọn lâu dài",
        titleEn: "Click quickly to keep a tool",
        bodyVi:
          "Bấm nhanh nút Bút một lần. Bút vẫn được chọn sau khi thả; đây là cách chọn tool lâu dài.",
        bodyEn:
          "Click Pen once. It stays selected after release; this is a persistent tool choice.",
      },
      {
        target: '[data-tool="eraser"]',
        titleVi: "Nhấn giữ để dùng tạm",
        titleEn: "Hold for a temporary tool",
        bodyVi:
          "Nhấn giữ E hoặc nút Tẩy trong lúc đang chọn Bút. Khi thả ra, MindCanvas tự trả về Bút.",
        bodyEn:
          "Hold E or the Eraser button while Pen is selected. On release, MindCanvas returns to Pen.",
      },
      {
        target: '[data-tool="highlighter"]',
        titleVi: "Đổi tạm sang highlight",
        titleEn: "Temporarily highlight",
        bodyVi:
          "Giữ H hoặc nút Highlight để đánh dấu một đoạn, rồi thả ra để quay về tool trước.",
        bodyEn:
          "Hold H or Highlighter to mark a passage, then release to return to the previous tool.",
      },
      {
        target: '[data-tool="hand"]',
        titleVi: "Giữ hand để pan",
        titleEn: "Hold hand to pan",
        bodyVi:
          "Giữ Space hoặc nút Hand và kéo canvas. Không cần đổi tool hiện tại chỉ để di chuyển khung nhìn.",
        bodyEn:
          "Hold Space or Hand and drag the canvas. You do not need to permanently switch tools just to pan.",
      },
      {
        target: '[data-tool="select"]',
        titleVi: "V vẫn là trỏ chọn",
        titleEn: "V remains the pointer",
        bodyVi:
          "Giữ V để chọn tạm khi đang vẽ, kéo chọn nhiều phần tử bằng khung marquee, rồi thả để trở về tool trước.",
        bodyEn:
          "Hold V for temporary selection while drawing, marquee-select multiple elements, then release to restore the previous tool.",
      },
      {
        kind: "practice",
        titleVi: "Tự luyện nhấn giữ",
        titleEn: "Practice press-and-hold",
        bodyVi:
          "Chọn Bút, giữ E để tẩy một đoạn, thả E và giữ Space để pan. Sau đó bấm nhanh Highlight để chọn nó lâu dài.",
        bodyEn:
          "Choose Pen, hold E to erase part of a stroke, release E and hold Space to pan. Then click Highlighter quickly to keep it selected.",
      },
    ],
  },
];

export function guideForId(id: string | null | undefined) {
  return id
    ? (GUIDE_DEFINITIONS.find((guide) => guide.id === (id === "document-tools" ? "pdf-annotation" : id)) ?? null)
    : null;
}

export function guideForTrigger(trigger: string | null | undefined) {
  return trigger
    ? (GUIDE_DEFINITIONS.find((guide) => guide.trigger === trigger) ?? null)
    : null;
}

function storageKey(ownerId: string | null | undefined, version = GUIDE_CONTENT_VERSION) {
  return `mindcanvas:feature-guides:${version}:${ownerId || "guest"}`;
}

function normalizeEntry(value: unknown): GuideProgressEntry | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<GuideProgressEntry>;
  if (
    candidate.status !== "active" &&
    candidate.status !== "completed" &&
    candidate.status !== "skipped" &&
    candidate.status !== "unseen"
  )
    return null;
  return {
    status: candidate.status,
    ...(typeof candidate.startedAt === "string"
      ? { startedAt: candidate.startedAt }
      : {}),
    ...(typeof candidate.completedAt === "string"
      ? { completedAt: candidate.completedAt }
      : {}),
  };
}

export function readGuideProgress(
  ownerId: string | null | undefined,
): GuideProgress {
  try {
    const readAt = (key: string): GuideProgress => {
      const raw = localStorage.getItem(key);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed).flatMap(([id, value]) => {
        const entry = normalizeEntry(value);
        return entry ? [[id, entry]] : [];
      }));
    };
    // An explicit entry in the current store (including `unseen` after a
    // reset) wins over legacy data. This makes resetGuideProgress durable.
    const current = readAt(storageKey(ownerId));
    const merged: GuideProgress = { ...current };
    for (const version of LEGACY_GUIDE_VERSIONS) {
      const legacy = readAt(storageKey(ownerId, version));
      for (const [id, entry] of Object.entries(legacy)) {
        if (!Object.prototype.hasOwnProperty.call(merged, id)) merged[id] = entry;
      }
    }
    if (merged["pdf-reading-v1"]) {
      merged["pdf-annotation"] = merged["pdf-reading-v1"];
    } else {
      const oldAnnotation = merged["pdf-annotation"];
      const oldTools = merged["document-tools"];
      const completed = [oldAnnotation, oldTools].find(entry => entry?.status === "completed");
      if (completed) merged["pdf-annotation"] = completed;
      else if (oldAnnotation?.status !== "skipped" || oldTools?.status !== "skipped") delete merged["pdf-annotation"];
    }
    return merged;
  } catch {
    return {};
  }
}

function writeGuideProgress(
  ownerId: string | null | undefined,
  progress: GuideProgress,
) {
  try {
    const pdf = progress["pdf-annotation"];
    localStorage.setItem(storageKey(ownerId), JSON.stringify(pdf ? { ...progress, "pdf-reading-v1": pdf } : progress));
  } catch {}
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent(GUIDE_PROGRESS_EVENT, {
        detail: { ownerId: ownerId || "guest" },
      }),
    );
}

export function mergeGuideProgress(owner: string, incoming: GuideProgress) {
  const progress = readGuideProgress(owner);
  const priority = { unseen: 0, active: 1, skipped: 2, completed: 3 };
  let changed = false;
  for (const [id, entry] of Object.entries(incoming)) {
    if (priority[entry.status] <= priority[progress[id]?.status ?? "unseen"]) continue;
    progress[id] = entry;
    changed = true;
  }
  if (changed) writeGuideProgress(owner, progress);
}

export function guideIsActivated(progress: GuideProgress, guideId: string) {
  return (progress[guideId]?.status ?? "unseen") !== "unseen";
}

export function guideIdForHelpScope(scope: PageHelpScope) {
  return ({ workspace: "workspace-navigation", canvas: "canvas-controls", learning: "learning-hub", folders: "folder-manager" } as const)[scope];
}

export function pageHelpIsUnlocked(_progress: GuideProgress, _scope: PageHelpScope) {
  // Contextual reference is available from the first visit, independently
  // of whether the user has started, skipped, or completed a guide.
  return true;
}

export function markGuideStarted(
  ownerId: string | null | undefined,
  guideId: string,
) {
  const progress = readGuideProgress(ownerId);
  const current = progress[guideId];
  if (current?.status === "completed" || current?.status === "skipped")
    return progress;
  const entry: GuideProgressEntry = {
    status: "active",
    startedAt: current?.startedAt ?? new Date().toISOString(),
  };
  const next = { ...progress, [guideId]: entry };
  writeGuideProgress(ownerId, next);
  return next;
}

export function finishGuide(
  ownerId: string | null | undefined,
  guideId: string,
  status: "completed" | "skipped",
) {
  const progress = readGuideProgress(ownerId);
  if (status === "skipped" && progress[guideId]?.status === "completed") return progress;
  const next = {
    ...progress,
    [guideId]: {
      status,
      startedAt: progress[guideId]?.startedAt ?? new Date().toISOString(),
      completedAt: new Date().toISOString(),
    },
  };
  writeGuideProgress(ownerId, next);
  return next;
}

export function resetGuideProgress(
  ownerId: string | null | undefined,
  guideId?: string,
) {
  const progress = readGuideProgress(ownerId);
  const next = guideId
    ? { ...progress, [guideId]: { status: "unseen" as const } }
    : {};
  writeGuideProgress(ownerId, next);
  return next;
}

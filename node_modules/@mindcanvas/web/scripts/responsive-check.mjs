import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { appleProfiles, checkApple } from "./responsive/apple-checks.mjs";
import { sampleDocx, samplePdf } from "./responsive/document-fixtures.mjs";
import { onlineExamPaper, validateOnlineExam } from "../../../packages/shared/src/examOnline.js";

const executable = process.env.MINDCANVAS_CHROMIUM;
const useWebKit = process.argv.includes("--webkit");
if (!useWebKit && !executable) throw new Error("Set MINDCANVAS_CHROMIUM to your Chrome, Edge or Chromium executable.");
const web = fileURLToPath(new URL("../", import.meta.url));
const origin = "https://mindcanvas.test";
const require = createRequire(import.meta.url);
const token = "ab".repeat(24);
const htmlShareToken = "cd".repeat(24);
const readerShareToken = "ef".repeat(24);
const examShareToken = "ae".repeat(24);
const revokedExamShareToken = "af".repeat(24);
const sharedExam = {
  ...validateOnlineExam({
    schemaVersion: 2, title: "Đề luyện tập được chia sẻ", totalPoints: 2, durationMinutes: 30,
    description: "Đọc hướng dẫn và chọn Bắt đầu làm bài.",
    questions: [
      { id: "shared-mcq", type: "mcq", section: "Trắc nghiệm", prompt: "Phương án nào đúng?", points: 1,
        options: ["Một", "Hai", "Ba", "Bốn"], correctIndex: 0, answer: "Một", explanation: "Lời giải chỉ hiện sau khi nộp." },
      { id: "shared-short", type: "short", section: "Trả lời ngắn", prompt: "Nhập mã đúng theo yêu cầu.", points: 1,
        responseFormat: "digitCode", acceptedAnswers: ["135"], answer: "135", explanation: "Giải thích mã." },
    ],
  }, []),
  id: "40000000-0000-4000-8000-000000000001", revision: "a".repeat(64), createdAt: "2026-01-01T00:00:00Z", sources: [],
};
let examSubmitRequests = 0;
const quizShareToken = "a5".repeat(24);
const quizShareId = "33333333-3333-4333-8333-333333333338";
const sharedQuizQuestions = Array.from({ length: 45 }, (_, position) => ({
  id: `quiz-question-${position}`, prompt: `Câu hỏi kiểm tra ${position + 1}?`,
  options: ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"].map(option =>
    `${option}: ${"Nội dung đáp án đủ dài để kiểm tra cuộn trên màn hình nhỏ. ".repeat(4)}`),
}));
const shareFixtureFiles = [
  { kind: "file", id: "33333333-3333-4333-8333-333333333335", title: "de-thi-hoc-ki-1-vat-li-11-nam-2025-2026-truong-thpt-binh-chieu-ma-de-113.pdf",
    mime: "application/pdf", bytes: Buffer.from((await samplePdf()).split(",")[1], "base64") },
  { kind: "file", id: "33333333-3333-4333-8333-333333333336", title: "huong-dan-giai-cac-dang-vat-li-11.docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: Buffer.from(await sampleDocx(), "base64") },
];
const htmlSharePreview = process.env.MINDCANVAS_SHARED_HTML_FIXTURE
  ? await readFile(process.env.MINDCANVAS_SHARED_HTML_FIXTURE, "utf8")
  : `<!doctype html><html lang="vi"><head><title>Sổ tay</title></head><body>
  <nav id="overview"><a href="#u5-inert">Mục điện phân</a><a href="#missing-section">Mục đã gỡ</a></nav>
  <h1>Sổ tay công thức</h1><button type="button" id="show-energy">Năng lượng</button>
  <section id="energy" hidden>Nội dung của thẻ Năng lượng</section>
  <section style="margin-block:100vh" id="u5-inert">Điện cực trơ <a href="#overview">Tổng quan</a></section>
  <script id="mindcanvas-learning-hub" type="application/json">{
    "version":1,"title":"Sổ tay công thức","summary":"",
    "chapters":[{"id":"physics","title":"Vật lý","summary":"Công thức",
      "objectives":[{"id":"energy","title":"Năng lượng","sourceRefs":[{"sourceId":"notes","location":"1"}]}]}]
  }</script>
  <script>document.querySelector("#show-energy").onclick = () => { document.querySelector("#energy").hidden = false; };</script>
</body></html>`;
const assets = new Map();
for (const [name, mime] of Object.entries({
  "Hoc_Cach_Tu_Hoc.html":"text/html; charset=utf-8","Ban_Do_Tu_Hoc.pdf":"application/pdf","So_Do_Tu_Hoc.png":"image/png",
  "Lich_On.xlsx":"application/octet-stream","Cac_Buoc_Tu_Hoc.pptx":"application/octet-stream","Ghi_Chu.docx":"application/octet-stream","Am_Bao.wav":"audio/wav",
})) {
  const filename = "MindCanvas_" + name;
  assets.set("/landing-demo/" + filename, [mime,await readFile(join(web,"public","landing-demo",filename))]);
}
const compiled = await build({
  absWorkingDir: web, entryPoints: ["scripts/responsive/fixture.tsx"], outdir: "qa", entryNames: "app",
  write: false, bundle: true, format: "iife", jsx: "automatic", external: ["livekit-client"],
  define: { "import.meta.env": JSON.stringify({ VITE_API_BASE_URL: origin }), "process.env.NODE_ENV": '"production"' },
  loader: { ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl", ".png": "dataurl" },
  plugins: [{
    name: "fixtures",
    setup(plugin) {
      plugin.onResolve({ filter: /\?url$/ }, ({ path }) => ({ path, namespace: "fixture-asset" }));
      plugin.onLoad({ filter: /.*/, namespace: "fixture-asset" }, async ({ path }) => {
        const resolved = require.resolve(path.replace(/\?url$/, ""));
        const url = "/assets/" + encodeURIComponent(resolved.split(/[\\/]/).at(-1));
        assets.set(url, ["text/javascript", await readFile(resolved)]);
        return { contents: "export default " + JSON.stringify(url) };
      });
      plugin.onResolve({ filter: /\/lib\/(activityNotifications|systemAnnouncements)$/ }, ({ path }) => ({
        path: path.split("/").at(-1), namespace: "fixture-notifications",
      }));
      plugin.onLoad({ filter: /.*/, namespace: "fixture-notifications" }, ({ path }) => {
        const created = "2026-01-01T00:00:00Z";
        const title = "Thông báo " + "tên_tệp_dài_".repeat(40);
        const activity = Array.from({ length: 12 }, (_, index) => ({
          kind: "message", source_id: "message-" + index, actor_id: "peer", title, preview: "Nội dung".repeat(20),
          target: "connections", target_id: "peer", created_at: created, read_at: null,
        }));
        const broadcast = { id: "notice", title, body: "Chi tiết ".repeat(45), published_at: created, read_at: null };
        const exports = path === "activityNotifications"
          ? 'export const listActivityNotifications = async () => ' + JSON.stringify(activity) + ';export const markActivityNotificationRead = async () => {};'
          : 'export const listSystemAnnouncements = async () => (' + JSON.stringify({ items: [broadcast], unreadCount: 1, hasMore: false }) +
            ');export const markSystemAnnouncementRead = async () => "2026-01-01";';
        return { resolveDir: web, contents: 'export * from "./src/lib/' + path + '.ts";' + exports };
      });
      plugin.onResolve({ filter: /\/hooks\/useOnlineRoom$/ }, () => ({ path: "room", namespace: "fixture-room" }));
      plugin.onLoad({ filter: /^room$/, namespace: "fixture-room" }, () => ({
        resolveDir: web,
        contents: `
          import { useOnlineRoom as useProductionRoom } from "./src/hooks/useOnlineRoom.ts";
          const snapshot = {
            room: { id: "60000000-0000-4000-8000-000000000001", name: "Góc nhạc tập trung cho mọi người",
              kind: "music", official: false, music_enabled: true, visibility: "private", host_id: "host",
              layout: "classroom", topic: "Nhạc học chung", capacity: 20, code: "512441" },
            can_manage: true, suggestions: true, members: [{ id: "host", seat: 1, name: "Host" }],
            queue: [], waiting: [], playback: { playing: true, video_id: "abc12345678", title: "Piano QA",
              loop: false, offset: 0, at: "2026-01-01T00:00:00Z", revision: 1 },
          };
          export function useOnlineRoom(link) {
            if (location.pathname !== "/qa/music-room") return useProductionRoom(link);
            return { phase: "active", snapshot, messages: [], serverNow: () => 0, act: async () => ({}), leave() {} };
          }
        `,
      }));
      plugin.onResolve({ filter: /\/lib\/quizStore$/ }, () => ({ path: "quiz-store", namespace: "fixture-quiz" }));
      plugin.onLoad({ filter: /^quiz-store$/, namespace: "fixture-quiz" }, () => ({
        resolveDir: web,
        contents: `import { saveQuizStudio as save, upsertQuizTest } from "./src/lib/quizStore.ts";
          export * from "./src/lib/quizStore.ts";
          export function saveQuizStudio(owner, quiz, mode) {
            return location.pathname === "/qa/guide-workflows" ? upsertQuizTest(owner, quiz) : save(owner, quiz, mode);
          }`,
      }));
      plugin.onResolve({ filter: /\/lib\/connections$/ }, () => ({ path: "contacts", namespace: "fixture-contacts" }));
      plugin.onLoad({ filter: /^contacts$/, namespace: "fixture-contacts" }, () => ({
        resolveDir: web,
        contents: 'export * from "./src/lib/connections.ts";' +
          'const contacts = [{peer_id:"peer",display_name:"' + "A".repeat(90) + '",unread_count:0,connected_at:"2026-01-01T00:00:00Z"}];' +
          'export const listConnections = async () => { const query = new URLSearchParams(location.search);' +
          'if (query.has("pending-connections")) return new Promise(() => {});' +
          'if (query.has("pending-close-race")) return window.qaChatContacts ??= new Promise(resolve => { window.qaReleaseChat = () => resolve(contacts); });' +
          'return contacts; };' +
          'export const listConnectionInvitations=async()=>[];' +
          'export const findConnectionUsername=async username=>username==="ban_hoc" ? {peer_id:"new-friend",username,display_name:"Bạn học",relationship:"available"} : null;' +
          'export const inviteConnectionUsername=async person=>{window.qaUsernameInvite=person.peer_id;};' +
          'export const listBlockedConnections=async()=>[]; export const markDirectMessagesRead=async()=>{};' +
          'export const sendDirectMessage=async()=>{};' +
          'export const listDirectMessages = async () => [...(location.pathname === "/qa/shared-thread" ? [{id:"shared",sender_id:"peer",recipient_id:"reader",body:"",resource_kind:"document",resource_title:"MindCanvas QA.json",workspace_file_token:"' + token + '",created_at:"2026-01-02T00:00:00Z"}] : []), {id:"1",sender_id:"peer",recipient_id:"reader",body:"dòng văn bản ".repeat(location.pathname === "/qa/shared-thread" ? 160 : 25),resource_kind:null,created_at:"2026-01-01T00:00:00Z"}];',
      }));
    },
  }],
});
for (const output of compiled.outputFiles) {
  const path = output.path.split(/[\\/]/).at(-1);
  const css = path.endsWith(".css");
  assets.set("/" + path, [css ? "text/css" : "text/javascript", css ? output.text.replace(/^@import[^\r\n]*\r?\n/gm, "") : output.contents]);
}
const html = '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>';
function fixtureResponse(url, postData) {
  if (url.origin === "https://www.youtube.com" && url.pathname === "/embed/abc12345678") {
    return { status: 200, mime: "text/html", body: `<!doctype html><style>
      body { margin: 0; height: 100vh; display: grid; place-items: center; background: #000; }
      .scene { width: 100%; aspect-ratio: 17 / 9; max-height: 100vh; background: linear-gradient(90deg, #f85437 50%, #2674f6 50%); }
      body[data-scene="blue"] .scene { background: linear-gradient(90deg, #2674f6 50%, #f85437 50%); }
    </style><div class="scene"></div><script>
      addEventListener("message", ({ data }) => {
        if (data === "blue") document.body.dataset.scene = data;
      });
    </script>` };
  }
  if (url.href === "https://open.spotify.com/embed/iframe-api/v1") {
    return {status:200,mime:"text/javascript",body:`window.onSpotifyIframeApiReady({
      createController(slot, config, ready) {
        window.qaMusicStarts = (window.qaMusicStarts || 0) + 1;
        const listeners = {};
        const controller = {
          addListener: (event, listener) => listeners[event] = listener,
          play: () => listeners.playback_update?.({data:{position:16000,duration:120000,isPaused:false,isBuffering:false}}),
          pause: () => listeners.playback_update?.({data:{position:16000,duration:120000,isPaused:true,isBuffering:false}}),
          seek() {}, destroy() { window.qaMusicDestroys = (window.qaMusicDestroys || 0) + 1; }
        };
        slot.dataset.mockPlayer = "spotify"; ready(controller); listeners.ready?.();
      }
    });`};
  }
  if (url.origin !== origin) return { status: 404, mime: "text/plain", body: "" };
  if (url.pathname === "/api/ai/manual/usage/consume" && postData) {
    return { status: 200, mime: "application/json", body: JSON.stringify({ ok: true, requestId: JSON.parse(postData).requestId }) };
  }
  if (postData && url.pathname.startsWith("/api/workspace-shares/exam/")) {
    const input = JSON.parse(postData);
    if (input.token === examShareToken && url.pathname.endsWith("/open")) {
      return { status: 200, mime: "application/json", body: JSON.stringify(onlineExamPaper(sharedExam)) };
    }
    if (input.token === examShareToken && url.pathname.endsWith("/submit")) {
      examSubmitRequests++;
      if (examSubmitRequests === 1) return { status: 503, mime: "application/json", body: '{"error":"SHARE_UNAVAILABLE"}' };
      if (input.attempt.responses["shared-mcq"]?.choice === 0 && input.attempt.responses["shared-short"]?.text === "135") {
        return { status: 200, mime: "application/json", body: JSON.stringify(sharedExam) };
      }
      return { status: 400, mime: "application/json", body: '{"error":"EXAM_SHARE_ATTEMPT"}' };
    }
    return { status: 404, mime: "application/json", body: '{"error":"EXAM_SHARE_UNAVAILABLE"}' };
  }
  if (postData && url.pathname.startsWith("/api/workspace-shares/") && JSON.parse(postData).token === quizShareToken) {
    const request = JSON.parse(postData);
    const grades = sharedQuizQuestions.map(() => ({ correct: 3, explanation: "Giải thích đáp án" }));
    let body;
    if (url.pathname.endsWith("/open")) body = {
      state: "ok", role: "viewer", kind: "quiz", id: quizShareId, title: "Quiz chia sẻ 45 câu",
      data: { revision: "qa", description: "Đề dùng để kiểm tra bố cục.", questions: sharedQuizQuestions },
    };
    if (url.pathname.endsWith("/quiz-feedback")) body = grades[request.questionIndex];
    if (url.pathname.endsWith("/submit")) body = {
      score: request.answers.filter((answer, index) => answer === grades[index].correct).length,
      total: sharedQuizQuestions.length, answers: grades,
    };
    if (body) return { status: 200, mime: "application/json", body: JSON.stringify(body) };
  }
  if (postData && /^\/api\/workspace-shares\/(open|download)$/.test(url.pathname)) {
    const request = JSON.parse(postData);
    if (request.token === readerShareToken) {
      const file = shareFixtureFiles.find(item => item.id === request.id && request.kind === "file");
      const folderId = "33333333-3333-4333-8333-333333333337";
      if (url.pathname.endsWith("/open")) {
        const data = file ? { kind: file.kind, title: file.title, id: file.id, data: { size: file.bytes.length, revision: "qa" } }
          : { kind: "folder", title: "Bộ đề cuối kì 1 lớp 11", id: folderId,
              data: shareFixtureFiles.map(({ kind, id, title }) => ({ kind, id, title })) };
        return { status: 200, mime: "application/json", body: JSON.stringify({ state: "ok", role: "viewer", ...data }) };
      }
      if (file) return { status: 200, mime: file.mime, body: file.bytes };
    }
    if (request.token === htmlShareToken) {
      const id = "33333333-3333-4333-8333-333333333334";
      if (url.pathname.endsWith("/open")) {
        return { status: 200, mime: "application/json", body: JSON.stringify({
          state: "ok", role: "viewer", kind: "file", title: "takenote (9).html", id,
          data: { size: Buffer.byteLength(htmlSharePreview), revision: "qa" },
        }) };
      }
      if (url.pathname.endsWith("/download") && request.kind === "file" && request.id === id) {
        return { status: 200, mime: "application/octet-stream", body: htmlSharePreview };
      }
    }
  }
  const data = { state: "ok", role: "viewer", kind: "file", title: "tệp-".repeat(40) + ".json",
    id: "33333333-3333-4333-8333-333333333333", data: { size: 480, revision: "qa" } };
  const [mime, body] = assets.get(url.pathname) ??
    (url.pathname.endsWith("/download") ? ["application/json", JSON.stringify({ title: "nội dung ".repeat(60) })]
      : url.pathname.endsWith("/open") ? ["application/json", JSON.stringify(data)] : ["text/html", html]);
  return { status: 200, mime, body };
}

async function runWebKit() {
  const { webkit } = await import("playwright").catch(error => {
    throw new Error("Install Playwright and its WebKit browser before running --webkit.", { cause: error });
  });
  const browser = await webkit.launch();
  let context, page, touch;
  try {
    const first = selector => page.locator(selector).first();
    await checkApple({
      async profile(name, width, height) {
        await context?.close();
        const device = appleProfiles[name];
        touch = device.touch;
        context = await browser.newContext({ viewport: { width, height }, userAgent: device.userAgent,
          hasTouch: touch, isMobile: touch, deviceScaleFactor: device.dpr, serviceWorkers: "block" });
        await context.addInitScript(({ platform, touch }) => {
          Object.defineProperties(navigator, { platform: { value: platform }, maxTouchPoints: { value: touch ? 5 : 0 } });
        }, device);
        await context.route("**/*", async route => {
          const { status, mime, body } = fixtureResponse(new URL(route.request().url()), route.request().postData());
          await route.fulfill({ status, contentType: mime, body: typeof body === "string" ? body : Buffer.from(body) });
        });
        page = await context.newPage();
      },
      resize: (width, height) => page.setViewportSize({ width, height }),
      async open(path, selector) {
        await page.goto(origin + path);
        await first(selector).waitFor({ state: "visible", timeout: 8000 });
      },
      click: selector => touch ? first(selector).tap({ timeout: 8000 }) : first(selector).click({ timeout: 8000 }),
      async drag(x, y, endX, endY) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(endX, endY, { steps: 5 });
        await page.mouse.up();
      },
      press: key => page.keyboard.press(key),
      evaluate: expression => page.evaluate(expression),
      wait: (expression, label) => page.waitForFunction(expression, null, { timeout: 8000 }).catch(error => {
        throw new Error("Timed out: " + label, { cause: error });
      }),
    }, token);
  } finally { await browser.close(); }
}

async function runChromium() {
  const profileRoot = await realpath(tmpdir());
  const tmp = await realpath(await mkdtemp(join(profileRoot, "mindcanvas-responsive-")));
  assert(dirname(tmp) === profileRoot && basename(tmp).startsWith("mindcanvas-responsive-"));
  const browser = spawn(executable, [
    "--headless", "--disable-gpu", "--disable-background-networking", "--no-first-run", "--remote-debugging-pipe",
    "--user-data-dir=" + tmp, ...(process.env.MINDCANVAS_TEST_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
  ], { stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] });
  const pending = new Map();
  let messageId = 0, buffer = "";
  let fetchError;
  function send(method, params, sessionId) {
    const id = ++messageId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 12_000);
      pending.set(id, (error, value) => { clearTimeout(timer); if (error) reject(error); else resolve(value); });
      browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
  browser.once("error", error => { for (const finish of pending.values()) finish(error); pending.clear(); });
  browser.stdio[4].setEncoding("utf8").on("data", chunk => {
    buffer += chunk;
    const messages = buffer.split("\0");
    buffer = messages.pop();
    for (const raw of messages) {
      const event = JSON.parse(raw);
      if (event.id) {
        pending.get(event.id)?.(event.error ? new Error(event.error.message) : null, event.result);
        pending.delete(event.id);
      } else if (event.method === "Fetch.requestPaused") {
        const { requestId, request } = event.params;
        const { status, mime, body } = fixtureResponse(new URL(request.url), request.postData);
        void send("Fetch.fulfillRequest", {
          requestId, responseCode: status, responseHeaders: [{ name: "Content-Type", value: mime }],
          body: Buffer.from(body).toString("base64"),
        }, event.sessionId).catch(error => { fetchError = error; });
      }
    }
  });

  try {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const page = (method, params) => send(method, params, sessionId);
    await page("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    const evaluate = async expression => {
      if (fetchError) throw fetchError;
      const result = await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const wait = async (expression, label = expression, timeout = 4000) => {
      const until = Date.now() + timeout;
      do {
        if (await evaluate(expression)) return;
        await delay(35);
      } while (Date.now() < until);
      throw new Error("Timed out: " + label);
    };
    const dom = selector => "document.querySelector(" + JSON.stringify(selector) + ")";
    const open = async (path, selector) => {
      await page("Page.navigate", { url: origin + path });
      const location = new URL(origin + path);
      await wait("location.pathname === " + JSON.stringify(location.pathname) + " && location.search === " +
        JSON.stringify(location.search) + " && " + dom(selector) + "?.getClientRects().length", path + " " + selector, 8000);
    };
    const resize = (width, height, mobile = width <= 480, dpr = 1) =>
      page("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: dpr });
    const click = async (selector, touch = false) => {
      const position = "(() => {const e = " + dom(selector) +
        "; if (!e) return null; const b=e.getBoundingClientRect(); const x=b.x+b.width/2,y=b.y+b.height/2; const target=document.elementFromPoint(x,y);return {x,y,hit:e.contains(target),coveredBy:target?.closest('[class]')?.getAttribute('class'),width:b.width,height:b.height};})()";
      let point;
      for (let attempt = 0; attempt < 15; attempt++) {
        point = await evaluate(position);
        if (point?.hit) break;
        if (attempt === 0) await evaluate(dom(selector) + "?.scrollIntoView({block:'nearest',inline:'nearest'})");
        await delay(40);
      }
      assert(point?.hit, JSON.stringify({ selector, point }));
      if (touch) {
        await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: point.x, y: point.y }] });
        await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        for (const type of ["mousePressed", "mouseReleased"]) {
          await page("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
        }
      }
      return point;
    };
    const chatPanel = dom(".chat-bubble-panel");
    const chatLauncher = dom(".chat-bubble-toggle");
    const chatOpened = () => wait(chatPanel + "?.getClientRects().length > 0 && !" + chatLauncher + "?.getClientRects().length", "Only the chat panel should be visible");
    const chatClosed = () => wait(chatLauncher + "?.getClientRects().length > 0 && !" + chatPanel + "?.getClientRects().length", "Only the chat launcher should be visible");
    const checkWidth = async label => {
      const dimensions = await evaluate("(() => {const main=document.querySelector('.main-area');return [document.documentElement.scrollWidth,innerWidth,main?.scrollWidth,main?.clientWidth];})()");
      if (dimensions[0] <= dimensions[1] + 1 && (!dimensions[3] || dimensions[2] <= dimensions[3] + 1)) return;
      const outside = await evaluate("(() => {const main=document.querySelector('.main-area'); const end=main?.getBoundingClientRect().right??innerWidth; return [...(main??document.body).querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right > end+1).slice(0,6).map(e=>e.tagName+'.'+e.getAttribute('class'));})()");
      assert.fail(label + ": " + dimensions.join("/") + " " + JSON.stringify(outside));
    };

    if (process.argv.includes("--canvas-menu-only")) {
      const canvas = ".canvas-svg", rightMenu = ".canvas-context-menu";
      const key = async (key, modifiers = 0) => {
        await page("Input.dispatchKeyEvent", {type:"keyDown",key,modifiers});
        await page("Input.dispatchKeyEvent", {type:"keyUp",key,modifiers});
      };
      const rightClick = async (x,y) => {
        for (const type of ["mousePressed","mouseReleased"]) {
          await page("Input.dispatchMouseEvent", {type,x,y,button:"right",clickCount:1});
        }
        await wait("!!" + dom(rightMenu), "Canvas context menu");
      };
      const choose = async (title, selector = rightMenu + " [role=menuitem]") => {
        const clicked = await evaluate(`(() => {
          const buttons = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
          const button = buttons.find(item => item.textContent.trim().startsWith(${JSON.stringify(title)}));
          if (!button || button.disabled) return buttons.map(item => item.textContent.trim());
          button.click();
          return true;
        })()`);
        assert.equal(clicked,true, "Expected active item " + title + ": " + JSON.stringify(clicked));
      };
      const center = selector => evaluate(`(() => { const r = ${dom(selector)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      const path = "/qa/canvas-docx?canvas=11111111-1111-4111-8111-111111111111&menu";
      await resize(1366,900,false);
      await open(path, '[data-element="qa-rect"]');
      const shape = await center('[data-element="qa-rect"]');
      await rightClick(shape.x, shape.y);
      assert(await evaluate(dom(rightMenu) + ".textContent.includes('Sắp xếp lớp')"));
      await choose("Khóa");
      await rightClick(shape.x, shape.y);
      assert(await evaluate(`Array.from(document.querySelectorAll("${rightMenu} button")).find(b => b.textContent.includes("Xóa khỏi canvas")).disabled`));
      await choose("Mở khóa");
      await rightClick(shape.x, shape.y);
      await choose("Nhân đôi");
      await wait('document.querySelectorAll(".canvas-connectable").length >= 2', "Shape duplicated");
      await evaluate(dom(canvas) + ".focus()");
      await key("F10", 8);
      await wait("!!" + dom(rightMenu), "Shift+F10 opens the context menu");
      await key("Escape");
      await wait("!" + dom(rightMenu), "Escape dismisses menu");

      const frame = '[data-element="qa-docx"] iframe';
      await wait(dom(frame) + '?.contentDocument?.querySelector("[data-docx-page]")', "DOCX pages");
      const doc = await evaluate(`(() => {
        const iframe = ${dom(frame)};
        const r = iframe.getBoundingClientRect(), m = iframe.closest(".docx-document-viewport").getBoundingClientRect();
        return { x: r.left + Math.min(r.width / 2, 160), y: m.top + 90 };
      })()`);
      await rightClick(doc.x, doc.y);
      assert(await evaluate(dom(rightMenu) + ".textContent.includes('Mở rộng để đọc')"));
      await key("Escape");

      const blank = await evaluate(`(() => {
        const r = ${dom(canvas)}.getBoundingClientRect();
        for (const y of [r.bottom - 28, r.bottom - 80, r.top + r.height * .65]) {
          for (const x of [r.right - 28, r.right - 120, r.right - 230, r.left + r.width * .7]) {
            const hit = document.elementFromPoint(x,y);
            if (hit?.closest(".canvas-svg") && !hit.closest("[data-element]")) return {x,y};
          }
        }
        return null;
      })()`);
      assert(blank,"Canvas has an exposed blank point");
      await rightClick(blank.x, blank.y);
      const panel = await evaluate(dom(rightMenu) + ".getBoundingClientRect().toJSON()");
      assert(panel.right <= 1366 && panel.bottom <= 900 && panel.left >= 0 && panel.top >= 0);
      await choose("Chèn từ Tệp của tôi");
      const picker = ".canvas-file-picker";
      await wait("!!" + dom(picker) + ' && ' + dom(picker) + '.textContent.includes("Sơ đồ.png")', "My files catalog loaded");
      assert.equal(await evaluate(`Array.from(document.querySelectorAll("${picker} strong")).filter(item => item.textContent === "Đề ôn.html").length`),2);
      assert(!await evaluate(dom(picker) + '.textContent.includes("Tệp không hỗ trợ.zip")'));
      await choose("Tệp của tôi", picker + " nav button");
      assert.equal(await evaluate(`Array.from(document.querySelectorAll("${picker} strong")).filter(item => item.textContent === "Đề ôn.html").length`),1);
      await click(picker + " input");
      await page("Input.insertText", {text:"de on"});
      await wait(`Array.from(document.querySelectorAll("${picker} .canvas-document-option")).length === 2`, "Accent-insensitive search across folders from the root");
      assert(await evaluate(`Array.from(document.querySelectorAll("${picker} .canvas-document-option")).some(item => item.textContent.includes("Ôn tập"))`));
      await evaluate(`Array.from(document.querySelectorAll("${picker} .canvas-document-option")).find(item => item.textContent.includes("Ôn tập")).click()`);
      await choose("Tất cả thư mục", picker + " button");
      await choose("Sơ đồ.png", picker + " .canvas-document-option");
      await choose("Chèn 2 tệp", picker + " footer button");
      await wait('!document.querySelector(".canvas-file-picker") && !!document.querySelector(".canvas-media.image") && !!document.querySelector(".html-document-viewer iframe")', "Two files inserted together");
      await evaluate(dom(canvas) + ".focus()");
      await key("F10", 8);
      await wait("!!" + dom(rightMenu), "Open menu for both inserted files");
      await choose("Đến phần đã chọn");
      await wait('document.querySelector(".html-document-viewer iframe")?.getBoundingClientRect().width > 100', "Focus inserted document");
      await click('.canvas-embed.document:has(.html-document-viewer) .canvas-embed-menu');
      await choose("Mở vị trí trong Tệp của tôi");
      await wait(`document.querySelector("${picker} input")?.value === "Đề ôn.html"`, "Open source file location");
      assert.equal(await evaluate(`Array.from(document.querySelectorAll("${picker} .canvas-document-option")).length`),1);
      await choose("Hủy", picker + " footer button");
      const htmlPoint = await evaluate(`(() => {
        const frame = document.querySelector(".html-document-viewer iframe");
        const rect = frame.getBoundingClientRect();
        const x = rect.left + 26, y = rect.top + 32;
        return document.elementFromPoint(x,y) === frame ? { x, y } : null;
      })()`);
      assert(htmlPoint, "HTML frame was hit directly");
      await rightClick(htmlPoint.x, htmlPoint.y);
      assert(await evaluate(dom(rightMenu) + ".textContent.includes('Mở rộng để đọc')"));
      await key("Escape");
      await evaluate(dom(canvas) + ".focus()");
      await key("z", 2);
      await wait('!document.querySelector(".canvas-media.image") && !document.querySelector(".html-document-viewer")', "One Undo removes both inserted objects");

      await click('button[aria-label="Chèn từ Tệp của tôi"]');
      await wait(dom(picker) + '?.textContent.includes("Ảnh lỗi.png")', "Toolbar opens the same catalog");
      await choose("Sơ đồ.png", picker + " .canvas-document-option");
      await choose("Ảnh lỗi.png", picker + " .canvas-document-option");
      await choose("Chèn 2 tệp", picker + " footer button");
      await wait(dom(picker + " [role=alert]") + '?.textContent.includes("Ảnh lỗi.png")', "A failed file reports its name");
      assert.equal(await evaluate(`Array.from(document.querySelectorAll('${picker} .canvas-document-option[aria-pressed=true] strong')).map(item => item.textContent).join(',')`), "Ảnh lỗi.png");
      await choose("Chèn 1 tệp", picker + " footer button");
      await wait(dom(picker + " [role=alert]") + '?.textContent.includes("Ảnh lỗi.png")', "Retry keeps the remaining failed file");
      assert.equal(await evaluate('document.querySelectorAll(".canvas-media.image").length'), 1);
      await choose("Hủy", picker + " footer button");

      await resize(390,844,true);
      await page("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
      await open(path, '[data-element="qa-docx"] .canvas-embed-menu');
      await click('[data-element="qa-docx"] .canvas-embed-menu',true);
      await wait("!!" + dom(rightMenu), "Touch menu opens via the embed header");
      const mobilePanel = await evaluate(dom(rightMenu) + ".getBoundingClientRect().toJSON()");
      assert(mobilePanel.right <= 390 && mobilePanel.bottom <= 844 && mobilePanel.left >= 0 && mobilePanel.top >= 0);
      console.log("Canvas right-click, keyboard, mobile, DOCX, root and nested My files, batch insert and undo passed.");
      return;
    }

    if (process.argv.includes("--canvas-zoom-only")) {
      await resize(1366, 900, false);
      await open("/?view=intro", ".intro-masthead h1");
      await evaluate("document.querySelector('#canvas').scrollIntoView()");
      await wait("!!document.querySelector('.landing-board-editor .canvas-svg')", "Canvas loaded", 8000);
      const viewportScale = `Number(document.querySelector('[data-canvas-viewport]').getAttribute('transform').match(/scale\\(([^)]+)/)[1])`;
      const pageScale = "[devicePixelRatio, visualViewport.scale, innerWidth]";
      const wheelPoint = async selector => {
        const hit = await evaluate(`(() => {
          const target = ${dom(selector)};
          const rect = target.getBoundingClientRect();
          for (const ratio of [.5,.3,.7,.12,.88]) {
            const x = rect.left + rect.width / 2, y = rect.top + rect.height * ratio;
            if (target.contains(document.elementFromPoint(x,y))) return {x,y,hit:true};
          }
          const covering = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return {rect:rect.toJSON(),covering:covering?.outerHTML.slice(0,180)};
        })()`);
        assert(hit?.hit, "Wheel target must be under pointer: " + selector + " " + JSON.stringify(hit));
        return { x:hit.x, y:hit.y };
      };
      const zoom = async (selector, deltaY, modifier = 2) => {
        const hit = await wheelPoint(selector);
        const expectedScale = await evaluate(viewportScale);
        const browserScale = await evaluate(pageScale);
        await page("Input.dispatchMouseEvent", {type:"mouseWheel",x:hit.x,y:hit.y,deltaX:0,deltaY,modifiers:modifier});
        await wait(`${viewportScale} ${deltaY < 0 ? ">" : "<"} ${expectedScale}`, "Canvas zooms over " + selector);
        await delay(180);
        assert.deepEqual(await evaluate(pageScale), browserScale, "The browser page scale is unchanged");
      };
      const html = '[data-element="Học có mục tiêu"] iframe';
      await wait(`!!${dom(html)}?.getClientRects().length`, "HTML preview");
      await zoom(html, -80);
      await zoom(html, 80);
      const image = '[data-element="study-image"] img';
      await zoom(image, -70);
      await zoom(image, 70, 4);
      const pdfBody = '[data-element="map-pdf"] .document-pdf-body';
      await wait(`!!${dom(pdfBody + " [data-pdf-page]")}`, "Sample PDF rendered");
      const pdfZoom = () => evaluate(`document.querySelector('${pdfBody} [data-pdf-page]').style.width`);
      const pdfWidth = await pdfZoom();
      await zoom(pdfBody, -80);
      await zoom(pdfBody, 80);
      assert.equal(await pdfZoom(), pdfWidth, "The embedded PDF zoom is unchanged");
      const body = await wheelPoint(pdfBody);
      await page("Input.dispatchMouseEvent", {type:"mouseMoved",...body,modifiers:0});
      await page("Input.dispatchMouseEvent", {type:"mouseWheel",...body,deltaX:0,deltaY:190,modifiers:0});
      await wait(`document.querySelector('${pdfBody}').scrollTop > 0`, "Ordinary wheel scrolls the PDF itself");
      const docxViewport = '[data-element="qa-docx"] .docx-document-viewport';
      const docxFrame = docxViewport + " iframe";
      await open("/qa/canvas-docx?canvas=11111111-1111-4111-8111-111111111111", docxFrame);
      await wait(`!!${dom(docxFrame)}.contentDocument?.querySelector("[data-docx-page]") &&
        getComputedStyle(${dom(docxFrame)}).visibility === "visible"`, "Word pages rendered in the embedded frame");
      const docxSize = await evaluate(dom(docxFrame) + ".style.transform");
      await zoom(docxFrame, -80);
      await zoom(docxFrame, 80, 4);
      assert.equal(await evaluate(dom(docxFrame) + ".style.transform"), docxSize, "The embedded Word zoom is unchanged");
      const docxPoint = await wheelPoint(docxFrame);
      await page("Input.dispatchMouseEvent", {type:"mouseWheel",...docxPoint,deltaX:0,deltaY:190,modifiers:0});
      await wait(dom(docxViewport) + ".scrollTop > 0", "Ordinary wheel still scrolls the Word document");
      console.log("Canvas wheel zoom over embedded HTML, image, PDF and DOCX passed. Browser and document scales stayed unchanged.");
      return;
    }

    if (process.argv.includes("--landing-only")) {
      await resize(1366, 900, false);
      await open("/?view=intro", ".intro-masthead h1");
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.mc-intro')).backgroundColor"), "rgb(255, 255, 255)");
      await wait("getComputedStyle(document.querySelector('.intro-hero-line:nth-child(2) > span')).color === 'rgb(17, 17, 17)'", "Pure white uses black hero text");
      assert.equal(await evaluate("!!document.querySelector('.intro-music-slot .music-island')"),false);
      const assertHeroActions = async () => {
        assert(await evaluate("document.querySelector('.intro-theme-toggle').getBoundingClientRect().top >= document.querySelector('.intro-jump').getBoundingClientRect().bottom"), "Theme and canvas actions do not overlap");
      };
      await assertHeroActions();
      const wheel = (selector, delta) => evaluate("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(new WheelEvent('wheel', {bubbles:true, cancelable:true, deltaY:" + delta + "}))");
      const beforeWheel = await evaluate("scrollY");
      assert.equal(await wheel(".intro-masthead-copy h1",100), false);
      const duringWheel = await evaluate("new Promise(resolve => requestAnimationFrame(() => resolve(scrollY)))");
      assert(duringWheel < beforeWheel + 100, "Mouse wheel eases instead of jumping the full increment");
      await wait("Math.abs(scrollY - " + (beforeWheel + 100) + ") < 2", "Wheel finishes at the expected position");
      await evaluate("scrollTo(0,0)");
      const themeButton = await evaluate("document.querySelector('.intro-theme-toggle').getBoundingClientRect().toJSON()");
      await page("Input.dispatchMouseEvent", {type:"mouseMoved",x:themeButton.x+20,y:themeButton.y+12});
      assert.equal(await evaluate("!!document.querySelector('.intro-theme-picker[data-open=true]')"),false);
      await click(".intro-theme-toggle");
      await wait("!!document.querySelector('.intro-theme-picker[data-open=true]')", "Theme picker opens on click");
      assert.equal(await evaluate("document.querySelectorAll('.intro-theme-tile').length"),2);
      const option = await evaluate("document.querySelector('[data-theme-option=black]').getBoundingClientRect().toJSON()");
      await page("Input.dispatchMouseEvent", {type:"mouseMoved",x:option.x+20,y:option.y+12});
      await wait("document.querySelector('.mc-intro').dataset.introTheme === 'black'", "Black previews on hover");
      await page("Input.dispatchMouseEvent", {type:"mouseMoved",x:6,y:65});
      await wait("document.querySelector('.mc-intro').dataset.introTheme === 'pure'", "Theme restores after hover");
      await click(".intro-theme-more");
      await wait("!!document.querySelector('[data-theme-option=ocean]')", "Workspace palettes are available");
      await click("[data-theme-option=black]");
      await wait("document.querySelector('.mc-intro').dataset.introTheme === 'black' && !document.querySelector('.intro-theme-picker[data-open=true]')", "Theme commit");
      await wait("getComputedStyle(document.querySelector('.mc-intro')).backgroundColor === 'rgb(13, 13, 13)' && getComputedStyle(document.querySelector('.intro-hero-line:nth-child(2) > span')).color === 'rgb(245, 245, 245)'", "Black theme resolves to neutral colors");
      await evaluate("document.querySelector('#canvas').scrollIntoView()");
      await wait("!!document.querySelector('.landing-board-editor .canvas-svg')", "Canvas loaded", 8000);
      await wait("document.querySelectorAll('.landing-board-editor .document-viewer').length >= 2", "Two sample documents");
      const tap = (scope, label) => evaluate(`[...document.querySelectorAll(${JSON.stringify(scope + " button")})].find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`);
      await tap(".landing-demo-views", "Mind map");
      const before = await evaluate("document.querySelectorAll('.landing-board-editor .mind-node').length");
      await click('.landing-board-editor [data-element="root-study"]');
      await click('.landing-board-editor .drawing-toolbar button:has(.lucide-plus)');
      await wait(`document.querySelectorAll('.landing-board-editor .mind-node').length === ${before + 1}`, "Added a branch");
      await tap(".landing-demo-views", "Tài liệu");
      await tap(".landing-demo-views", "Mind map");
      await wait(`document.querySelectorAll('.landing-board-editor .mind-node').length === ${before + 1}`, "Branch survives navigation");
      await click('.landing-board-actions button[aria-label="Hoàn tác"]');
      await wait(`document.querySelectorAll('.landing-board-editor .mind-node').length === ${before}`, "Undo branch");
      assert.equal(await evaluate(`!document.body.dispatchEvent(new KeyboardEvent("keydown",{key:" ", code:"Space", bubbles:true, cancelable:true}))`), false);
      const pdf = await samplePdf();
      await evaluate(`(() => {
        const input = document.querySelector('.landing-board-editor .media-file-input');
        const transfer = new DataTransfer();
        const bytes = Uint8Array.from(atob(${JSON.stringify(pdf.split(",")[1])}), char => char.charCodeAt(0));
        for (const name of ["de.pdf","huong-dan.pdf"]) transfer.items.add(new File([bytes],name,{type:"application/pdf"}));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
      await wait("document.querySelectorAll('.landing-board-editor .document-viewer').length === 5", "Two PDFs imported in one batch");
      await evaluate("document.querySelector('#quiz').scrollIntoView()");
      await wait("!!document.querySelector('.review-card-face.front')", "Flashcard front");
      await click(".landing-study-panel .show-answer");
      await wait("!!document.querySelector('.review-card-face.back')", "Flip card");
      await tap(".landing-study-tabs", "Quiz");
      await click(".landing-quiz .quiz-options button:nth-child(2)");
      await tap(".landing-study-tabs", "Flashcard");
      await tap(".landing-study-tabs", "Quiz");
      await wait("!!document.querySelector('.landing-quiz .quiz-options button:nth-child(2)[aria-pressed=true]')", "Answer survives tab change");
      await click(".landing-quiz .intro-quiz-check");
      await wait("!!document.querySelector('.landing-quiz .quiz-feedback :is(p,details)')", "Inline explanation after checking");
      await click(".landing-quiz .quiz-early-submit");
      await wait("!!document.querySelector('.landing-quiz .quiz-answer-review')", "Results and explanations");
      await evaluate("document.querySelector('#lab').scrollIntoView()");
      await wait("!!document.querySelector('#lab .intro-lab-cover button')", "Lab call to action");
      await click("#lab .intro-lab-cover button");
      await wait("!!document.querySelector('#lab iframe')", "Lab iframe");
      await checkWidth("Landing on desktop");
      let changed = false;
      let labContext;
      for (let tries = 0; tries < 45 && !changed; tries++) {
        const { frameTree } = await page("Page.getFrameTree");
        for (const child of frameTree.childFrames ?? []) {
          if (child.frame.url !== "about:srcdoc") continue;
          const { executionContextId } = await page("Page.createIsolatedWorld", { frameId:child.frame.id, worldName:"Landing Lab check" });
          const result = await page("Runtime.evaluate", {contextId:executionContextId, returnByValue:true, expression:`(() => {
            const slider = document.querySelector('#t');
            const wave = document.querySelector('#wave');
            if (!slider || !wave?.getAttribute('d')) return false;
            const previous = wave.getAttribute('d');
            slider.value = "4";
            slider.dispatchEvent(new Event("input"));
            return wave.getAttribute('d') !== previous && document.querySelector('#freq').value === "0,25 Hz";
          })()`});
          if (result.result.value) { changed = true; labContext = executionContextId; break; }
        }
        if (!changed) await delay(50);
      }
      assert(changed, "Lab slider changes the graph and frequency");
      const inLab = async expression => (await page("Runtime.evaluate", {contextId:labContext, returnByValue:true, expression})).result.value;
      await wait("document.querySelector('#lab iframe').clientHeight !== 560", "Initial Lab measurement");
      const labShort = await evaluate("document.querySelector('#lab iframe').clientHeight");
      const nextSectionTop = await evaluate("document.querySelector('#takenote').getBoundingClientRect().top + scrollY");
      await inLab("document.querySelector('main').insertAdjacentHTML('beforeend', '<section id=qa-lab-tail style=height:2350px>Final Lab content</section>')");
      await wait("document.querySelector('#lab iframe').clientHeight > 2300", "Long Lab resizes past the old frame limit");
      assert(await evaluate("document.querySelector('#takenote').getBoundingClientRect().top + scrollY > " + (nextSectionTop + 2000)));
      assert(await inLab("document.querySelector('#qa-lab-tail').getBoundingClientRect().bottom <= innerHeight"));
      assert(await inLab("document.documentElement.scrollHeight <= innerHeight + 1"));
      await evaluate("window.qaLabScroll = scrollY");
      const labPoint = await evaluate("(() => { const r=document.querySelector('#lab iframe').getBoundingClientRect(); return {x:r.left+100,y:Math.max(180,r.top+70)}; })()");
      await page("Input.dispatchMouseEvent", {type:"mouseWheel", ...labPoint, deltaY:160, deltaX:0});
      await wait("scrollY > window.qaLabScroll + 50", "Wheel over expanded Lab scrolls the landing page");
      await inLab("document.querySelector('#qa-lab-tail').remove()");
      await wait("Math.abs(document.querySelector('#lab iframe').clientHeight - " + labShort + ") < 10", "Lab shrinks when content closes");
      await evaluate("document.querySelector('#takenote').scrollIntoView()");
      await wait("!!document.querySelector('#takenote .intro-text-button')", "Takenote demo");
      await wait("!!document.querySelector('#takenote .intro-caret') || document.querySelector('#takenote textarea').value.length > 6", "Prompt starts typing on-screen");
      await click("#takenote .intro-text-button");
      await click("#takenote .landing-cta");
      await wait("!!document.querySelector('dialog[open] iframe')", "Takenote opens in the viewer");
      await click("dialog[open] .dialog-header-actions button");
      await evaluate("document.querySelector('#exam').scrollIntoView()");
      await wait("!!document.querySelector('#exam .intro-text-button')", "Exam demo");
      await click("#exam .intro-text-button");
      await click("#exam .landing-cta");
      await wait("!!document.querySelector('.exam-start-panel button')", "Exam start gate");
      await click(".exam-start-panel button");
      await wait("!!document.querySelector('.exam-runner-toolbar')", "Timer and answer sheet display");
      await click(".exam-option-grid label:nth-child(2)");
      await wait("!!document.querySelector('.exam-map-grid button[data-filled=yes]')", "Answer recorded on the sheet");
      await tap(".exam-mode-tabs", "Phiếu thi");
      await wait("!!document.querySelector('.exam-sheet-card input:checked')", "Sheet reflects the selected answer");
      await click(".exam-runner-actions > .primary-button");
      await click(".exam-submit-panel .primary-button");
      await wait("document.querySelector('.exam-total-score')?.textContent.includes('2 / 10')", "Sample exam awards the expected score");
      await click("dialog[open] .dialog-header-actions button");
      await evaluate("document.querySelector('#files').scrollIntoView()");
      await wait("!!document.querySelector('.intro-file-filters button')", "File browser loads");
      assert(await evaluate("(() => { const list=document.querySelector('.intro-file-list'); return list.offsetWidth - list.clientWidth <= 5 && innerWidth - document.documentElement.clientWidth <= 5; })()"));
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.intro-file-row')).backgroundColor"),"rgb(23, 23, 23)");
      const listPosition = await evaluate("document.querySelector('.intro-file-list').scrollTop");
      assert.equal(await wheel(".intro-file-list button",100),false);
      await wait("document.querySelector('.intro-file-list').scrollTop > " + listPosition, "Wheel scrolls the file list first");
      await tap(".intro-file-filters", "XLSX");
      await wait("document.querySelectorAll('.intro-file-list button').length === 1 && document.querySelector('.intro-file-list').textContent.includes('Ôn tập › Lịch học')", "Filter and nested folder address");
      await click(".intro-file-list button");
      await wait("!!document.querySelector('.intro-file-preview .document-viewer')", "Spreadsheet viewer loads in the desktop side panel");
      await click('.intro-file-preview button[aria-label="Đóng xem tệp"]');
      await wait("!document.querySelector('.intro-file-preview') && document.activeElement === document.querySelector('.intro-file-list button')", "Closing the preview returns focus to the file");
      await evaluate("document.querySelector('#music').scrollIntoView()");
      await wait("!!document.querySelector('#music .intro-text-button')", "Music demo");
      await click("#music .intro-text-button");
      assert.equal(await evaluate("document.querySelector('#music input').value"), "https://music.youtube.com/playlist?list=PLSGUlJ8UXGqI");
      await evaluate(`(() => {
        Math.random = () => .65;
        window.YT = {Player:class {
          constructor(iframe, {events}) {
            this.events = events; this.frame = iframe; this.index = 0; this.time = 16;
            this.playlist = ["qa-song-a","qa-song-b","qa-song-c"];
            window.qaMusicPlayer = this; window.qaMusicStarts = (window.qaMusicStarts || 0) + 1;
            setTimeout(() => events.onReady({target:this}), 0);
            setTimeout(() => this.playlistReady = true, 120);
          }
          setVolume() {}
          getPlaylist() { return this.playlistReady ? this.playlist : undefined; }
          getPlaylistIndex() { return this.index; }
          getDuration() { return 120; }
          getCurrentTime() { return this.time; }
          playVideoAt(index) {
            window.qaPlaylistIndices ??= []; window.qaPlaylistIndices.push(index);
            this.index = index; this.playVideo();
          }
          playVideo() { this.events.onStateChange({data:1}); }
          pauseVideo() { this.events.onStateChange({data:2}); }
          setShuffle(value) { this.shuffled = value; }
          setLoop(value) { this.loop = value; }
          destroy() { window.qaMusicDestroys = (window.qaMusicDestroys || 0) + 1; }
        }};
      })()`);
      await click("#music .landing-cta");
      await wait("window.qaMusicStarts === 1 && !!document.querySelector('.music-island [data-playing=true]')", "Music starts in the island");
      assert(await evaluate("window.qaPlaylistIndices.join(',') === '1' && window.qaMusicPlayer.shuffled && window.qaMusicPlayer.loop"));
      await click(".landing-nav .landing-cta");
      await wait("location.search === '?workspace=1' && !!document.querySelector('.app-shell .main-area')", "Opens Workspace in the same document");
      assert.equal(await evaluate("window.qaMusicStarts"),1);
      assert.equal(await evaluate("window.qaMusicDestroys || 0"),0);
      await wait("!!document.querySelector('.music-island [data-playing=true]')", "Music keeps playing in Workspace");
      assert(await evaluate("window.qaPlaylistIndices.join(',') === '1' && window.qaMusicPlayer.index === 1 && window.qaMusicPlayer.time === 16"));
      await open("/?view=intro#canvas", "#canvas");
      await evaluate("document.querySelector('#canvas').scrollIntoView()");
      await wait("!!document.querySelector('.landing-board-editor .canvas-svg')", "Canvas loads on anchor");
      await resize(390, 740, true);
      await page("Emulation.setTouchEmulationEnabled", {enabled:true,maxTouchPoints:2});
      await evaluate("document.querySelector('#canvas').scrollIntoView()");
      await click(".landing-touch-cover button", true);
      await wait("!!document.querySelector('.landing-board-shell.is-expanded')", "Mobile expanded canvas");
      await click(".landing-board-actions .landing-expand", true);
      await wait("!document.querySelector('.landing-board-shell.is-expanded')", "Mobile exit expanded canvas");
      await checkWidth("Landing at phone width");
      await evaluate("document.querySelector('#lab').scrollIntoView()");
      await wait("!!document.querySelector('#lab .intro-lab-cover button')", "Lab on phone");
      await click("#lab .intro-lab-cover button", true);
      await wait("document.querySelector('#lab iframe')?.clientHeight > 0 && document.querySelector('#lab iframe').clientHeight !== 560", "Phone Lab follows content height");
      await checkWidth("Landing Lab on phone");
      await open("/?view=intro", ".intro-masthead h1");
      await assertHeroActions();
      await click(".intro-theme-toggle", true);
      await click("[data-theme-option=black]", true);
      await wait("document.querySelector('.mc-intro').dataset.introTheme === 'black'", "Theme commits on a phone with touch");
      console.log("Interactive landing: theme, canvas edits, flashcard, quiz, Lab, Takenote, exam, files, music continuity and mobile canvas passed.");
      return;
    }

    if (process.argv.includes("--html-navigation-only")) {
      const ipad = appleProfiles.ipad;
      await page("Emulation.setUserAgentOverride", { userAgent: ipad.userAgent, platform: ipad.platform });
      await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
      await resize(1180, 820, false);
      const shared = "/?view=shared#share=" + htmlShareToken;
      const iframe = '.shared-document-reader .document-reader[data-document-kind="html"] iframe';
      await open(shared, iframe);
      let contextId;
      for (let tries = 0; tries < 48; tries++) {
        const { frameTree } = await page("Page.getFrameTree");
        const child = frameTree.childFrames?.find(tree => tree.frame.url === "about:srcdoc");
        if (child) {
          const { executionContextId } = await page("Page.createIsolatedWorld", { frameId: child.frame.id, worldName: "HTML navigation QA" });
          const result = await page("Runtime.evaluate", { contextId: executionContextId, returnByValue: true,
            expression: "!!document.getElementById('u5-inert') && document.readyState === 'complete'" });
          if (result.result.value) { contextId = executionContextId; break; }
        }
        await delay(45);
      }
      assert(contextId, "The HTML note loaded before interaction");
      const inFrame = async expression => {
        const result = await page("Runtime.evaluate", { contextId, expression, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result.value;
      };
      await inFrame(`(() => {
        document.body.dataset.qaSameDocument = "before-click";
        [...document.querySelectorAll("a")].find(link => link.getAttribute("href")?.endsWith("#u5-inert")).click();
      })()`);
      // The frame must retain its existing document and use normal fragment navigation.
      await delay(240);
      assert.equal(await inFrame("document.body.dataset.qaSameDocument"), "before-click");
      assert.equal(await inFrame("location.href"), "about:srcdoc#u5-inert");
      assert(await inFrame("document.getElementById('u5-inert').matches(':target')"));
      let sectionInView = false;
      for (let tries = 0; tries < 30; tries++) {
        sectionInView = await inFrame(`(() => {
          const section = document.getElementById("u5-inert").getBoundingClientRect();
          return section.top < innerHeight && section.bottom > 0;
        })()`);
        if (sectionInView) break;
        await delay(50);
      }
      assert(sectionInView, "The referenced section scrolls into view");
      const interactive = await inFrame(`(() => {
        const control = document.getElementById("langToggle") ?? document.getElementById("show-energy");
        control.click();
        return document.body.classList.contains("english-only") || document.getElementById("energy")?.hidden === false;
      })()`);
      assert(interactive, "The note's existing controls still work after opening a section");
      await inFrame(`[...document.querySelectorAll("a")].find(link => link.getAttribute("href")?.endsWith("#overview")).click()`);
      assert.equal(await inFrame("location.href"), "about:srcdoc#overview");
      assert(await inFrame("document.getElementById('overview').matches(':target')"));
      assert.equal(await evaluate("location.hash"), "#share=" + htmlShareToken);
      assert.equal(await evaluate(dom(iframe) + ".contentDocument === null"), true);
      console.log("HTML section links scroll inside the shared preview without reloading or breaking the note's controls.");
      return;
    }

    if (process.argv.includes("--online-exam-only")) {
      await resize(390, 740, true);
      await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
      await open("/qa/online-exam", '[data-kind="wave"] svg');
      assert.equal(await evaluate('document.querySelectorAll("[data-kind=wave] svg circle").length'), 5);
      const tap = label => evaluate(`[...document.querySelectorAll("button")].find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`);
      await tap("Bắt đầu làm bài");
      await wait("document.querySelectorAll('.exam-statement input').length === 4");
      await tap("Phóng to hình");
      await wait("document.querySelector('.exam-question-visual').dataset.expanded === 'true'");
      await tap("Phiếu thi");
      await wait(`!!document.querySelector('.exam-map-grid [data-filled="no"]')`);
      await evaluate(`document.querySelector('input[name="answer-mcq-1-a"]').click()`);
      await wait(`!!document.querySelector('.exam-map-grid [data-filled="partial"]')`);
      await checkWidth("Exam answer sheet at phone width");
      await resize(1440, 900);
      await wait(`getComputedStyle(document.querySelector(".exam-answer-map")).gridColumnStart === "2"`);
      await checkWidth("Exam answer sheet at desktop width");
      assert(await evaluate('document.querySelector(".exam-studio-runner").getBoundingClientRect().width >= 950'));
      assert(await evaluate(`document.querySelector(".exam-answer-map").getBoundingClientRect().left > document.querySelector(".exam-sheet-card").getBoundingClientRect().right`));
      await resize(390, 740, true);
      await tap("Xem câu trên đề");
      await wait(`!!document.querySelector('#exam-question-mcq-1 input:checked')`);
      await evaluate("location.reload()");
      await wait(`!!document.querySelector('#exam-question-mcq-1 input:checked')`, "Restores the draft after reload", 8000);
      await tap("Nộp bài");
      await wait(`!!document.querySelector('[aria-label="Xác nhận nộp bài"]')`);
      await tap("Xác nhận nộp bài");
      await wait("document.querySelector('.exam-submitted-solution')?.textContent.includes('Lời giải kiểm tra')");
      await checkWidth("Online exam results at phone width");
      console.log("Exam on desktop and mobile: wave labels, answer sheet, draft restore, submission, and explanations passed.");
      return;
    }

    if (process.argv.includes("--shared-exam-only")) {
      const tap = (label) => evaluate(`[...document.querySelectorAll(".exam-studio-runner button")].find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`);
      await resize(390, 740, true);
      await page("Page.navigate", { url: origin + "/#exam=" + examShareToken });
      await wait('document.querySelector(".exam-start-panel button")?.getClientRects().length', "Shared exam start", 8000);
      assert.equal(await evaluate('location.search'), "?view=shared");
      assert.equal(await evaluate('!!document.querySelector("#exam-question-shared-mcq")'), false);
      assert.equal(examSubmitRequests, 0);
      await tap("Bắt đầu làm bài");
      await wait(`!!document.querySelector('#exam-question-shared-mcq input')`);
      await evaluate(`document.querySelector('#exam-question-shared-mcq input').click()`);
      await evaluate(`(() => {
        const input = document.querySelector('#exam-question-shared-short input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '135');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await checkWidth("Shared exam at phone width");
      assert.equal(await evaluate('document.body.textContent.includes("Lời giải chỉ hiện sau khi nộp.")'), false);
      await tap("Nộp bài");
      await tap("Xác nhận nộp bài");
      await wait('document.querySelector(".exam-studio-runner [role=alert]")?.textContent.includes("Không thể kết nối")');
      assert.equal(await evaluate('document.querySelector("#exam-question-shared-short input").value'), "135");
      await tap("Nộp bài");
      await tap("Xác nhận nộp bài");
      await wait('document.querySelector(".exam-total-score")?.textContent.includes("2 / 2")');
      await wait('document.querySelector(".exam-submitted-solution")?.textContent.includes("Lời giải chỉ hiện sau khi nộp.")');
      await evaluate("location.reload()");
      await wait('document.querySelector(".exam-total-score")?.textContent.includes("2 / 2")');
      assert.equal(examSubmitRequests, 3);
      await resize(1440, 900);
      await open("/?view=shared#exam=" + revokedExamShareToken, ".empty-state [role=alert]");
      await wait('document.querySelector(".empty-state [role=alert]")?.textContent.includes("đã bị thu hồi")');
      console.log("Shared exam: guest start, submission recovery, restored results, and revoked link passed.");
      return;
    }

    if (process.argv.includes("--shared-quiz-only")) {
      const route = "/?view=shared#share=" + quizShareToken;
      const start = ".workspace-shared-quiz-start button";
      const viewport = "body > .activity-quiz[data-learning-viewport]";
      for (const [width, height] of [[1440, 800], [390, 625]]) {
        await resize(width, height);
        await open(route, start);
        assert.equal(await evaluate(dom(".quiz-question-card") + " !== null"), false);
        await evaluate(`(() => {
          const mode = document.querySelector(".quiz-mode-panel select");
          mode.value = "practice";
          mode.dispatchEvent(new Event("change", { bubbles: true }));
        })()`);
        await click(start);
        await wait("!!" + dom(viewport) + "?.getClientRects().length", "Quiz opens in the full viewport");
        await wait(`(() => {
          const full = ${dom(viewport)};
          const box = full.getBoundingClientRect();
          const scroller = full.querySelector(".quiz-question-scroll");
          const footer = full.querySelector(".quiz-runner-actions");
          return Math.abs(box.left) <= 1 && Math.abs(box.top) <= 1 &&
            Math.abs(box.width - innerWidth) <= 1 && Math.abs(box.height - innerHeight) <= 1 &&
            scroller.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 1 &&
            footer.getBoundingClientRect().bottom <= innerHeight + 1;
        })()`, "Question scroll area and footer stay separate");
        await evaluate(`(() => {const content=${dom(viewport + " .quiz-question-scroll")}; content.scrollTop=content.scrollHeight; })()`);
        await click(viewport + " .quiz-options button:last-child");
        assert(await evaluate(dom(viewport + " .quiz-options button:last-child[aria-pressed=true]") + " !== null"));
        if (width < 480) await evaluate("history.back()");
        else await click(viewport + " .page-back-button");
        await wait("!!" + dom(start) + " && !" + dom(viewport), "Back returns to mode selection");
        assert(await evaluate("location.hash.includes('share=')"));
        assert.equal(await evaluate(dom(".quiz-mode-panel select") + ".value"), "practice");
        await checkWidth("Shared quiz launch at " + width);
      }
      console.log("Shared quiz mode selection, fullscreen, answer scrolling and Back work on desktop and phone.");
      return;
    }



    if (process.argv.includes("--workspace-themes-only")) {
      const trigger = '.sidebar-appearance button[aria-label="Giao diện"]';
      const panel = ".theme-popover";
      const paletteMatches = (id, background, ink, scheme) => evaluate(`(() => {
        const root = document.documentElement;
        const css = getComputedStyle(root);
        return root.dataset.theme === "${id}" &&
          css.getPropertyValue("--app-bg").trim() === "${background}" &&
          css.getPropertyValue("--text").trim() === "${ink}" && css.colorScheme === "${scheme}";
      })()`);
      for (const [width,height,touch] of [[1366,850,false],[1024,650,false],[740,390,true],[390,844,true],[320,568,true]]) {
        await resize(width,height,touch);
        await page("Emulation.setTouchEmulationEnabled",{enabled:touch,maxTouchPoints:1});
        await open("/qa/navigation?learn=overview", width <= 480 ? ".mobile-compact-nav" : trigger);
        if (width <= 480) await click(".mobile-compact-nav > button:last-child", touch);
        if (width === 1366) await evaluate("document.querySelector('.app-shell').classList.add('web-background-active')");
        await click(trigger,touch);
        await wait(dom(panel) + "?.getClientRects().length", "Appearance opens at " + width);
        const bounds = await evaluate(`(() => {
          const panel = ${dom(panel)};
          const rect = panel.getBoundingClientRect();
          const light = panel.querySelector('[data-theme-group="light"]').getBoundingClientRect();
          const dark = panel.querySelector('[data-theme-group="dark"]').getBoundingClientRect();
          const tiles = panel.querySelector('.theme-collections');
          const dock = document.querySelector('.mobile-compact-nav')?.getBoundingClientRect();
          const bottom = dock?.height ? dock.top : innerHeight;
          return { fits: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= bottom,
            scrolls: tiles.scrollHeight > tiles.clientHeight, sideBySide: dark.left >= light.right,
            switchVisible: panel.querySelector('.theme-collection-switch').getClientRects().length > 0 };
        })()`);
        assert(bounds.fits && bounds.scrolls, JSON.stringify({width,bounds}));
        assert(width < 1024 || bounds.sideBySide, "Desktop panels are side by side at " + width);
        assert(width > 480 || bounds.switchVisible, "Phone can switch between collections");
        if (bounds.switchVisible) await click(panel + " .theme-collection-switch button:last-child",touch);
        await click(panel + ' [data-theme-option="black"]',touch);
        await wait("!" + dom(panel), "Choosing Black closes the picker");
        assert(await paletteMatches("black","#0d0d0d","#f5f5f5","dark"));
        assert.equal(await evaluate("localStorage.getItem('mindcanvas:theme')"),"black");
        await click(trigger,touch);
        if (bounds.switchVisible) await click(panel + " .theme-collection-switch button:first-child",touch);
        await click(panel + ' [data-theme-option="pure"]',touch);
        await wait("!" + dom(panel), "Choosing White closes the picker");
        assert(await paletteMatches("pure","#ffffff","#111111","light"));
        await checkWidth("Appearance at " + width);
      }
      await open("/qa/navigation?learn=overview", ".mobile-compact-nav");
      assert(await paletteMatches("pure","#ffffff","#111111","light"), "White survives reload");
      console.log("Theme collections fit five desktop and phone viewports; both neutral themes apply and persist.");
      return;
    }

    if (process.argv.includes("--files-new-menu-only")) {
      const trigger = ".files-new-menu > summary";
      const panel = ".files-new-menu[open] > .files-new-menu-panel[data-positioned]";
      const fits = async label => {
        await wait(dom(panel) + "?.getClientRects().length > 0", label);
        const bounds = await evaluate(`(() => {
          const menu = ${dom(panel)};
          const main = document.querySelector(".main-area");
          const r = menu.getBoundingClientRect(), m = main.getBoundingClientRect();
          const viewport = window.visualViewport;
          const dock = document.querySelector(".mobile-compact-nav")?.getBoundingClientRect();
          return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
            maxRight:Math.min(m.left + main.clientWidth, viewport.width), maxBottom:Math.min(m.top + main.clientHeight, viewport.height, dock?.height ? dock.top : Infinity),
            actions:[...menu.querySelectorAll("button,.file-picker-trigger")].every(el => {
              const b=el.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1;
            })};
        })()`);
        assert(bounds.left >= 0 && bounds.right <= bounds.maxRight + 1 && bounds.top >= 0 && bounds.bottom <= bounds.maxBottom + 1 && bounds.actions,
          JSON.stringify({label,bounds}));
        await checkWidth(label);
      };
      for (const [width,height,touch] of [[1366,850,false],[1024,768,false],[390,780,true],[320,568,true],[740,390,true]]) {
        await resize(width,height,touch);
        await page("Emulation.setTouchEmulationEnabled",{enabled:touch,maxTouchPoints:1});
        await open("/qa/my-files-learning?folders=all", trigger);
        await click(trigger,touch);
        await fits("New menu fits " + width);
        const outside = await evaluate(`(() => {
          const menu = ${dom(panel)};
          const main = document.querySelector(".main-area");
          const viewport = window.visualViewport;
          const bounds = main.getBoundingClientRect();
          const start = Math.max(0, bounds.left), end = Math.min(viewport.width, bounds.right);
          for (const ratio of [.25, .5, .75]) {
            const x = start + (end - start) * ratio;
            for (const ratio of [.5, .7, .3, .85]) {
              const y = viewport.height * ratio;
              const target = document.elementFromPoint(x, y);
              if (main.contains(target) && !menu.closest("details").contains(target)) return {x,y};
            }
          }
          return null;
        })()`);
        assert(outside, "An outside target is visible at " + width);
        if (touch) {
          await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [outside] });
          await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        } else {
          for (const type of ["mousePressed","mouseReleased"]) {
            await page("Input.dispatchMouseEvent", { type, ...outside, button:"left", clickCount:1 });
          }
        }
        await wait("!" + dom(panel), "New menu closes on outside press at " + width);
      }
      await resize(1366,430,false);
      await page("Emulation.setTouchEmulationEnabled",{enabled:false});
      await open("/qa/my-files-learning?folders=all",trigger);
      await evaluate("document.querySelector('.workspace-folder-area').style.paddingTop = '145px'");
      await click(trigger);
      await fits("New menu fits near the bottom");
      assert(await evaluate(dom(panel) + ".getBoundingClientRect().bottom <= " + dom(trigger) + ".getBoundingClientRect().top + 1"), "Menu opens upward");
      await page("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape"});
      await page("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape"});
      await wait("!" + dom(panel) + " && document.activeElement === " + dom(trigger), "Escape closes and restores focus");
      console.log("New menu fits five desktop and mobile viewports, opens upward near the bottom, closes outside and restores keyboard focus.");
      return;
    }

    if (process.argv.includes("--connections-hub-only")) {
      await resize(1366, 850);
      await open("/qa/chat-learning?seen", ".nav-learning");
      await click(".nav-learning");
      await wait("!!document.querySelector('[data-guide-tab=connections]')", "Connection tile");
      await evaluate("document.querySelector('[data-guide-tab=connections]').click()");
      await wait("!!document.querySelector('.connections-hub')", "Connections hub");
      const search = ".connections-find input";
      await wait("!!document.querySelector('.connections-person')", "Connections list");
      assert(await evaluate("document.querySelector('.connections-discovery').getBoundingClientRect().left > document.querySelector('.connections-sidebar').getBoundingClientRect().left"));
      await click(search);
      await page("Input.insertText", {text:"@BAN_HOC"});
      await click(".connections-find button");
      await wait("document.querySelector('.connections-search-result')?.textContent.includes('@ban_hoc')", "Exact username result");
      await click(".connections-search-result button");
      await wait("window.qaUsernameInvite === 'new-friend' && document.querySelector('.connections-search-result')?.textContent.includes('Đã gửi lời mời')", "Invite uses the selected account");
      await click(".connections-discovery .connections-invite summary");
      await wait("!!document.querySelector('.connections-invite[open] input[type=email]')", "Other invitation methods are available");
      await resize(390, 780, true);
      await wait("document.querySelector('.connections-discovery').getBoundingClientRect().top < document.querySelector('.connections-sidebar').getBoundingClientRect().top", "Find friends stays above the list on a phone");
      await checkWidth("Connections hub on phone");
      console.log("Connections hub desktop and phone: search, invite, existing methods and responsive layout passed.");
      return;
    }

    if (process.argv.includes("--my-files-learning-only")) {
      const rootPath = "/qa/my-files-learning?folders=all";
      const row = '.workspace-file-open[data-workspace-study-kind=';
      const filter = kind => `.workspace-folder-area [data-tool-tab="${kind}"]`;
      const readPath = selector => `${dom(selector)}?.closest("li")?.querySelector(".files-location")?.getAttribute("title")`;
      const chain = "Thư mục 1 › Thư mục 2 › Thư mục 3";
      const named = async (selector, title) => {
        const found = await evaluate(`(() => {
          const item = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.textContent.trim() === ${JSON.stringify(title)});
          if (!item) return false;
          item.dataset.qaFilesTarget = "1";
          return true;
        })()`);
        assert(found, title);
        try { await click('[data-qa-files-target="1"]'); }
        finally { await evaluate('document.querySelector("[data-qa-files-target]")?.removeAttribute("data-qa-files-target")'); }
      };
      const type = async (selector, value) => {
        await click(selector);
        await page("Input.insertText", { text: value });
      };
      await resize(1366, 850);
      await open(rootPath, ".workspace-folder-area");
      await click(filter("flashcard"));
      await wait(`${dom(row + '"flashcard"]')}?.textContent.includes("Bộ thẻ có thư mục riêng")`, "Existing flashcard deck appears at root");
      assert.equal(await evaluate(`Boolean(${readPath(row + '"flashcard"]')})`), false);
      await click(filter("quiz"));
      const quiz = row + '"quiz"]';
      await wait(`${dom(quiz)}?.textContent.includes("Quiz có thư mục riêng")`, "Existing quiz appears at root");
      assert.equal(await evaluate(`Boolean(${readPath(quiz)})`), false);
      assert(!await evaluate('document.querySelector(".workspace-folder-area").textContent.includes("Thư mục riêng quiz")'));
      await type(".workspace-file-search input", "Quiz có");
      await click(quiz);
      await wait(`${dom(".quiz-test-card")}?.textContent.includes("Quiz có thư mục riêng")`, "Opens only the chosen quiz");
      await click(".quiz-test-card .primary-button");
      await wait(`${dom(".activity-quiz")}?.getAttribute("aria-label") === "Quiz có thư mục riêng"`, "Quiz runner opens");
      await click(".activity-quiz .page-back-button");
      await click(".topbar .shell-back");
      await wait(`${dom(filter("quiz"))}?.getAttribute("aria-pressed") === "true" && ${dom(".workspace-file-search input")}?.value === "Quiz có"`, "Back restores search and filter");
      await click('.workspace-file-list li:has(' + quiz + ') .files-row-menu summary');
      await click(".workspace-file-list .files-row-menu[open] button");
      await click(".workspace-move-study .folder-tree-trigger");
      await click('.workspace-move-study [aria-label="Mở rộng Thư mục 1"]');
      await click('.workspace-move-study [aria-label="Mở rộng Thư mục 2"]');
      await named(".workspace-move-study .folder-tree-choice", "Thư mục 3");
      await click(".workspace-move-study footer .primary-button");
      await wait(`!${dom(".workspace-move-study")} && !${dom(quiz)}`, "Moved quiz leaves root results");
      await click(".manager-documents");
      await wait(`${dom(".workspace-folder-area")}?.dataset.guideFilesView === "all"`, "All documents");
      await click(filter("quiz"));
      await wait(`${readPath(quiz)} === ${JSON.stringify(chain)}`, "The aggregate list shows the three-level quiz path").catch(async cause => {
        const details = await evaluate(`({ path: ${readPath(quiz)}, saved: localStorage.getItem("mindcanvas:workspace-learning-places:v1:guest"), list: document.querySelector(".workspace-file-list")?.textContent })`);
        throw new Error(JSON.stringify(details), { cause });
      });
      const studyScopes = await evaluate(`["quiz","flashcard"].map(kind => localStorage.getItem("mindcanvas:study-folders:v1:guest:" + kind))`);
      assert(studyScopes.every(value => JSON.parse(value).folders.length === 1));
      assert(Object.keys(JSON.parse(studyScopes[0]).placements).length === 1);
      assert(Object.keys(JSON.parse(studyScopes[1]).placements).length === 1);

      await click(filter("pdf"));
      const pdf = '.workspace-file-open[data-document-kind="pdf"]';
      await wait(`${readPath(pdf)} === ${JSON.stringify(chain)}`, "PDF path is shown too");
      await click(filter("project"));
      await wait(`${readPath(".folder-project-list .workspace-file-open")} === ${JSON.stringify(chain)}`, "Project path is shown too");
      const nestedId = await evaluate('localStorage.getItem("mindcanvas:qa-workspace-learning")');
      const nested = `/qa/my-files-learning?folders=${nestedId}`;
      await open(nested, ".workspace-folder-area");
      await click(".files-new-menu > summary");
      await click('[data-workspace-create-study="flashcard"]');
      await type(".workspace-new-flashcard input", "Bộ thẻ tạo trong Tệp");
      await click(".workspace-new-flashcard button[type=submit]");
      const flashcard = row + '"flashcard"]';
      await wait(`${dom(flashcard)}?.textContent.includes("Bộ thẻ tạo trong Tệp") && ${readPath(flashcard)} === ${JSON.stringify(chain)}`, "A new deck appears in the current nested folder");
      await click(flashcard);
      await wait(`${dom(".flashcards-content-heading h2")}?.textContent === "Bộ thẻ tạo trong Tệp"`, "Open the new deck directly");
      await page("Page.getNavigationHistory").then(history => page("Page.navigateToHistoryEntry", { entryId: history.entries[history.currentIndex - 1].id }));
      await wait(`!!${dom(flashcard)}`, "Browser Back restores the folder");

      await click(".files-new-menu > summary");
      await click('[data-workspace-create-study="quiz"]');
      const quizDialog = ".quiz-studio-dialog";
      await wait(`!!${dom(quizDialog + " .quiz-preview-form")}`, "Reuse the Quiz creator");
      await type(quizDialog + " .quiz-preview-form input", "Quiz tạo trong Tệp");
      await type(quizDialog + " .quiz-editor-question-fields textarea", "2 + 3?");
      for (let index = 0; index < 4; index++) {
        await type(`${quizDialog} .quiz-option-draft:nth-child(${index + 1}) textarea`, String(index + 5));
      }
      await evaluate(`(() => {
        const select = ${dom(quizDialog + " .quiz-preview-form select")};
        select.value = "0";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      await wait(`${dom('[data-guide-target="quiz-save"]')} && !${dom('[data-guide-target="quiz-save"]')}.disabled`, "Quiz is ready to save");
      await click('[data-guide-target="quiz-save"]');
      await wait(`[...document.querySelectorAll('button[data-workspace-study-kind="quiz"]')].some(el => el.textContent.includes("Quiz tạo trong Tệp"))`, "New Quiz is placed in the nested folder");

      await open(nested, ".workspace-folder-area");
      await click(filter("flashcard"));
      await wait(`${readPath(flashcard)} === ${JSON.stringify(chain)}`, "Placement survives reload");
      const changeName = async (rowSelector, title) => {
        await click(".workspace-file-list li:has(" + rowSelector + ") .files-row-menu summary");
        await named(".workspace-file-list .files-row-menu[open] button", "Đổi tên");
        await wait("!!document.querySelector('dialog[open] .workspace-rename-field input')", "Name dialog");
        await evaluate("document.querySelector('dialog[open] .workspace-rename-field input').select()");
        await page("Input.insertText", { text: title });
        await click("dialog[open] button[type=submit]");
        await wait(dom(rowSelector) + "?.textContent.includes(" + JSON.stringify(title) + ")", "Learning item renamed");
      };
      await changeName(flashcard, "Bộ thẻ đã đổi tên");
      await click(filter("quiz"));
      const newQuiz = quiz + '[data-workspace-study-id="' + await evaluate(dom(quiz) + '?.dataset.workspaceStudyId') + '"]';
      await changeName(newQuiz, "Quiz đã đổi tên");
      await click(filter("flashcard"));
      await click(".workspace-file-list li:has(" + flashcard + ") .files-row-menu summary");
      await named(".workspace-file-list .files-row-menu[open] button", "Xóa");
      await click("dialog[open] .danger-button");
      await wait("!" + dom(flashcard), "Deck removed from My files");

      await resize(390, 780, true);
      await wait('document.documentElement.scrollWidth <= innerWidth + 1', "File paths do not widen mobile layout");
      await page("Emulation.setTouchEmulationEnabled", { enabled:true, maxTouchPoints:1 });
      await click(".workspace-folder-header .files-row-menu summary", true);
      await wait("!!document.querySelector('.workspace-folder-header .files-row-menu[open] button')", "Folder actions available by touch");
      console.log("My files passed Quiz and Flashcard creation, rename, move, deletion, Back, nested paths and mobile folder actions.");
      return;
    }

    if (process.argv.includes("--guide-workflows")) {
      const guide = ".feature-guide-root";
      const next = ".feature-guide-next";
      const visible = selector => `${dom(selector)}?.getClientRects().length > 0`;
      const target = id => `[data-guide-target="${id}"]`;
      const step = (id, n) => wait(`${dom(guide)}?.dataset.guideId === "${id}" && ${dom(guide)}?.dataset.guideStep === "${n}"`, `${id} step ${n}`, 8000).catch(async cause => {
        const details = await evaluate(`({ title: ${dom(guide)}?.getAttribute("aria-label"), panel: ${dom(guide)}?.textContent,
          errors: [...document.querySelectorAll("dialog[open] [role=alert]")].map(el => el.textContent),
          name: document.querySelector("[data-guide-target=lab-name]")?.value,
          button: ${dom(next)}?.disabled, native: document.fullscreenElement?.className })`);
        throw new Error(`${id} step ${n}: ${JSON.stringify(details)}`, { cause });
      });
      let touch = false;
      const tap = (selector) => click(selector, touch);
      const enterText = async (selector, value) => {
        await tap(selector);
        await page("Input.insertText", { text: value });
      };
      const runGuide = async id => {
        await open("/qa/guide-workflows" + (id === "document-library" ? "?guest=1" : ""), ".workspace-home");
        await evaluate('void Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.qaClipboard = text; } } })');
        await tap('.nav-list button[title="Hướng dẫn tính năng"]');
        await wait(visible(".feature-guide-grid"), "Wiki loads");
        assert.deepEqual(await evaluate('[...document.querySelectorAll(".feature-guide-card")].slice(0,3).map(card => card.dataset.guideCard)'),
          ["create-quiz", "create-flashcards", "create-takenote"]);
        assert.equal(await evaluate(`document.querySelectorAll('[data-guide-card="pdf-annotation"],[data-guide-card="document-tools"]').length`), 1);
        await tap(`[data-guide-card="${id}"] .primary-button`);
      };
      const bodyFits = `(() => {
        const panel = document.querySelector(".feature-guide-popover");
        const copy = panel?.querySelector(".feature-guide-copy");
        if (!copy) return false;
        const text = copy.querySelector("p").getBoundingClientRect();
        const visible = copy.getBoundingClientRect();
        const bounds = panel.getBoundingClientRect();
        return text.top >= visible.top - 1 && text.bottom <= visible.bottom + 1 &&
          bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
      })()`;
      const waitGuideOnLeft = (selector, name) => wait(`${bodyFits} &&
        ${dom(".feature-guide-popover")}.getBoundingClientRect().right <= ${dom(selector)}?.getBoundingClientRect().left`,
        `${name} uses the left column and shows all guide text`);
      await resize(1366, 900);
      if (process.env.QA_WORKFLOW !== "pdf" && process.env.QA_WORKFLOW !== "ai") {
        const id = "learning-hub";
        await runGuide(id);
        await step(id, 1);
        await tap(".nav-learning");
        await step(id, 2);
        await tap(next);
        await step(id, 3);
        await tap('[data-guide-tab="flashcards"]');
        await step(id, 4);
        await tap(next);
        await step(id, 5);
        await tap(target("learning-overview"));
        await step(id, 6);
        await wait('new URL(location.href).searchParams.get("learn") === "overview"', "One Back stays inside Learning Space");
        await tap('[data-guide-tab="quiz"]');
        await step(id, 7);
        await tap(next);
        await step(id, 8);
        await page("Page.getNavigationHistory").then(history => {
          const entry = history.entries[history.currentIndex - 1];
          return page("Page.navigateToHistoryEntry", { entryId: entry.id });
        });
        await step(id, 9);
        for (const [tab, entryStep, backTarget] of [
          ["plan", 9, "learning-overview"], ["progress", 12, "learning-overview"], ["lab", 15, "learning-overview"],
          ["shared", 18, "learning-inbox-back"], ["music", 21, "learning-overview"],
        ]) {
          await tap(`[data-guide-tab="${tab}"]`);
          await step(id, entryStep + 1);
          await wait(`${dom(next)} && !${dom(next)}.disabled`, `${tab} is visible`);
          if (tab === "plan") {
            await waitGuideOnLeft(".study-planner-panel", "Study Plan");
            await resize(390, 620, true);
            await wait(bodyFits, "Study Plan guide text stays readable on a narrow phone");
            await resize(1366, 900);
            await waitGuideOnLeft(".study-planner-panel", "Study Plan after resizing");
          }
          await tap(next);
          await step(id, entryStep + 2);
          await tap(target(backTarget));
          await step(id, entryStep + 3);
        }
        await tap('[data-guide-tab="tools"]');
        await step(id, 25);
        await wait(`${dom(next)} && !${dom(next)}.disabled`, "Document area is reachable from Learning");
        await tap(next);
        await wait(`!${dom(guide)}`, "All Learning steps finish");
        console.log("Learning guide accepts a single app or browser Back and stays in Learning Space.");

        const folders = "folder-manager";
        await runGuide(folders);
        await step(folders, 1);
        await tap(".manage-folders-button");
        await step(folders, 2);
        await waitGuideOnLeft(".workspace-folder-browser", "Folder Manager");
        await resize(390, 620, true);
        await wait(bodyFits, "Folder Manager guide text stays readable on a narrow phone");
        await resize(1366, 900);
        await waitGuideOnLeft(".workspace-folder-browser", "Folder Manager after resizing");
        await tap(next);
        await step(folders, 3);
        await tap(".feature-guide-skip");
        console.log("Study Plan and Folder Manager show the whole guide in the left column and adapt at phone width.");

        const lab = "lab-simulation";
        await runGuide(lab);
        await step(lab, 3);
        await wait(`${dom(".lab-add-button")} && !${dom(".lab-add-button")}.disabled`, "Lab library is ready");
        await tap(".lab-add-button");
        await step(lab, 4);
        await tap(target("lab-ai"));
        await step(lab, 5);
        await enterText(target("lab-name"), "Guide Lab QA");
        await wait(`${dom(next)} && !${dom(next)}.disabled`, "The Lab name unlocks Continue");
        await tap(next);
        await step(lab, 6);
        await enterText(".lab-ai-setup > label textarea", "Demonstrate addition");
        await tap(target("lab-prompt"));
        await step(lab, 7);
        await tap(".lab-input-switch button:nth-child(2)");
        await enterText(".lab-html-code", "<!doctype html><html><body><button>Hello Lab</button></body></html>");
        await step(lab, 8);
        await wait(`!!${dom(".feature-guide-cursor")}`, "Preview button highlighted");
        assert.equal(await evaluate(`${dom(target("lab-preview"))}.textContent.trim()`), "Xem thử");
        await tap(target("lab-preview"));
        await step(lab, 9);
        await wait(visible(".lab-editor-preview iframe"), "Lab preview opens");
        await tap(target("lab-save"));
        await step(lab, 10);
        console.log("Lab opens Preview and saves an HTML simulation without using Cancel.");
      }

      if (process.env.QA_WORKFLOW !== "lab" && process.env.QA_WORKFLOW !== "ai") {
        for (const device of ["desktop", "phone"]) {
          touch = device === "phone";
          // Use a desktop-sized layout for Wiki launches. Verify the real
          // phone-sized reader after opening the same document.
          await resize(1366, 900);
          await page("Emulation.setTouchEmulationEnabled", { enabled: false });
          touch = false;
          const library = "document-library";
          await runGuide(library);
          await step(library, 1);
          await tap(".manager-documents");
          await step(library, 2);
          await wait(visible('.document-library-list button[data-document-kind="pdf"]'), "PDF in complete library");
          await tap('.document-library-list button[data-document-kind="pdf"]');
          await step(library, 3);
          await wait(`${dom('.document-viewer[data-guide-viewer="ready"]')} !== null`, "Selected viewer is ready");
          if (device === "phone") {
            touch = true;
            await resize(390, 780, true);
            await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
          }
          await tap(".feature-guide-popover > .secondary-button");
          const pdf = "pdf-annotation";
          await step(pdf, 4);
          await tap(".document-fullscreen-toggle");
          await step(pdf, 5);
          await wait(`(${dom(".document-viewer")}.dataset.fullscreenFallback === "true" || document.fullscreenElement?.matches(".document-viewer")) && ${visible(guide)}`, "Guide survives fullscreen");
          if (!touch) assert(await evaluate(`document.fullscreenElement?.contains(${dom(guide)})`), "Native fullscreen contains the guide");
          await tap(".document-draw-toggle");
          await step(pdf, 6);
          await tap(target("pdf-pen"));
          await step(pdf, 7);
          const point = await evaluate(`(() => {
            const area = document.querySelector(".document-pdf-body").getBoundingClientRect();
            return { x: Math.round(area.left + area.width / 2), y: Math.round(area.top + 110) };
          })()`);
          if (touch) {
            await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
            await page("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x + 24, y: point.y + 22 }] });
            await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          } else {
            await page("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
            await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x + 24, y: point.y + 22, button: "left", buttons: 1 });
            await page("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x + 24, y: point.y + 22, button: "left", buttons: 0, clickCount: 1 });
          }
          await step(pdf, 8);
          await wait(visible(".document-export-pdf"), "Export action is available");
          const exportIsReachable = await evaluate(`(() => {
            const button = ${dom(".document-export-pdf")};
            const rect = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
          })()`);
          assert(exportIsReachable, "The guide leaves the PDF export action available");
          await evaluate(`${dom(".document-export-pdf")}.click()`);
          await wait(`${dom(next)} && !${dom(next)}.disabled`, "Annotated PDF exported").catch(async cause => {
            const details = await evaluate(`({ panel: ${dom(guide)}?.textContent, errors: [...document.querySelectorAll(".document-viewer .form-error")].map(el => el.textContent) })`);
            throw new Error(JSON.stringify(details), { cause });
          });
          await evaluate(`${dom(".document-fullscreen-toggle")}.click()`);
          await wait(`!document.fullscreenElement && !${dom(".document-viewer.is-fullscreen")}`, "Exit fullscreen");
          await step(pdf, 8);
          await evaluate(`${dom(next)}.click()`);
          await wait(`!${dom(guide)}`, "PDF guide completes");
        }
        console.log("Library viewer, native fullscreen, mobile expanded view, drawing and PDF export passed.");
      }

      if (process.env.QA_WORKFLOW !== "lab" && process.env.QA_WORKFLOW !== "pdf") {
        touch = false;
        await resize(1366, 900);
        await page("Emulation.setTouchEmulationEnabled", { enabled: false });
        const quiz = "create-quiz";
        await runGuide(quiz);
        await step(quiz, 1);
        await tap(target("quiz-create"));
        await step(quiz, 2);
        await tap(target("quiz-ai-manual"));
        await step(quiz, 3);
        await tap(target("quiz-copy"));
        await step(quiz, 4);
        await tap('[data-guide-example="create-quiz"]');
        await wait(`${dom(next)} && !${dom(next)}.disabled`, "A sample unlocks Continue");
        await tap(next);
        await step(quiz, 5);
        await tap(target("quiz-validate"));
        await step(quiz, 6);
        await tap(target("quiz-save"));
        await step(quiz, 7);
        await wait(visible(target("quiz-practice-open")), "New Quiz appears in the library");
        await tap(target("quiz-practice-open"));
        await tap(next);
        console.log("Quiz practice sample validates, saves and opens.");

        const flash = "create-flashcards";
        await runGuide(flash);
        await step(flash, 1);
        await tap('[data-guide-target="flash-deck-new"]');
        await step(flash, 2);
        await enterText(".flashcard-deck-dialog input", "Guide deck QA");
        await tap(target("flash-deck-save"));
        await step(flash, 3);
        await tap(".flashcards-ai-trigger");
        await step(flash, 4);
        await tap(`.flashcard-studio ${target("ai-manual")}`);
        await step(flash, 5);
        await tap(target("flash-copy"));
        await step(flash, 6);
        await tap('[data-guide-example="create-flashcards"]');
        await wait(`${dom(next)} && !${dom(next)}.disabled`, "A sample unlocks Continue");
        await tap(next);
        await step(flash, 7);
        await tap(target("flash-validate"));
        await step(flash, 8);
        await tap(target("flash-save"));
        await step(flash, 9);
        await tap(target("flash-study-menu"));
        await step(flash, 10);
        await tap(target("flash-study"));
        await tap(next);
        console.log("Flashcard practice sample validates, saves to a deck and opens review.");

        const note = "create-takenote";
        await runGuide(note);
        await step(note, 1);
        await tap(target("takenote-create"));
        await step(note, 2);
        await tap(next);
        if (await evaluate(`${dom(guide)}?.dataset.guideStep === "3"`)) await tap(`.takenote-builder ${target("ai-manual")}`);
        await step(note, 4);
        await tap(target("note-copy"));
        await step(note, 5);
        await tap('[data-guide-example="create-takenote"]');
        await tap('.note-import-panel button.primary-button');
        await step(note, 6);
        await tap(target("note-save"));
        await wait(`${dom(next)} && !${dom(next)}.disabled`, "Takenote saved to Documents");
        await tap(next);
        console.log("Takenote practice sample previews and saves to Documents.");
      }
      return;
    }

    if (process.argv.includes("--guide-only")) {
      const overlay = ".feature-guide-root";
      const next = ".feature-guide-next";
      const skip = ".feature-guide-skip";
      const status = id => `JSON.parse(localStorage.getItem("mindcanvas:feature-guides:v5.10.1:guest") ?? "{}")[${JSON.stringify(id)}]?.status`;
      const step = (id, number) => wait(`${dom(overlay)}?.dataset.guideId === "${id}" && ${dom(overlay)}?.dataset.guideStep === "${number}"`, `${id} step ${number}`, 8000);
      const workspace = "workspace-navigation";
      const canvas = "canvas-controls";
      const runPageGuide = async () => {
        assert(await evaluate(`(() => { const button = ${dom(".page-help-trigger")}; if (!button) return false; button.click(); return true; })()`));
        await wait(`!!${dom(".page-help-guide-options button")}`, "Manual guide action is available");
        await evaluate(dom(".page-help-guide-options button") + ".click()");
      };
      const visible = selector => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length > 0)`;
      const clickVisible = async (selector, touch) => {
        const found = await evaluate(`(() => { const target = ${visible(selector)}; if (!target) return false; target.dataset.qaGuideClick = "true"; return true; })()`);
        assert(found, selector + " is not visible");
        try { return await click('[data-qa-guide-click=true]', touch); }
        finally { await evaluate('document.querySelector("[data-qa-guide-click=true]")?.removeAttribute("data-qa-guide-click")'); }
      };
      const draw = async (touch) => {
        const area = await evaluate(`(() => {
          const svg = document.querySelector(".canvas-svg");
          const rect = svg.getBoundingClientRect();
          const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
          const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
          const hit = (x, y) => svg.contains(document.elementFromPoint(x, y));
          for (let y = top + 16; y + 24 < bottom; y += 16) {
            for (let x = left + 16; x + 40 < right; x += 16) {
              if (hit(x, y) && hit(x + 20, y + 12) && hit(x + 40, y + 24)) return { points: [{ x, y }, { x: x + 40, y: y + 24 }] };
            }
          }
          const hits = [.15, .35, .55, .75, .9].map(fraction => [.15, .35, .55, .75, .9].map(amount => {
            const at = document.elementFromPoint(left + (right - left) * amount, top + (bottom - top) * fraction);
            return at?.tagName + "." + at?.getAttribute("class");
          }));
          return { width: innerWidth, height: innerHeight, canvas: rect.toJSON(), hits,
            panel: document.querySelector(".feature-guide-popover").getBoundingClientRect().toJSON() };
        })()`);
        assert(area.points, "The guide must leave room to draw: " + JSON.stringify(area));
        const points = area.points;
        if (touch) {
          await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [points[0]] });
          // Draw a short stroke at finger speed. An instantaneous CDP swipe is
          // interpreted as a fling and Chromium may use the next tap to stop it.
          for (const fraction of [.25, .5, .75, 1]) {
            await delay(35);
            const [start, end] = points;
            await page("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{
              x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction,
            }] });
          }
          await delay(140);
          await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        } else {
          await page("Input.dispatchMouseEvent", { type: "mousePressed", ...points[0], button: "left", buttons: 1, clickCount: 1 });
          await page("Input.dispatchMouseEvent", { type: "mouseMoved", ...points[1], button: "left", buttons: 1 });
          await page("Input.dispatchMouseEvent", { type: "mouseReleased", ...points[1], button: "left", buttons: 0, clickCount: 1 });
        }
      };
      const chooseTool = async (id, touch) => {
        const fallback = await evaluate(`${dom(overlay)}.getAttribute("aria-label")`);
        if (fallback === "Mở thanh công cụ") {
          await click('.toolbar-toggle[aria-expanded="false"]', touch);
          await wait(`${dom(overlay)}?.getAttribute("aria-label") !== "Mở thanh công cụ"`, "expanded drawing toolbar");
        }
        if (await evaluate(`${dom(overlay)}.getAttribute("aria-label") === "Mở Thêm công cụ"`)) {
          await click(".canvas-more-tools-trigger", touch);
          await wait(`!!${visible('.canvas-tools-sheet [data-tool="' + id + '"]')}`, "tool inside More tools");
          await click('.canvas-tools-sheet [data-tool="' + id + '"]', touch);
          return true;
        }
        await clickVisible('.drawing-toolbar [data-tool="' + id + '"]', touch);
        return false;
      };
      const formStep = async (touch) => {
        await wait(`!!${dom(".guide-project-create-submit")}`, "project creation dialog");
        await wait(`!!${dom("dialog[open] .feature-guide-skip")}`, "Skip remains inside the native dialog");
        const target = await evaluate(`(() => {
          const button = ${dom(".guide-project-create-submit")};
          const rect = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
        })()`);
        assert(target, "The popover must leave Create clickable");
        await click(".guide-project-create-submit", touch);
      };
      let usedMoreTools = false;
      for (const [width, height, touch, device] of [[1366, 768, false], [360, 800, true], [390, 844, true, "iphone"], [844, 390, true, "iphone"], [820, 1180, true, "ipad"], [1180, 820, true, "ipad"]]) {
        if (process.env.QA_GUIDE_WIDTH && Number(process.env.QA_GUIDE_WIDTH) !== width) continue;
        await page("Emulation.setUserAgentOverride", { userAgent: device ? appleProfiles[device].userAgent : "", platform: device ? appleProfiles[device].platform : "Win32" });
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
        await resize(width, height, touch, 1);
        await open("/qa/guide", ".workspace-home");
        await evaluate('localStorage.removeItem("mindcanvas:feature-guides:v5.10.1:guest"); localStorage.removeItem("mindcanvas:guide-autoplay:guest"); void 0');
        await open("/qa/guide", ".workspace-home");
        assert(await evaluate(`!${dom(overlay)}`), "A guest can enter without an automatic guide");
        await runPageGuide();
        await step(workspace, 1);
        assert(await evaluate(`!!${dom(".feature-guide-focus")} && !${dom(".feature-guide-cursor")}`));
        await click(next, touch);
        await step(workspace, 2);
        assert(await evaluate(`!!${dom(touch ? ".feature-guide-touch" : ".feature-guide-mouse")}`));
        await clickVisible(".workspace-create-button", touch);
        await step(workspace, 3);
        await formStep(touch);
        await step(workspace, 4);
        await clickVisible(".mobile-canvas-back, .canvas-desktop-topbar .shell-back", touch);
        await wait(status(workspace) + ' === "completed"', "Workspace completes only upon returning");
        await wait(`!${dom(overlay)}`, "Workspace guide closed");
        await wait(`!!${visible(".project-open")}`, "created project is in Workspace");
        await clickVisible(".project-open", touch);
        await wait(`!!${dom(".canvas-svg")}`, "Opened canvas");
        await runPageGuide();
        await step(canvas, 1);
        await click(next, touch);
        await step(canvas, 2);
        await formStep(touch);
        await step(canvas, 3);
        await wait(`!!${dom(".feature-guide-cursor")}`, "Pen highlighted");
        await chooseTool("pen", touch);
        await step(canvas, 4);
        assert(await evaluate(`!${dom(".feature-guide-focus")} && !${dom(".feature-guide-cursor")}`));
        await draw(touch);
        await step(canvas, 5);
        try {
          await wait(`!!${dom(".feature-guide-cursor")} || !!${dom(".feature-guide-scroll-hint")}`, "Rectangle or scroll direction");
          if (await evaluate(`!!${dom(".feature-guide-scroll-hint")}`)) {
            await evaluate(`${visible('.drawing-toolbar [data-tool="rect"]')}?.scrollIntoView({block:"nearest",inline:"nearest"})`);
            await wait(`!!${dom(".feature-guide-cursor")}`, "Rectangle highlighted after scrolling");
          }
        } catch (error) {
          const layout = await evaluate(`[...document.querySelectorAll('.feature-guide-focus, .feature-guide-popover, .drawing-toolbar, .drawing-toolbar-tools, [data-tool="rect"], .canvas-more-tools-trigger')].map(el => ({
            element: el.getAttribute("class"), box: el.getBoundingClientRect().toJSON(), scrollWidth: el.scrollWidth, display: getComputedStyle(el).display
          }))`);
          throw new Error(`${width}×${height} ${JSON.stringify(layout)}`, { cause: error });
        }
        usedMoreTools = await chooseTool("rect", touch) || usedMoreTools;
        await step(canvas, 6);
        const keep = ".feature-guide-practice-decision .primary-button";
        assert(await evaluate(`${dom(keep)}.disabled`));
        assert(await evaluate(`(() => {
          const panel = ${dom(".feature-guide-popover")}.getBoundingClientRect();
          const action = ${dom(keep)}.getBoundingClientRect();
          return action.bottom <= panel.bottom && action.top >= panel.top;
        })()`), "Canvas choices stay visible within the panel");
        await draw(touch);
        await wait(`!${dom(keep)}?.disabled`, "Rectangle drawing unlocks Keep");
        await click(keep, touch);
        try {
          await wait(status(canvas) + ' === "completed"', "practice canvas saved and guide completed");
        } catch (error) {
          const state = await evaluate(`({ status: ${status(canvas)}, panel: ${dom(".feature-guide-popover")}?.textContent })`);
          throw new Error(`${width}x${height}: ${JSON.stringify(state)}`, { cause: error });
        }
      }
      if (!process.env.QA_GUIDE_WIDTH) assert(usedMoreTools, "A narrow viewport exercised the More tools fallback");
      await page("Emulation.setUserAgentOverride", { userAgent: "", platform: "Win32" });
      await page("Emulation.setTouchEmulationEnabled", { enabled: false });
      await resize(1366, 768, false);
      await open("/qa/guide", ".workspace-home");
      await evaluate('localStorage.removeItem("mindcanvas:feature-guides:v5.10.1:guest"); void 0');
      await open("/qa/guide", ".workspace-home");
      await runPageGuide();
      await step(workspace, 1);
      await click(skip);
      await open("/qa/guide", ".workspace-home");
      await delay(850);
      assert(await evaluate(status(workspace) + ' === "skipped" && !' + dom(overlay)));
      await click(".page-help-trigger");
      await click(".page-help-guide-options input");
      assert.equal(await evaluate('localStorage.getItem("mindcanvas:guide-autoplay:guest")'), "off");
      await click(".page-help-guide-options button");
      await step(workspace, 1);
      await page("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await wait(`!${dom(overlay)}`, "Escape dismisses a manual replay");
      await click('.nav-list button[title="Hướng dẫn tính năng"]');
      await wait(`!!${dom(".feature-guide-card")}`, "Wiki list");
      await click('.feature-guide-card[data-guide-card="workspace-navigation"] .primary-button');
      await step(workspace, 1);
      await click(skip);
      await click('.nav-list button[title="Hướng dẫn tính năng"]');
      const shortcuts = "tool-hold-shortcuts";
      await click(`[data-guide-card="${shortcuts}"] .primary-button`);
      await step(shortcuts, 1);
      await click(".workspace-nav-row > button:first-child");
      await step(shortcuts, 2);
      await clickVisible(".workspace-create-button", false);
      await step(shortcuts, 3);
      await wait(`${dom(next)} && !${dom(next)}.disabled`, "Default canvas name unlocks Continue");
      await click(next);
      await step(shortcuts, 4);
      await formStep(false);
      await wait(`!!${visible('.drawing-toolbar [data-tool="pen"]')}`, "Shortcut guide waits for the practice canvas toolbar");
      for (const [index, tool] of ["pen", "eraser", "highlighter", "hand", "select"].entries()) {
        await step(shortcuts, index + 5);
        await chooseTool(tool, false);
      }
      await step(shortcuts, 10);
      await click(skip);
      console.log("Workspace and Canvas guides passed on the selected viewports. The shortcut guide reached its practice step.");
      return;
    }

    if (process.argv.includes("--apple-only")) {
      let device;
      const resizeApple = (width, height) => resize(width, height, device.touch, device.dpr);
      await checkApple({
        async profile(name, width, height) {
          device = appleProfiles[name];
          await page("Emulation.setUserAgentOverride", { userAgent: device.userAgent, platform: device.platform });
          await page("Emulation.setTouchEmulationEnabled", { enabled: device.touch, maxTouchPoints: device.touch ? 5 : 1 });
          await resizeApple(width, height);
        },
        resize: resizeApple, open, evaluate, wait: (expression, label) => wait(expression, label, 8000),
        async click(selector) {
          await wait(`${dom(selector)}?.getClientRects().length`, selector, 8000);
          await click(selector, device.touch);
        },
        async press(key) {
          const keys = {
            "Space": { key: " ", code: "Space", windowsVirtualKeyCode: 32 },
            "Meta+z": { key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 4 },
          };
          for (const type of ["keyDown", "keyUp"]) await page("Input.dispatchKeyEvent", { type, ...keys[key] });
        },
        async drag(x, y, endX, endY) {
          await page("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
          for (const step of [.25, .5, .75, 1]) await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + (endX - x) * step, y: y + (endY - y) * step, button: "left", buttons: 1 });
          await page("Input.dispatchMouseEvent", { type: "mouseReleased", x: endX, y: endY, button: "left", buttons: 0, clickCount: 1 });
        },
      }, token);
      return;
    }
    const seededContent = { quiz: ".quiz-test-card", flashcards: ".deck-item", lab: ".lab-card-open", plan: ".planner-decks > label" };
    const screens = [
      ["/", ".home-heading"], ["/?folders=all", ".workspace-folder-browser"], ["/?folders=library", ".document-browse-surface"],
      ["/?view=shared", ".shared-learning"], ["/?profile=1", ".profile-screen"],
      ["/?view=shared#share=" + token, ".shared-document-reader pre"],
      ["/?learn=overview", ".learning-space-heading"],
      ...["quiz", "flashcards", "lab", "exams", "plan", "progress", "tools", "connections", "classrooms", "music", "rooms"].map(tab => {
        const section = '[data-learning-tool="' + tab + '"]:not([hidden])';
        return ["/?learn=" + tab, seededContent[tab] ? section + " " + seededContent[tab] : section];
      }),
    ];
    const allSizes = [[280,720],[320,568],[360,640],[390,844],[430,932],[512,768],[620,620],[621,620],[640,480],[768,1024],[844,390],[900,360],[1024,600],[1180,820],[1366,768],[1920,1080],[3440,1440]];
    const authoringOnly = process.argv.includes("--authoring-only");
    const readerOnly = process.argv.includes("--reader-only");
    if (process.argv.includes("--chat-only")) {
      await checkChatClose();
      await checkChatAcrossLearningNavigation();
      await checkChatCloseDuringViewportChange();
      await checkChatKeyboard();
      return;
    }
    if (process.argv.includes("--room-music-only")) {
      await checkRoomMusic();
      return;
    }
    if (process.argv.includes("--music-only")) {
      await checkMusicIsland();
      return;
    }
    if (process.argv.includes("--learning-navigation-only")) {
      await checkLearningNavigation();
      return;
    }
    if (process.argv.includes("--folder-library-only")) {
      await checkFolderLibrary();
      return;
    }
    const sizes = authoringOnly || readerOnly || process.argv.includes("--interactions-only") ? []
      : process.argv.includes("--quick") ? [[320,568],[844,390]] : allSizes;
    const failures = [];
    let passed = 0;
    for (const [width, height] of sizes) {
      await resize(width, height, width <= 480, width === 390 ? 3 : width === 1180 ? 2 : 1);
      for (const [path, selector] of screens) {
        try { await open(path, selector); await checkWidth(width + "×" + height + " " + path); passed++; }
        catch (error) {
          failures.push(width + "×" + height + " " + path + " " + error.message);
          console.error(failures.at(-1));
        }
      }
      console.log("Checked " + width + "×" + height + " (" + failures.length + " cumulative failures)");
    }
    console.log("Route and layout checks: " + passed + "/" + (sizes.length * screens.length));
    assert.equal(failures.length, 0, "Responsive route overflow or load failures");
    if (!process.argv.includes("--layout-only")) {
      if (!authoringOnly && !readerOnly) {
        await checkTopbar();
        await checkNavigationDock();
        await checkChatClose();
        await checkChatAcrossLearningNavigation();
      await checkChatCloseDuringViewportChange();
        await checkChatKeyboard();
        await checkLearningNavigation();
        await checkFolderLibrary();
        await checkMusicIsland();
        await checkInteractions();
      }
      if (!readerOnly) await checkAuthoring();
      if (!authoringOnly) await checkReaders();
    }

    async function checkChatClose() {
      for (const [width, height] of [[1180, 760], [390, 680], [320, 340]]) {
        const touch = width <= 480;
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await open("/qa/chat?pending-close-race&width=" + width, ".chat-bubble-close");
        await chatOpened();
        await wait("typeof window.qaReleaseChat === 'function'");
        const point = await evaluate(`(() => {
          const close = ${dom(".chat-bubble-close")};
          const { left, top, width, height } = close.getBoundingClientRect();
          return { x: left + width / 2, y: top + height / 2, width, height };
        })()`);
        const { x, y } = point;
        assert(point.width >= 44 && point.height >= 44);
        if (touch) await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        else await page("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
        await evaluate("window.qaReleaseChat()");
        await wait(dom('.connections-layout[data-thread-open="true"]') + "?.getClientRects().length", "thread opens as contacts finish loading");
        if (touch) await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        else await page("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
        await chatClosed();
        if (!touch) {
          await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: 8, y: 8 });
          const shadow = `getComputedStyle(${chatLauncher}).boxShadow`;
          await wait(`${shadow} === 'none'`, "launcher is flat away from the pointer");
          const launcher = await evaluate(`(() => {
            const { x, y, width, height } = ${chatLauncher}.getBoundingClientRect();
            return { x: x + width / 2, y: y + height / 2 };
          })()`);
          await page("Input.dispatchMouseEvent", { type: "mouseMoved", ...launcher });
          await wait(`${shadow} !== 'none' && getComputedStyle(${chatLauncher}).translate === '0px -2px'`, "launcher lifts and gains a shadow on hover");
        }
        for (let attempt = 0; attempt < 4; attempt++) {
          await click(".chat-bubble-toggle", touch);
          await chatOpened();
          await click(".chat-bubble-close", touch);
          await chatClosed();
        }
      }
      console.log("Chat closes with one tap when the inbox changes into a conversation, and through repeated open/close at three sizes.");
    }

    async function checkChatAcrossLearningNavigation() {
      const chat = dom(".chat-bubble");
      const composer = dom(".chat-bubble .connections-composer textarea");
      const guide = dom('.feature-guide-root[data-guide-id="learning-hub"]');
      const guideVisible = `Boolean(${guide}?.getClientRects().length)`;
      const cases = [
        [1366, 768, false, true],
        [1024, 650, false, false],
        [768, 820, false, false],
        [390, 780, true, false],
        [320, 568, true, false],
      ];
      for (const [width, height, touch, seenGuide] of cases) {
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await open("/qa/chat-learning" + (seenGuide ? "?seen" : ""), ".chat-bubble-toggle");
        await click(".chat-bubble-toggle", touch);
        await chatOpened();
        await evaluate(`void (window.qaOriginalChat = ${chat})`);
        const draft = "Nháp trước khi chuyển trang";
        if (seenGuide) {
          await wait(dom(".chat-bubble .connections-person") + "?.getClientRects().length");
          await click(".chat-bubble .connections-person");
          await click(".chat-bubble .connections-composer textarea");
          await page("Input.insertText", { text: draft });
        }

        const enter = touch ? ".mobile-compact-nav > button:nth-child(3)" : ".nav-learning";
        await click(enter, touch);
        const onLearningPage = dom(".learning-space-home-content") + "?.getClientRects().length > 0";
        await wait(onLearningPage, "Learning Space opens with chat still mounted");
        await delay(900); // Allow time for the first-visit guide's normal launch.
        await chatOpened();
        assert(await evaluate(`${chat} === window.qaOriginalChat && document.querySelectorAll(".chat-bubble").length === 1`),
          "Navigation must keep a single instance of the original chat");
        assert.equal(await evaluate(guideVisible), false, "The guide must leave chat controls accessible");
        if (seenGuide) assert.equal(await evaluate(`${composer}.value`), draft);

        await click(".chat-bubble-close", touch);
        await chatClosed();
        assert(await evaluate(onLearningPage), "Closing chat must keep the current Learning Space page");
        if (!seenGuide) await wait(guideVisible, "The deferred Learning Space guide starts after chat closes");

        const step = await evaluate(`${guide}?.dataset.guideStep`);
        await click(".chat-bubble-toggle", touch);
        await chatOpened();
        assert.equal(await evaluate(guideVisible), false, "Reopening chat hides the current guide step");
        if (seenGuide) assert.equal(await evaluate(`${composer}.value`), draft);

        if (touch) await click(".chat-bubble-close", true);
        else {
          await evaluate(dom(".chat-bubble-close") + ".focus()");
          await page("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
          await page("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
        }
        await chatClosed();
        if (!seenGuide) {
          await wait(guideVisible, "The active Learning Space guide resumes");
          assert.equal(await evaluate(`${guide}.dataset.guideStep`), step);
        }
      }
      console.log("Workspace chat survives navigation to Learning Space and closes on five viewports. The draft and guide step are retained.");
    }

    async function checkChatCloseDuringViewportChange() {
      for (const [width, height, touch] of [[1180, 820, false], [390, 780, true], [844, 390, true]]) {
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await open("/qa/chat", ".chat-bubble-toggle");
        await click(".chat-bubble-toggle", touch);
        await wait(dom(".connections-person") + "?.getClientRects().length");
        await click(".connections-person", touch);
        await click(".connections-composer textarea", touch);
        await page("Input.insertText", { text: "Nháp khi đóng chat" });
        const position = await evaluate(`(() => {
          Object.defineProperties(visualViewport, {
            height: { configurable: true, value: 210 },
            offsetTop: { configurable: true, value: 100 },
          });
          visualViewport.dispatchEvent(new Event("resize"));
          const button = ${dom(".chat-bubble-close")};
          const rect = button.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        })()`);
        const press = async () => touch
          ? page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [position] })
          : page("Input.dispatchMouseEvent", { type: "mousePressed", ...position, button: "left", buttons: 1, clickCount: 1 });
        assert(await evaluate(`document.querySelector(".chat-bubble-close").contains(document.elementFromPoint(${position.x}, ${position.y}))`));
        await evaluate(`document.addEventListener("click", event => {
          window.qaClickTargetedBackground = !event.target.closest(".chat-bubble-close");
        }, { capture: true, once: true })`);
        await press();
        await evaluate(`(() => {
          delete visualViewport.height;
          delete visualViewport.offsetTop;
          visualViewport.dispatchEvent(new Event("resize"));
        })()`);
        assert(await evaluate(`!document.querySelector(".chat-bubble-close").contains(document.elementFromPoint(${position.x}, ${position.y}))`),
          "The close button moved away from the pointer while it was pressed");
        if (touch) await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        else await page("Input.dispatchMouseEvent", { type: "mouseReleased", ...position, button: "left", buttons: 0, clickCount: 1 });
        await chatClosed();
        assert(await evaluate("!window.qaClickTargetedBackground"), "Closing chat never taps the page underneath");
        await click(".chat-bubble-toggle", touch);
        await chatOpened();
        assert.equal(await evaluate(dom(".connections-composer textarea") + ".value"), "Nháp khi đóng chat");
        const point = await evaluate(`(() => {
          const close = ${dom(".chat-bubble-close")};
          const { x, y, width, height } = close.getBoundingClientRect();
          const overlay = document.createElement("div");
          overlay.className = "topbar-popover";
          Object.assign(overlay.style, {
            top: (y - 8) + "px", left: (x - 8) + "px", right: "auto",
            inlineSize: (width + 16) + "px", blockSize: (height + 16) + "px",
            pointerEvents: "auto",
          });
          document.body.append(overlay);
          return { x: x + width / 2, y: y + height / 2 };
        })()`);
        assert(await evaluate(`document.querySelector(".chat-bubble-close").contains(document.elementFromPoint(${point.x}, ${point.y}))`),
          "The close button remains clickable where it overlaps a topbar popover");
        if (!touch) {
          await page("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
          const moved = { x: point.x - 72, y: point.y + 46 };
          await page("Input.dispatchMouseEvent", { type: "mouseMoved", ...moved, button: "left", buttons: 1 });
          await page("Input.dispatchMouseEvent", { type: "mouseReleased", ...moved, button: "left", buttons: 0, clickCount: 1 });
          await chatOpened();
        }
        await click(".chat-bubble-close", touch);
        await chatClosed();
      }
      console.log("Chat close survives a viewport shift during a press and a floating control overlap. Dragging away preserves the open panel and reopening preserves the draft.");
    }

    async function checkChatKeyboard() {
      for (const [width, height, visible, offset] of [[320, 568, 285, 0], [844, 390, 215, 16], [1180, 820, 360, 0]]) {
        await resize(width, height);
        await page("Emulation.setTouchEmulationEnabled", { enabled: width <= 480, maxTouchPoints: 1 });
        await open("/qa/chat", ".chat-bubble-toggle");
        await click(".chat-bubble-toggle");
        await wait(dom(".connections-person") + "?.getClientRects().length");
        await click(".connections-person");
        await wait(dom(".connections-composer textarea") + "?.getClientRects().length");
        await click(".connections-composer textarea");
        await page("Input.insertText", { text: "Bản nháp còn nguyên" });
        await evaluate("Object.defineProperties(visualViewport,{height:{configurable:true,value:" + visible +
          "},offsetTop:{configurable:true,value:" + offset + "}});visualViewport.dispatchEvent(new Event('resize'));");
        const bounds = await evaluate("[" + dom(".connections-composer") + ".getBoundingClientRect().bottom," +
          dom(".chat-bubble-panel") + ".getBoundingClientRect().bottom,visualViewport.height+visualViewport.offsetTop," +
          dom(".chat-bubble-panel") + ".getBoundingClientRect().top]");
        if (bounds[0] > bounds[2] || bounds[1] > bounds[2] || bounds[3] < offset - 1 || bounds[1] - bounds[3] < 100) {
          const viewport = await evaluate("(() => {const dock=document.querySelector('.chat-bubble'), style=getComputedStyle(dock); return [innerHeight,document.documentElement.clientHeight,visualViewport.scale,visualViewport.offsetTop,visualViewport.pageTop,style.bottom,style.getPropertyValue('--visible-bottom'),dock.getBoundingClientRect().bottom,scrollY];})()");
          assert.fail("Chat outside the simulated visual viewport " + width + "×" + height + " " + bounds + " " + viewport);
        }
        assert.equal(await evaluate(dom(".connections-composer textarea") + ".value"), "Bản nháp còn nguyên");
        const sendButton = await evaluate(`(() => {
          const button = ${dom(".connections-composer .primary-button")};
          const { x, y, width, height, bottom } = button.getBoundingClientRect();
          return { height, bottom, hit: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)) };
        })()`);
        assert(sendButton.hit && sendButton.height >= 44 && sendButton.bottom <= visible + offset);
        await click(".chat-bubble-close", width <= 480);
        await chatClosed();
        await click(".chat-bubble-toggle", width <= 480);
        await chatOpened();
        assert.equal(await evaluate(dom(".connections-composer textarea") + ".value"), "Bản nháp còn nguyên");
        await page("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await page("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await chatClosed();
        await click("#open-dialog");
        await wait(dom("dialog[open]") + "?.getClientRects().length");
        assert(await evaluate(dom("dialog[open]") + ".getBoundingClientRect().bottom") <= visible + offset);
        await click("#confirm-dialog");
      }
      console.log("Chat stays above the keyboard, keeps its draft and closes with the X button and Escape.");
    }

    async function checkFolderLibrary() {
      for (const [width, height] of [[1440, 850], [768, 820], [390, 740]]) {
        const touch = width < 480;
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        const row = '.workspace-library-box button[data-document-kind="html"]';
        await open("/?folders=all", row);
        const layout = await evaluate(`(() => {
          const panel = ${dom(".workspace-library-box")};
          return Boolean(panel?.querySelector(".folder-project-list") && panel.querySelector(".workspace-child-folders") &&
            panel.querySelector(".workspace-document-list"));
        })()`);
        assert(layout, "Folders, documents and projects share one panel");
        await checkWidth("My files root " + width);
        if (width !== 768) {
          await click(row, touch);
          await wait(`${dom(".document-reader-title h2")}?.getClientRects().length`, "document opens in manager", 8000);
          assert(await evaluate("location.search === '?folders=all'"));
          await click(".topbar .shell-back", touch);
          await wait(`${dom(row)}?.getClientRects().length`, "manager returns to list");
        }
        await click(".workspace-folder-header .manager-documents", touch);
        await wait(`${dom(".document-library-list button")}?.getClientRects().length`, "full library opens", 8000);
        assert.equal(await evaluate(`${dom(".document-browse-sort select")}.value`), "newest");
        await checkWidth("Full library " + width);
      }
      console.log("My files and All documents passed at 1440, 768 and 390px, including direct reading and return to the list.");
    }

    async function checkRoomMusic() {
      for (const [width, height] of [[1366, 768], [768, 1024], [390, 844], [844, 390], [320, 568]]) {
        const touch = width <= 480;
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await open("/qa/music-room", ".online-room-header h1");
        const result = await evaluate(`(() => {
          const top = document.querySelector(".topbar").getBoundingClientRect();
          const title = document.querySelector(".online-room-header h1").getBoundingClientRect();
          const roomActions = document.querySelector(".online-room-actions").getBoundingClientRect();
          const formerRoute = document.querySelector(".workspace-route-content");
          return { gap: title.top - top.bottom, right: roomActions.right, hidden: !formerRoute.getClientRects().length };
        })()`);
        assert(result.hidden && result.gap < 70 && result.right <= width + 1, JSON.stringify({ width, height, result }));
        const mute = ".online-room-player-local > button";
        const volume = dom(".online-room-player-local input");
        await click(mute, touch);
        assert(await evaluate(`${volume}.value === "0" && ${dom(mute)}.getAttribute("aria-pressed") === "true"`));
        await click(mute, touch);
        assert(await evaluate(`${volume}.value === "0.65"`));
        const frame = dom(".room-youtube-frame iframe");
        const mainColor = `getComputedStyle(${dom(".main-area")}).colorScheme`;
        const initialColor = await evaluate(mainColor);
        const initialTheme = await evaluate("document.documentElement.dataset.theme ?? null");
        const slot = dom(".room-youtube-slot.in-room");
        const ambient = ".online-room-player-local > button:last-child";
        await evaluate(`${slot}.scrollIntoView({ block: "center" }); void 0`);
        await wait("window.qaRoomPlayer?.playing", "room player starts");
        await evaluate(`window.qaRoomFrame = ${frame}; void 0`);
        const inlineAspect = `getComputedStyle(${slot}).aspectRatio`;
        assert.equal(await evaluate(inlineAspect), "16 / 9");
        const readScenePixels = async () => {
          const { data } = await page("Page.captureScreenshot", { format: "png" });
          return evaluate(`(async () => {
            const box = ${frame}.getBoundingClientRect();
            const image = new Image();
            image.src = "data:image/png;base64," + ${JSON.stringify(data)};
            await image.decode();
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            context.drawImage(image, 0, 0);
            const sample = (x, y) => Array.from(context.getImageData(Math.round(x), Math.round(y), 1, 1).data).slice(0, 3);
            return {
              video: sample(box.left + 8, box.top + box.height / 2),
              left: sample(box.left - 8, box.top + box.height / 2),
              right: sample(box.right + 8, box.top + box.height / 2),
              top: sample(box.left + box.width / 4, box.top - 8),
              bottom: sample(box.right - box.width / 4, box.bottom + 8),
              topLeft: sample(box.left - 12, box.top - 12),
              topRight: sample(box.right + 12, box.top - 12),
              bottomLeft: sample(box.left - 12, box.bottom + 12),
              bottomRight: sample(box.right + 12, box.bottom + 12),
              farLeft: sample(box.left - 38, box.top + box.height / 2),
              videoTop: sample(box.left + box.width / 4, box.top + 3),
              videoBottom: sample(box.right - box.width / 4, box.bottom - 3),
            };
          })()`);
        };
        if (width === 1366) {
          let letterboxed;
          for (let attempt = 0; attempt < 5; attempt++) {
            letterboxed = await readScenePixels();
            if (letterboxed.video[0] > letterboxed.video[2] + 60) break;
          }
          assert(letterboxed.video[0] > letterboxed.video[2] + 60 &&
            [...letterboxed.videoTop, ...letterboxed.videoBottom].every(value => value < 10),
            `the mock wide video starts with black bars: ${JSON.stringify(letterboxed)}`);
        }
        await click(ambient, touch);
        await wait(`${dom(ambient)}.getAttribute("aria-pressed") === "true" && ${mainColor} === "dark"`, "ambient enabled with a dark room");
        assert.equal(await evaluate(inlineAspect), "17 / 9");
        assert.equal(await evaluate("document.documentElement.dataset.theme ?? null"), initialTheme);
        await evaluate(`${slot}.scrollIntoView({ block: "center" }); void 0`);
        await wait(`!!${dom(".room-ambient-edges")}`, "ambient halo renders");
        if (width === 1366) {
          let warm;
          for (let attempt = 0; attempt < 5; attempt++) {
            warm = await readScenePixels();
            if (warm.video[0] > warm.video[2] + 60) break;
          }
          assert(warm.video[0] > warm.video[2] + 60, JSON.stringify(warm));
          await evaluate(`${frame}.contentWindow.postMessage("blue", "https://www.youtube.com"); void 0`);
          let cool;
          for (let attempt = 0; attempt < 5; attempt++) {
            cool = await readScenePixels();
            if (cool.video[2] > cool.video[0] + 60) break;
          }
          assert(cool.video[2] > cool.video[0] + 60, JSON.stringify(cool));
          assert(warm.videoTop[0] > warm.videoTop[2] + 60 && warm.videoBottom[2] > warm.videoBottom[0] + 60,
            `the wide scene reaches the top and bottom of the player: ${JSON.stringify(warm)}`);
          for (const edge of ["left", "top", "topLeft", "bottomLeft", "farLeft"]) {
            assert(warm[edge][0] - cool[edge][0] > 7 && cool[edge][2] - warm[edge][2] > 7,
              JSON.stringify({ edge, warm, cool }));
          }
          for (const edge of ["right", "bottom", "topRight", "bottomRight"]) {
            assert(cool[edge][0] - warm[edge][0] > 7 && warm[edge][2] - cool[edge][2] > 7,
              JSON.stringify({ edge, warm, cool }));
          }
        }
        await click(ambient, touch);
        assert(await evaluate(`!${dom(".room-ambient-edges")}`));
        assert.equal(await evaluate(inlineAspect), "16 / 9");
        assert.equal(await evaluate(mainColor), initialColor);
        assert(await evaluate(`!document.querySelector('.room-youtube-float.is-docked')`));

        if (width === 1366 || width === 390) {
          await evaluate(`${slot}.scrollIntoView({ block: "center" }); void 0`);
          await wait("window.qaRoomPlayer.playing", "inline room video plays before scrolling");
          const pauseCount = await evaluate("window.qaRoomPlayer.pauses");
          await evaluate(`(() => {
            const main = document.querySelector(".main-area");
            const slot = document.querySelector(".room-youtube-slot.in-room").getBoundingClientRect();
            main.scrollTop += slot.top - main.getBoundingClientRect().top + 28;
          })()`);
          await wait(`!!${dom('.room-youtube-float[data-clip="true"]')}`, "partly clipped room video");
          assert(await evaluate(`window.qaRoomPlayer.playing && window.qaRoomPlayer.pauses === ${pauseCount} && window.qaRoomFrame === ${frame}`));

          await evaluate(`${dom(".main-area")}.scrollTop = ${dom(".main-area")}.scrollHeight; void 0`);
          await wait(`!window.qaRoomPlayer.playing && !!${dom(".room-youtube-float[hidden]")}`, "offscreen room video pauses");
          await evaluate(`${dom(".main-area")}.scrollTop = 0; void 0`);
          await click(".shell-back", touch);
          const island = ".room-island .music-island-open";
          await wait(`${dom(island)}?.getAttribute("aria-expanded") === "true" && !!${dom(".room-youtube-float.on-island:not([hidden])")} && window.qaRoomPlayer.playing`, "room opens its video inside the Island");
          assert(await evaluate(`window.qaRoomFrame === ${frame}`));
          await click(island, touch);
          await wait(`!window.qaRoomPlayer.playing && !!${dom(".room-youtube-float[hidden]")}`, "collapsing the Island pauses playback");
          await click(island, touch);
          await wait("window.qaRoomPlayer.playing", "opening the Island resumes playback");
          assert(await evaluate(`window.qaRoomFrame === ${frame} && !${dom(".room-youtube-float.is-docked")}`));

          await evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); document.dispatchEvent(new Event("visibilitychange")); void 0`);
          await wait("!window.qaRoomPlayer.playing", "switching browser tabs pauses the room");
          await evaluate(`delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")); void 0`);
          await wait("window.qaRoomPlayer.playing", "returning to the tab restores playback");
        }
        assert(await evaluate(`!document.querySelector('.online-room-stop-listening')`));
      }
      console.log("Music room passed on five viewports. The wider ambient frame removes the mock letterbox, and all four edges and corners follow its changing colors. Video stays in the room or expanded Island. Collapse, full clipping and browser-tab hiding pause the same iframe.");
    }

    async function checkMusicIsland() {
      const wave = dom('.music-island [data-playing="true"]');
      const frame = dom(".music-youtube-frame iframe");
      for (const [width, height] of [[1160, 770], [390, 780]]) {
        const touch = width < 480;
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        const play = '.music-playlist button:is([aria-label="Phát Piano QA"],[aria-label="Tiếp tục Piano QA"])';
        await open("/?learn=music&qa-music=1", play);
        await click(play, touch);
        await wait(`window.qaMusicPlayer.playing && !!${wave}`, "YouTube is playing on " + width);
        await evaluate(`window.qaMusicFrame = ${frame}; window.qaMusicPlayer.time = 72`);
        const minimize = '.music-youtube-surface button[aria-label="Thu nhỏ video YouTube"]';
        if (!await evaluate(`${dom(minimize)}?.getClientRects().length`)) {
          await evaluate(`${dom(".music-youtube-slot")}?.scrollIntoView({ block: 'center' })`);
        }
        await wait(`${dom(minimize)}?.getClientRects().length`, "inline video is visible");
        await click(minimize, touch);
        const collapsed = `!!${dom('.music-youtube-surface[hidden]')} && !${frame}.getClientRects().length`;
        await wait(collapsed, "video is hidden after minimize");
        const home = touch ? ".mobile-compact-nav button:first-child" : ".workspace-nav-row > button:first-child";
        await click(home, touch);
        await wait(`${dom(".home-heading")}?.getClientRects().length`, "Workspace opens without the music page");
        assert(await evaluate(`${collapsed} && window.qaMusicFrame === ${frame} && window.qaMusicPlayer.playing && window.qaMusicPlayer.time === 72 && ${wave} && !${dom(".music-island-details")}`));
        await click(".music-island-open", touch);
        await wait(`${dom(".music-island.expanded")}?.getAnimations().every(animation => animation.playState !== 'running')`, "music controls finish opening");
        assert(await evaluate(`(() => {
          const island = ${dom(".music-island.expanded")};
          const title = island.querySelector(".music-title");
          const glass = getComputedStyle(island, "::before");
          const rect = island.getBoundingClientRect();
          return getComputedStyle(title).opacity === "1" && getComputedStyle(island).backgroundColor === "rgba(0, 0, 0, 0)" &&
            glass.backdropFilter.includes("blur(7px)") && rect.left >= 0 && rect.right <= innerWidth;
        })()`));
        await click(".music-island-menu summary", touch);
        await wait(`!!${dom(".music-island-menu[open]")}`, "music options open");
        await click(".music-island-menu summary", touch);
        await click('.music-island-details button[aria-label="Tạm dừng"]', touch);
        await wait(`!window.qaMusicPlayer.playing && !${wave}`, "pause from Dynamic Island");
      }
      console.log("YouTube test player keeps its time and playback with only Dynamic Island visible on Workspace at desktop and phone sizes.");

      await resize(1160, 770, false);
      await page("Emulation.setTouchEmulationEnabled", { enabled: false });
      const local = '.music-playlist button[aria-label="Phát Âm thanh QA"]';
      await open("/?learn=music&qa-music=local", local);
      await click(local, false);
      await wait(`!!${wave}`, "native audio is playing");
      await click(".workspace-nav-row > button:first-child", false);
      await wait(`${dom(".home-heading")}?.getClientRects().length`, "Workspace opens while local audio plays");
      await click(".music-island-open", false);
      const timeline = dom('.music-island-details input[aria-label="Vị trí phát"]');
      await wait(`Number(${timeline}?.value) >= 1`, "native audio continues after navigation");
      const previousTime = await evaluate(`Number(${timeline}.value)`);
      await evaluate(`(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      })()`);
      await wait(`Number(${timeline}?.value) > ${previousTime} + .25`, "native audio advances after a simulated background event");
      await evaluate(`(() => {
        delete document.visibilityState;
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      })()`);
      await open("/?learn=music&qa-music=local", '.music-playlist button[aria-label="Tiếp tục Âm thanh QA"]');
      assert(await evaluate(`!${wave}`));
      await click('.music-playlist button[aria-label="Tiếp tục Âm thanh QA"]', false);
      await wait(`!!${wave} && Number(${dom(".music-player-card .music-progress input")}?.value) >= 1`, "native audio resumes from the checkpoint");
      console.log("Native audio advances after leaving Music and resumes from its checkpoint after a reload.");
    }

    async function checkLearningNavigation() {
      const main = dom(".main-area");
      const back = dom(".topbar .shell-back");
      const assertTop = async label => {
        await delay(240);
        const state = await evaluate(`(() => {
          const main = ${main}, button = ${back};
          if (!button) return { top: main.scrollTop, back: false };
          const box = button.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return { top: main.scrollTop, back: box.top >= 0 && button.contains(hit) };
        })()`);
        assert(state.top <= 1 && state.back, `${label}: ${JSON.stringify(state)}`);
      };
      const viewports = [
        [1100, 540, ["quiz", "flashcards", "exams", "lab", "tools", "plan", "progress", "music", "connections", "classrooms", "rooms"]],
        [390, 660, ["quiz", "lab", "tools"]],
      ];
      for (const [width, height, tools] of viewports) {
        const touch = width <= 480;
        await resize(width, height, touch);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await open("/", ".home-heading");
        const enter = touch ? ".mobile-compact-nav > button:nth-child(3)" : ".nav-learning";
        await click(enter, touch);
        await wait(dom(".learning-space-heading h1") + "?.getClientRects().length");
        await assertTop(`Learning Hub at ${width}px`);
        await evaluate(`${main}.scrollTop = 160`);
        assert(await evaluate(`${main}.scrollTop > 60`), "Learning Hub remains scrollable");
        await click(enter, touch);
        await assertTop(`Reopening Learning Hub at ${width}px`);
        for (const tool of tools) {
          await click(`.learning-space-home-content [data-guide-tab="${tool}"]`, touch);
          await wait(dom(`[data-learning-tool="${tool}"]:not([hidden])`) + "?.getClientRects().length", tool);
          await assertTop(`${tool} at ${width}px`);
          await click(".topbar .shell-back", touch);
          await wait(dom(".learning-space-heading h1") + "?.getClientRects().length");
          await assertTop(`Back from ${tool} at ${width}px`);
        }
        await click('.learning-space-home-content [data-guide-tab="shared"]', touch);
        await wait(dom(".shared-learning") + "?.getClientRects().length");
        await assertTop(`Shared with me at ${width}px`);
      }

      await resize(1100, 540, false);
      await page("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
      const scrollbar = theme => evaluate(`(() => {
        document.documentElement.dataset.theme = '${theme}';
        const main = ${main};
        return {
          thumb: getComputedStyle(main, '::-webkit-scrollbar-thumb').backgroundColor,
          sizing: getComputedStyle(main).scrollbarWidth,
          width: getComputedStyle(main, '::-webkit-scrollbar').width,
          arrow: getComputedStyle(main, '::-webkit-scrollbar-button').display,
        };
      })()`);
      const sunset = await scrollbar("sunset"), ocean = await scrollbar("ocean");
      assert(sunset.thumb !== ocean.thumb, "Scrollbar thumb follows the theme");
      assert.equal(ocean.sizing, "auto", "Desktop uses the custom scrollbar dimensions");
      assert.equal(ocean.width, "6px");
      assert.equal(ocean.arrow, "none");
      console.log("Learning Hub entry and tool back buttons stay visible on desktop and phone. Scrollbar changes with the theme.");
    }

    async function checkReaders() {
      const openFile = async (kind, ready, touch) => {
        const row = ".document-library-list button[data-document-kind=" + kind + "]";
        await open("/?folders=library", row);
        await click(row, touch);
        await wait(dom(ready) + "?.getClientRects().length", kind + " reader is ready", 8000);
      };
      const readerFits = async (selector, label) => {
        const check = (body) => {
          const reader = body.closest(".document-reader, .shared-document-reader");
          const bounds = body.getBoundingClientRect(), frame = reader.getBoundingClientRect();
          const nav = document.querySelector(".mobile-compact-nav")?.getBoundingClientRect();
          return reader.scrollWidth <= reader.clientWidth + 1 && bounds.height >= 85 && frame.top >= 0
            && frame.bottom <= (nav?.height ? nav.top : innerHeight) + 1 && frame.left >= 0 && frame.right <= innerWidth;
        };
        try { await wait("(" + check + ")(" + dom(selector) + ")", label); }
        catch (error) {
          const dimensions = body => {
            const nodes = [body, body.closest(".document-reader, .shared-document-reader"), ...[".document-reader-bar",".document-reader-identity",".document-reader-controls",".document-pdf-zoom-control",".document-reader-footer",".document-pager",".document-reader-pdf",".document-tool-workspace",".document-reader-annotation"].map(name => document.querySelector(name)), body.closest("[data-reader-fitted]"), document.querySelector(".main-area"), document.querySelector(".topbar"), document.querySelector(".mobile-compact-nav")];
            return nodes.map(node => {
              if (!node) return null;
              const box = node.getBoundingClientRect(), style = getComputedStyle(node);
              return [node.className, box.left, box.top, box.right, box.bottom, node.scrollWidth, node.clientWidth, style.getPropertyValue("--reader-available-height"), style.paddingBottom];
            });
          };
          const measured = await evaluate("(" + dimensions + ")(" + dom(selector) + ")");
          throw new Error(label + ": " + JSON.stringify(measured), { cause: error });
        }
      };

      for (const [width, height] of [[320, 340], [390, 844], [820, 390]]) {
        const touch = width <= 480;
        await resize(width, height, touch, width === 390 ? 3 : 1);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await openFile("pdf", ".pdf-page-shell[data-fit]", touch);
        await readerFits(".document-pdf-body", "PDF reading area at " + width);
        const toggle = await click(".reader-more-toggle", touch);
        if (touch) assert(toggle.width >= 44 && toggle.height >= 44);
        const menuFits = (panel) => {
          const menu = panel.getBoundingClientRect(), frame = panel.closest(".document-reader").getBoundingClientRect();
          return menu.height >= 50 && menu.top >= frame.top && menu.bottom <= frame.bottom && menu.right <= frame.right;
        };
        await wait("(" + menuFits + ")(" + dom(".reader-more-panel") + ")", "PDF menu stays in the reader at " + width);
        await page("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await page("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await wait("!" + dom(".reader-more-panel"));
        await click(".document-reader-footer button:last-of-type", touch);
        await wait(dom(".document-reader-footer") + ".textContent.includes('2 / 2')");
        await checkWidth("PDF Workspace at " + width);
      }

      await resize(960, 650, false);
      const pdfBody = ".document-pdf-body";
      const pageShell = number => `[data-pdf-page="${number}"]`;
      const showsPage = (number, count) => dom(".document-reader-footer") + `?.textContent.includes('${number} / ${count}')`;
      const renderedPdf = number => `${dom(pageShell(number) + " canvas:not(.pdf-annotation-canvas)")}?.width > 300`;
      await open("/qa/pdf?many-pages=1", pageShell(18));
      await wait(renderedPdf(1), "PDF first page renders");
      await wait(`${dom(pageShell(2))}.clientWidth > ${dom(pageShell(1))}.clientWidth`, "Mixed page sizes are fitted");
      const bodyPoint = await evaluate(`(() => {
        const body = ${dom(pdfBody)}, next = ${dom(pageShell(2))};
        body.scrollTop = next.offsetTop - Math.min(110, body.clientHeight / 3);
        const box = body.getBoundingClientRect();
        return { x: box.left + body.clientWidth / 2, y: box.top + body.clientHeight / 2 };
      })()`);
      assert(await evaluate(`(() => {
        const box = ${dom(pdfBody)}.getBoundingClientRect();
        const one = ${dom(pageShell(1))}.getBoundingClientRect(), two = ${dom(pageShell(2))}.getBoundingClientRect();
        return one.bottom > box.top && one.bottom < two.top && two.top < box.bottom;
      })()`), "The PDF shows the end of page one and the start of page two together");
      await page("Input.dispatchMouseEvent", { type: "mouseWheel", ...bodyPoint, deltaX: 0, deltaY: 180 });
      await wait(showsPage(2, 18), "Native wheel scrolling changes the PDF page counter");
      await wait(renderedPdf(2), "The second PDF canvas is ready");
      await click(".document-draw-toggle");
      const overlay = pageShell(2) + " .pdf-annotation-canvas";
      const mark = await evaluate(`(() => {
        const screen = ${dom(pdfBody)}.getBoundingClientRect();
        const rect = ${dom(overlay)}.getBoundingClientRect();
        const x = rect.left + rect.width * .4, y = Math.max(rect.top, screen.top) + 40;
        return { x, y, u: (x + 20 - rect.left) / rect.width, v: (y - rect.top) / rect.height };
      })()`);
      const point = { x: mark.x, y: mark.y };
      await page("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
      await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x + 40, y: point.y, button: "left", buttons: 1 });
      await page("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x + 40, y: point.y, button: "left", buttons: 0, clickCount: 1 });
      const markVisible = `(() => {
        const canvas = ${dom(overlay)};
        return canvas?.getContext("2d").getImageData(Math.floor(canvas.width * ${mark.u}), Math.floor(canvas.height * ${mark.v}), 1, 1).data[3] > 0;
      })()`;
      await wait(markVisible, "The annotation appears on the second page");
      await click(".document-draw-toggle");
      await evaluate(`${dom(pdfBody)}.scrollTop = ${dom(pageShell(18))}.offsetTop`);
      await wait(showsPage(18, 18), "The last PDF page becomes active");
      await wait(renderedPdf(18), "A distant page renders when reached");
      assert(await evaluate("!" + dom(pageShell(1) + " canvas")), "The first canvas is released when far from view");
      await evaluate(`${dom(pdfBody)}.scrollTop = ${dom(pageShell(2))}.offsetTop`);
      await wait(showsPage(2, 18));
      await wait(markVisible, "Page two keeps its annotation after scrolling away and back");
      const readingPosition = () => evaluate(`(() => {
        const body = ${dom(pdfBody)}.getBoundingClientRect(), sheet = ${dom(pageShell(2))}.getBoundingClientRect();
        return (body.top + body.height / 2 - sheet.top) / sheet.height;
      })()`);
      const position = await readingPosition();
      await click(".document-pdf-zoom-control button:last-child");
      await wait(showsPage(2, 18));
      assert(Math.abs(await readingPosition() - position) < .02, "PDF zoom keeps the reading position within page two");
      await click(".document-reader-footer button:first-of-type");
      await wait(showsPage(1, 18));

      await resize(390, 780, true);
      await page("Emulation.setUserAgentOverride", { userAgent: appleProfiles.iphone.userAgent, platform: appleProfiles.iphone.platform });
      await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
      await open("/qa/pdf", ".pdf-page-shell[data-fit]");
      await evaluate(dom(".document-viewer") + ".requestFullscreen = async () => { window.qaNativeReaderCalls = (window.qaNativeReaderCalls || 0) + 1; }");
      await click(".document-fullscreen-toggle", true);
      await wait(dom(".document-reader.is-fullscreen") + "?.getClientRects().length");
      await click(".document-fullscreen-toggle", true);
      await wait("!" + dom(".document-reader.is-fullscreen"));
      await click(".document-fullscreen-toggle", true);
      await wait(dom(".document-reader.is-fullscreen") + "?.getClientRects().length");
      assert.equal(await evaluate("getComputedStyle(" + dom(".document-pdf-body") + ").touchAction"), "auto");
      const pdfBounds = await evaluate("(() => {const b=" + dom(".document-pdf-body") + ".getBoundingClientRect();return [b.left + b.width/2,b.top + b.height*.7];})()");
      const [x, y] = pdfBounds;
      for (let step = 0; step < 2; step++) await click(".document-reader-controls .document-pdf-zoom-control button:last-child", true);
      await wait(dom(".document-pdf-body") + ".scrollHeight > " + dom(".document-pdf-body") + ".clientHeight + 32");
      await evaluate(dom(".document-pdf-body") + ".scrollTop = 0");
      await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (const distance of [40, 85, 135]) await page("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - distance }] });
      await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await wait(dom(".document-pdf-body") + ".scrollTop > 20", "fullscreen read-only PDF scrolls by touch");
      assert(await evaluate('!!document.querySelector(".document-reader[data-fullscreen-fallback]") && !window.qaNativeReaderCalls'));
      assert.equal(await evaluate('getComputedStyle(document.documentElement).overscrollBehaviorY'), "none");
      const boundaryChecks = () => {
        const reader = document.querySelector(".document-reader"), body = reader.querySelector(".document-pdf-body");
        const move = (start, end, touches = 1) => {
          const fire = (type, y, count) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, "touches", { value: Array.from({ length: count }, () => ({ clientX: 120, clientY: y })) });
            return body.dispatchEvent(event);
          };
          fire("touchstart", start, touches);
          const allowed = fire("touchmove", end, touches);
          fire("touchend", end, 0);
          return allowed;
        };
        body.scrollTop = 45;
        const within = move(120, 155);
        body.scrollTop = 0;
        const topEdge = move(120, 155);
        const pinch = move(120, 155, 2);
        body.scrollTop = body.scrollHeight;
        const bottomEdge = move(155, 120);
        return { within, topEdge, bottomEdge, pinch };
      };
      assert.deepEqual(await evaluate("(" + boundaryChecks + ")()"), { within: true, topEdge: false, bottomEdge: false, pinch: true });
      await page("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await page("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await wait("!" + dom(".document-reader.is-fullscreen"));
      assert.equal(await evaluate('getComputedStyle(document.documentElement).overflowY'), "visible");

      const swipeFrame = async (selector, distance) => {
        const [x, y] = await evaluate(`(() => {
          const box = ${dom(selector)}.getBoundingClientRect();
          return [box.left + box.width / 2, box.top + box.height / 2];
        })()`);
        await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        for (const fraction of [.25, .5, .75, 1]) {
          await delay(35);
          await page("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + distance * fraction }] });
        }
        await delay(90);
        await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      const assertFrameScroll = async (selector, overlay) => {
        const { frameTree } = await page("Page.getFrameTree");
        const child = frameTree.childFrames?.find(tree => tree.frame.url === "about:srcdoc");
        assert(child, "Reader is in a srcdoc frame");
        const { executionContextId } = await page("Page.createIsolatedWorld", { frameId: child.frame.id, worldName: "reader QA" });
        const frame = async expression => {
          const result = await page("Runtime.evaluate", { expression, contextId: executionContextId, returnByValue: true });
          assert(!result.exceptionDetails, result.exceptionDetails?.text);
          return result.result.value;
        };
        assert.equal(await evaluate(dom(selector) + ".getAttribute('sandbox')"), "allow-scripts");
        assert.deepEqual(await frame("[getComputedStyle(document.documentElement).overscrollBehaviorY, getComputedStyle(document.body).overscrollBehaviorY]"), ["none", "none"]);
        assert(await frame("document.scrollingElement.scrollHeight > innerHeight + 200"));
        const location = await evaluate("location.href");
        await swipeFrame(selector, -130);
        assert(await frame("scrollY > 25"), "A vertical swipe reads down inside the frame");
        await swipeFrame(selector, 150);
        assert(await frame("scrollY < 5"), "A vertical swipe returns to the start");
        await swipeFrame(selector, 85);
        assert.equal(await evaluate("location.href"), location);
        assert(await evaluate("!!" + dom(overlay)), "Pulling past the top keeps the reader expanded");
      };

      await openFile("html", ".html-document-viewer iframe", true);
      await click(".document-fullscreen-toggle", true);
      await wait("!!" + dom(".document-reader[data-fullscreen-fallback]"));
      await assertFrameScroll(".html-document-viewer iframe", ".document-reader[data-fullscreen-fallback]");
      await click(".document-fullscreen-toggle", true);
      await wait("!" + dom(".document-reader.is-fullscreen"));

      await page("Emulation.setUserAgentOverride", { userAgent: appleProfiles.ipad.userAgent, platform: appleProfiles.ipad.platform });
      await resize(844, 390, true);
      await open("/qa/reader-lab", ".lab-player iframe");
      await evaluate(dom(".lab-player") + ".requestFullscreen = async () => { window.qaNativeLabCalls = 1; }");
      await click('.lab-player-toolbar button[aria-label="Toàn màn hình"]', true);
      await wait("!!" + dom(".lab-player-fullscreen"));
      assert.equal(await evaluate("!!window.qaNativeLabCalls"), false);
      await assertFrameScroll(".lab-player iframe", ".lab-player-fullscreen");
      await click('.lab-player-toolbar button[aria-label="Thoát toàn màn hình"]', true);
      await wait("!" + dom(".lab-player-fullscreen"));

      await page("Emulation.setUserAgentOverride", { userAgent: "" });
      await resize(820, 480, false);
      await page("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
      await openFile("docx", ".docx-page-control button:last-child:not(:disabled)", false);
      await click(".docx-page-control button:last-child");
      await wait(dom(".docx-page-control span") + ".textContent.includes('2 / 3')");
      await resize(390, 680, true);
      await readerFits(".docx-document-viewport", "DOCX after resize");
      await wait(dom(".docx-page-control span") + ".textContent.includes('2 / 3')", "Word keeps the current page on resize");
      assert(await evaluate(dom(".docx-document-viewport") + ".scrollTop > 80"));

      await resize(360, 450, true);
      await openFile("xlsx", ".office-sheet-tabs button:last-child", true);
      await readerFits(".office-html", "XLSX reading area");
      await click(".office-sheet-tabs button:last-child", true);
      await wait(dom(".office-html") + ".textContent.includes('Sheet Two')");
      const sheetsStayVisible = () => {
        const table = document.querySelector(".office-html"), tabs = document.querySelector(".office-sheet-tabs");
        const before = tabs.getBoundingClientRect();
        table.scrollLeft = 90; table.scrollTop = 80;
        const after = tabs.getBoundingClientRect();
        return table.scrollLeft > 0 && table.scrollTop > 0 && before.top === after.top && before.left === after.left;
      };
      assert(await evaluate("(" + sheetsStayVisible + ")()"), "XLSX tabs stay visible while scrolling the sheet");
      await resize(740, 390, false);
      await wait(dom(".office-sheet-tabs button:last-child") + ".getAttribute('aria-pressed') === 'true'");
      await readerFits(".office-html", "XLSX after rotation");

      await resize(360, 430, true);
      await open("/?view=shared#share=" + token, ".shared-document-reader pre");
      await readerFits(".shared-document-reader pre", "Shared text document on a short phone");
      await click(".shared-document-reader .reader-more-toggle", true);
      await wait(dom(".shared-document-reader .reader-more-panel button:last-of-type") + "?.getClientRects().length", "Shared file keeps reload and sign-in actions reachable");
      const sharedHtmlFrame = '.shared-document-reader .document-reader[data-document-kind="html"] iframe';
      await open("/?view=shared#share=" + htmlShareToken, sharedHtmlFrame);
      await readerFits(sharedHtmlFrame, "Shared HTML reader on a short phone");
      assert(await evaluate(`${dom(".shared-document-reader .html-document-viewer [role='status']")}.textContent.includes('Đang xem bản HTML gốc')`));
      assert(await evaluate("!" + dom(".shared-document-reader .html-progress-info")));
      assert(await evaluate(`document.querySelector('.shared-document-reader .reader-primary-action')?.textContent.includes('Tải xuống')`));
      assert(await evaluate(`!document.querySelector('.workspace-share-view input[type="file"]')`));
      assert.equal(await evaluate(`${dom(sharedHtmlFrame)}.getAttribute("sandbox")`), "allow-scripts");
      assert.equal(await evaluate(`${dom(sharedHtmlFrame)}.contentDocument === null`), true);
      const { frameTree } = await page("Page.getFrameTree");
      const child = frameTree.childFrames?.find(tree => tree.frame.url === "about:srcdoc");
      assert(child, "Shared HTML loads in a srcdoc frame");
      const { executionContextId } = await page("Page.createIsolatedWorld", { frameId: child.frame.id, worldName: "shared HTML QA" });
      const interactive = await page("Runtime.evaluate", {
        contextId: executionContextId, returnByValue: true,
        expression: `(() => {
          const heading = document.querySelector("h1")?.textContent;
          const tab = document.querySelector("#energy");
          const initiallyHidden = tab.hidden;
          document.querySelector("#show-energy").click();
          return { heading, initiallyHidden, toggled: !tab.hidden, origin: self.origin };
        })()`,
      });
      assert(!interactive.exceptionDetails, interactive.exceptionDetails?.text);
      assert.deepEqual(interactive.result.value, { heading: "Sổ tay công thức", initiallyHidden: true, toggled: true, origin: "null" });
      await resize(1000, 840, false);
      await page("Emulation.setTouchEmulationEnabled", { enabled: false });
      const folder = ".workspace-child-folders button";
      await open("/?folders=all", folder);
      await click(folder);
      const picker = '.workspace-folder-area input[aria-label="Thêm tài liệu"]';
      await wait("!!" + dom(picker));
      await evaluate(`(() => {
        const input = ${dom(picker)};
        const selected = new DataTransfer();
        selected.items.add(new File([${JSON.stringify(htmlSharePreview)}], "vatly11.html", { type: "text/html" }));
        input.files = selected.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      const uploadedHtml = '.workspace-file-open:has(strong[title="vatly11.html"])';
      await wait("!!" + dom(uploadedHtml), "HTML added to its Workspace folder");
      await click(uploadedHtml);
      const workspaceFrame = ".workspace-file-preview .html-document-viewer iframe";
      await wait("!!" + dom(workspaceFrame), "HTML opens from its Workspace folder");
      assert(await evaluate(`${dom(workspaceFrame)}.srcdoc.includes('Sổ tay công thức')`));
      assert(await evaluate(`${dom(workspaceFrame)}.getAttribute('sandbox') === 'allow-scripts'`));

      const sharedRoute = "/?view=shared#share=" + readerShareToken;
      const sharedItems = ".workspace-shared-items button";
      const android = { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A.231005.007; wv) AppleWebKit/537.36 Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android]", platform: "Linux armv8l" };
      const controlsFit = () => {
        const bar = document.querySelector(".document-reader-bar");
        const { left, right } = bar.getBoundingClientRect();
        return [...bar.querySelectorAll("button")].filter(button => button.getClientRects().length).every(button => {
          const box = button.getBoundingClientRect();
          return box.left >= left && box.right <= right + 1 && box.left >= 0 && box.right <= innerWidth + 1;
        });
      };
      for (const [profile, width] of [[android, 320], [appleProfiles.iphone, 390]]) {
        await page("Emulation.setUserAgentOverride", { userAgent: profile.userAgent, platform: profile.platform });
        await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
        await resize(width, 780, true);
        await open(sharedRoute, sharedItems);
        await click(sharedItems, true);
        await wait("!!" + dom(".pdf-page-shell[data-fit]"), "PDF shared inside a folder");
        await readerFits(".document-pdf-body", "Shared PDF at " + width);
        assert(await evaluate("(" + controlsFit + ")()"), "All PDF toolbar buttons fit");
        await wait(`${dom(".document-pdf-body")}.scrollWidth <= ${dom(".document-pdf-body")}.clientWidth + 1`,
          "Fit PDF does not scroll horizontally");
        await evaluate(`(() => {
          const body = ${dom(pdfBody)};
          body.scrollTop = ${dom(pageShell(2))}.offsetTop - Math.min(100, body.clientHeight / 4);
        })()`);
        await swipeFrame(pdfBody, -115);
        await wait(showsPage(2, 2), "Finger scrolling reaches the next shared PDF page");
        await click(".document-reader-footer button:first-of-type", true);
        await wait(showsPage(1, 2));
        await click(".document-fullscreen-toggle", true);
        await wait("!!" + dom(".document-reader[data-fullscreen-fallback]"), "Shared PDF expands inside the webview");
        await click(".document-reader-footer button:last-of-type", true);
        await wait(dom(".document-reader-footer") + ".textContent.includes('2 / 2')");
        await click(".document-fullscreen-toggle", true);
        await wait("!" + dom(".document-reader.is-fullscreen"));
        assert(await evaluate(dom(".document-reader-footer") + ".textContent.includes('2 / 2')"));

        await open(sharedRoute, sharedItems);
        await click(".workspace-shared-items li:last-child button", true);
        await wait(dom(".docx-page-control button:last-child") + "?.disabled === false", "Shared DOCX has loaded");
        await readerFits(".docx-document-viewport", "Shared DOCX at " + width);
        await click(".document-fullscreen-toggle", true);
        await wait("!!" + dom(".document-reader[data-fullscreen-fallback]"), "DOCX expands inside the webview");
        const viewportSelector = ".docx-document-viewport";
        const paperSelector = ".docx-scaled-paper";
        await wait(`(() => {
          const viewport = ${dom(viewportSelector)};
          const style = getComputedStyle(viewport);
          const width = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return Math.abs(width - ${dom(paperSelector)}.getBoundingClientRect().width) < 1;
        })()`, "DOCX fit width has settled after expanding");
        const layout = await evaluate(`(() => {
          const viewport = ${dom(viewportSelector)};
          viewport.scrollTop = 60;
          const box = viewport.getBoundingClientRect();
          return { x: Math.round((box.left + box.right) / 2), y: Math.round(box.top + 155) };
        })()`);
        const metrics = () => evaluate(`(() => {
          const viewport = ${dom(viewportSelector)};
          const paper = ${dom(paperSelector)};
          const box = paper.getBoundingClientRect();
          const zoom = box.width / paper.querySelector("iframe").offsetWidth;
          return { zoom, paperY: (${layout.y} - box.top) / zoom, scroll: viewport.scrollTop,
            pageZoom: visualViewport.scale, overflow: viewport.scrollWidth - viewport.clientWidth };
        })()`);
        const pinch = async (start, end) => {
          const points = distance => [-distance, distance].map((offset, id) => ({ x: layout.x + offset, y: layout.y, id }));
          await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(start) });
          for (const fraction of [.35, .7, 1]) {
            await page("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(start + (end - start) * fraction) });
          }
          await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        };
        const initial = await metrics();
        assert(initial.overflow <= 1, "Fit DOCX does not overflow horizontally");
        await pinch(35, 80);
        const enlarged = await metrics();
        assert(enlarged.zoom > initial.zoom * 1.6 && enlarged.overflow > 30, "Two fingers enlarge the DOCX, " + JSON.stringify({ initial, enlarged }));
        assert(Math.abs(initial.paperY - enlarged.paperY) < 15, "The document stays anchored at the pinch center " + JSON.stringify({ initial, enlarged }));
        assert.equal(enlarged.pageZoom, initial.pageZoom);
        await pinch(80, 50);
        const reduced = await metrics();
        assert(reduced.zoom < enlarged.zoom * .85, "Pinch inward reduces the DOCX");
        await swipeFrame(viewportSelector, -90);
        assert((await metrics()).scroll > reduced.scroll + 10, "One-finger swiping still scrolls the DOCX");
        await click(".docx-fit-width", true);
        assert((await metrics()).overflow <= 1);
        await click(".document-fullscreen-toggle", true);
        await wait("!" + dom(".document-reader.is-fullscreen"));
      }
      console.log("Continuous PDF scrolling, viewport-sized rendering, annotations, shared and Workspace HTML, and DOCX pinch zoom passed.");
    }

    async function checkAuthoring() {
      const setKeyboard = async (visible) => {
        const resizeVisualViewport = (opened) => {
          const viewport = window.visualViewport;
          if (opened) Object.defineProperties(viewport, { height: { configurable: true, value: 190 }, offsetTop: { configurable: true, value: 12 } });
          else { delete viewport.height; delete viewport.offsetTop; }
          viewport.dispatchEvent(new Event("resize"));
        };
        await evaluate("(" + resizeVisualViewport + ")(" + visible + ")");
      };
      const fill = async (selector, value) => {
        await evaluate(dom(selector) + ".focus()");
        await wait("document.activeElement === " + dom(selector));
        await page("Input.insertText", { text: value });
        await wait(dom(selector) + ".value === " + JSON.stringify(value));
      };
      const tracks = selector => "getComputedStyle(" + dom(selector) + ").gridTemplateColumns.trim().split(/\\s+/).length";
      const checkDialogWidth = async (selector, label) => {
        const measure = dialog => [
          dialog.scrollWidth, dialog.clientWidth,
          ...Array.from(dialog.querySelectorAll(".dialog-scroll, .quiz-studio-pane"), box => [box.scrollWidth, box.clientWidth]).flat(),
        ];
        const dimensions = await evaluate("(" + measure + ")(" + dom(selector) + ")");
        assert(dimensions.every((width, index) => index % 2 || width <= dimensions[index + 1] + 1), label + " overflows: " + dimensions);
      };
      const checkFocusAboveKeyboard = async selector => {
        const visible = (field) => {
          const dialog = field.closest("dialog");
          const box = dialog.getBoundingClientRect(), input = field.getBoundingClientRect();
          const titleEnd = dialog.querySelector(".dialog-titlebar").getBoundingClientRect().bottom;
          return document.activeElement === field && box.top >= 11 && box.bottom <= 203
            && Math.min(box.bottom, input.bottom) - Math.max(titleEnd, input.top) >= 28;
        };
        await wait("(" + visible + ")(" + dom(selector) + ")", selector + " stays reachable above the keyboard");
      };

      for (const tab of ["quiz", "flashcards"]) {
        await resize(320, 280, true);
        await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
        if (tab === "quiz") {
          await open("/?learn=quiz", ".quiz-heading .primary-button");
          await click(".quiz-heading .primary-button", true);
          await wait(dom("dialog[open] [id$='-tab-ai_manual']") + "?.getClientRects().length");
          await click("dialog[open] [id$='-tab-ai_manual']", true);
        } else {
          await open("/?learn=flashcards", ".deck-select");
          await click(".deck-select", true);
          await wait(dom(".flashcards-ai-trigger") + "?.getClientRects().length");
          await click(".flashcards-ai-trigger", true);
        }

        const dialog = "dialog.quiz-studio-ai_manual[open]";
        const input = dialog + " .quiz-json-input";
        const panes = dialog + " .quiz-studio-panes";
        const draft = JSON.stringify({ title: "Nội dung " + "tên_dài_".repeat(26) });
        await wait(dom(input) + "?.getClientRects().length");
        await wait(tracks(panes) + " === 1", tab + " single-column form in a narrow landscape window");
        await checkDialogWidth(dialog, tab + " at 320 × 280");
        await fill(input, draft);
        await setKeyboard(true);
        await checkFocusAboveKeyboard(input);
        await setKeyboard(false);
        await resize(980, 620, false);
        await wait(tracks(panes) + " === 2", tab + " columns on a wider display");
        assert(await evaluate("(getComputedStyle(" + dom(dialog + " .quiz-studio-prompt") + ").overflowY === 'auto')"));
        await checkDialogWidth(dialog, tab + " in two columns");
        await setKeyboard(true);
        await wait(tracks(panes) + " === 1", tab + " stacks while the keyboard is open");
        await checkFocusAboveKeyboard(input);
        assert.equal(await evaluate(dom(input) + ".value"), draft);
        await setKeyboard(false);
        await resize(620, 330, false);
        await wait(tracks(panes) + " === 1", tab + " stacks in a shallow tablet window");
        assert.equal(await evaluate(dom(input) + ".value"), draft);
        await click(dialog + " .dialog-titlebar button");
        await wait("!" + dom(dialog));
      }

      await resize(280, 370, true);
      await open("/?learn=lab", ".lab-add-button:not(:disabled)");
      await click(".lab-add-button", true);
      const lab = "dialog.lab-editor-dialog[open]";
      await wait(dom(lab) + "?.getClientRects().length");
      const footer = lab + " .lab-editor-footer";
      const footerFits = (section) => {
        const dialog = section.closest("dialog"), frame = dialog.getBoundingClientRect(), bounds = section.getBoundingClientRect();
        const scroll = dialog.querySelector(".dialog-scroll");
        return Math.abs(bounds.bottom - frame.bottom) <= 2 && scroll.scrollHeight > scroll.clientHeight
          && getComputedStyle(dialog).overflowY === "hidden" && Array.from(section.querySelectorAll("button")).every(button => button.getBoundingClientRect().height >= 44);
      };
      await wait("(" + footerFits + ")(" + dom(footer) + ")", "Lab actions stay at the bottom of the editor");
      await checkDialogWidth(lab, "Lab editor at 280 × 370");
      await click(lab + " .lab-input-switch button:last-of-type", true);
      await wait(dom(lab + " .lab-html-code") + "?.getClientRects().length");
      const title = "Lab responsive";
      await fill(lab + " .lab-editor > label > input", title);
      await fill(lab + " .lab-html-code", "<!doctype html><html><body><h1>Lab responsive</h1></body></html>");
      await setKeyboard(true);
      await checkFocusAboveKeyboard(lab + " .lab-html-code");
      await setKeyboard(false);
      await resize(820, 390, false);
      await page("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
      await click(footer + " .lab-actions .secondary-button");
      const preview = lab + " .lab-editor-preview";
      await wait("document.activeElement === " + dom(preview) + " && " + dom(preview + " iframe") + "?.getClientRects().length");
      assert(await evaluate(dom(preview) + ".getBoundingClientRect().top < " + dom(lab + " .dialog-scroll") + ".getBoundingClientRect().bottom - 24"));
      await click(footer + " .primary-button");
      await wait("!" + dom(lab) + " && " + dom(".lab-library") + "?.textContent.includes(" + JSON.stringify(title) + ")");

      await resize(780, 390, false);
      await open("/?learn=exams", ".document-type-cards > button");
      await wait(tracks(".document-type-cards") + " === 1", "Document tools stack beside a visible sidebar");
      await checkWidth("Document creation at 780 × 390");
      await resize(1180, 820, false);
      await wait(tracks(".document-type-cards") + " === 2", "Document tools use two cards in a wide workspace");
      await click(".document-type-cards > button:first-child");
      await wait(dom(".takenote-builder .note-settings-grid") + "?.getClientRects().length");
      await resize(320, 568, true);
      await wait(tracks(".takenote-builder .note-settings-grid") + " === 1", "Takenote settings stack on a phone");
      await checkWidth("Takenote on a phone");
      await click(".topbar .shell-back", true);
      await wait(dom(".document-creator-home:not([hidden]) .document-type-cards button") + "?.getClientRects().length");
      await click(".document-type-cards > button:last-child", true);
      await wait(dom(".exam-builder-page .studio-workflow") + "?.getClientRects().length", "Exam builder opens on a phone");
      await checkWidth("Exam builder on a phone");
      console.log("Quiz and Flashcard authoring, Lab preview and save, Takenote and Exam layout passed on compact and wide screens.");
    }

    async function checkTopbar() {
      const closeWithEscape = async () => {
        for (const type of ["keyDown", "keyUp"]) {
          await page("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        }
      };
      const checkPanel = async (selector, label) => {
        const dimensions = (panel) => {
          const bounds = panel.getBoundingClientRect();
          const bar = document.querySelector(".topbar").getBoundingClientRect();
          const viewport = visualViewport;
          const nav = document.querySelector(".mobile-compact-nav")?.getBoundingClientRect();
          const left = Math.max(viewport.offsetLeft, bar.left);
          const right = Math.min(viewport.offsetLeft + viewport.width, bar.right);
          const end = Math.min(viewport.offsetTop + viewport.height, nav?.height ? nav.top : Infinity);
          return {
            panel: [bounds.left, bounds.top, bounds.right, bounds.bottom], visible: [left, viewport.offsetTop, right, end],
            fits: bounds.left >= left && bounds.right <= right && bounds.top >= viewport.offsetTop && bounds.bottom <= end,
            scrollsWithoutOverflow: panel.scrollWidth <= panel.clientWidth + 1,
          };
        };
        const measure = "(" + dimensions + ")(" + dom(selector) + ")";
        await wait(measure + ".fits && " + measure + ".scrollsWithoutOverflow", label);
      };

      const actions = () => {
        const bar = document.querySelector(".topbar");
        const frame = bar.getBoundingClientRect();
        return [...bar.querySelectorAll("button")].map(button => {
          const r = button.getBoundingClientRect();
          return [button.getAttribute("aria-label") ?? button.className, r.width, r.height, r.left - frame.left, frame.right - r.right];
        });
      };
      for (const [width, height] of [[280,370],[390,844],[512,320],[650,390],[820,480],[1180,820]]) {
        const touch = width <= 512 || width === 820;
        await resize(width, height, width <= 480, width === 390 ? 3 : 1);
        await page("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: 1 });
        await open("/qa/topbar" + (width === 390 || width === 650 ? "?pinned" : ""), ".notification-trigger");
        const geometry = await evaluate("(" + actions + ")()");
        assert(geometry.every(([, w, h, l, r]) => w > 0 && h > 0 && l >= -1 && r >= -1), width + " topbar actions: " + JSON.stringify(geometry));
        if (touch) assert(geometry.every(([, w, h]) => w >= 44 && h >= 44), "Small touch target at " + width);
        await click(".notification-trigger", touch);
        await wait(dom(".notification-item-link") + "?.getClientRects().length");
        await checkPanel(".notification-panel", width + " notification");
        assert(await evaluate(dom(".notification-list") + ".scrollHeight > " + dom(".notification-list") + ".clientHeight"));
        await click("#notification-tab-system", touch);
        await wait(dom("#notification-tab-system[aria-selected=true]") + "?.getClientRects().length");
        await click(".notification-item-link", touch);
        await wait(dom(".announcement-body") + "?.getClientRects().length");
        await checkPanel(".notification-panel", width + " expanded notice");
        if (touch) await click(".notification-panel > header button:last-child", true);
        else await closeWithEscape();
        await wait("!" + dom(".notification-panel") + " && document.activeElement === " + dom(".notification-trigger"));
        await click(".topbar-profile-button", touch);
        await wait(dom(".topbar-profile-menu") + "?.getClientRects().length");
        await checkPanel(".topbar-profile-menu", width + " account menu");
        await click(".topbar-profile-menu button:first-of-type", touch);
        await wait("!" + dom(".topbar-profile-menu") + " && " + dom("#qa-topbar-selection") + ".value === 'profile'");
      }

      await resize(650, 390, false);
      await open("/qa/topbar?pinned", ".notification-trigger");
      await click(".notification-trigger");
      await wait(dom(".notification-item-link") + "?.getClientRects().length");
      await resize(320, 360, true);
      await wait("innerWidth === 320 && " + dom(".mobile-compact-nav") + "?.getClientRects().length");
      await checkPanel(".notification-panel", "notification after resize");
      await click(".notification-item-link", true);
      await wait("!" + dom(".notification-panel") + " && " + dom("#qa-topbar-selection") + ".value === 'message-0'");
      for (const [width, height] of [[320,568], [390,844], [844,390]]) {
        await resize(width, height);
        await open("/?learn=overview", ".learning-space-heading");
        await click(".topbar .command-trigger", width <= 480);
        await wait("document.activeElement === " + dom(".command-dialog[open] .command-search input"));
        await page("Input.insertText", { text: "quiz" });
        await wait(dom(".command-results [data-guide-tab=quiz]") + "?.getClientRects().length && " + dom(".command-search input") + ".value === 'quiz'");
        await evaluate("Object.defineProperties(visualViewport,{height:{configurable:true,value:200},offsetTop:{configurable:true,value:12}});visualViewport.dispatchEvent(new Event('resize'));");
        const dimensions = () => {
          const dialog = document.querySelector(".command-dialog"), input = dialog.querySelector("input");
          const results = dialog.querySelector(".command-results"), box = dialog.getBoundingClientRect();
          return { fits: box.top >= 12 && box.bottom <= 212, input: input.value, results: results.clientHeight };
        };
        const search = await evaluate("(" + dimensions + ")()");
        assert(search.fits && search.input === "quiz" && search.results >= 50, width + " search with keyboard: " + JSON.stringify(search));
        await click(".command-results [data-guide-tab=quiz]", width <= 480);
        await wait("!" + dom(".command-dialog[open]") + " && new URLSearchParams(location.search).get('learn') === 'quiz'");
      }
      console.log("Topbar, notifications, account and quick search passed on compact phones, tablets and shallow desktop windows.");
    }

    async function checkNavigationDock() {
      await resize(1024, 768, false);
      await open("/qa/navigation?learn=overview", ".chat-bubble-toggle");
      await click(".sidebar-toggle-button");
      await wait(dom(".sidebar.sidebar-collapsed") + "?.getClientRects().length");

      for (const [width, height] of [[280, 620], [320, 430], [390, 844], [480, 480], [481, 700], [620, 660]]) {
        await resize(width, height);
        const bottomBar = width <= 480;
        const more = bottomBar ? ".mobile-compact-nav > button:last-child" : ".sidebar-toggle-button";
        await wait(dom(more) + "?.getClientRects().length && !document.querySelector('.sidebar.sidebar-collapsed')");
        if (bottomBar) {
          await evaluate("(() => { const content = document.querySelector('.main-area'); content.style.backdropFilter = 'blur(8px)'; content.scrollTop = content.scrollHeight; })()");
          const clearance = selector => evaluate("document.querySelector('.mobile-compact-nav').getBoundingClientRect().top - " +
            dom(selector) + ".getBoundingClientRect().bottom");
          const gap = await clearance(".chat-bubble-toggle");
          assert(gap >= 10, "Chat launcher clearance at " + width + ": " + gap);
          const shadow = await evaluate("getComputedStyle(" + chatLauncher + ").boxShadow");
          assert.equal(shadow, "none", "Chat launcher is flat on touch screens");
          await click(".chat-bubble-toggle", true);
          await chatOpened();
          await wait(dom(".connections-person") + "?.getClientRects().length");
          assert(await clearance(".chat-bubble-panel") >= 6, "Open chat overlays the navigation at " + width);
          const closeButton = await click(".chat-bubble-close", true);
          assert(closeButton.width >= 44 && closeButton.height >= 44, "Chat close tap target is too small");
          await chatClosed();
        }
        await click(more);
        await wait(dom(".sidebar.mobile-open .folder-row") + "?.getClientRects().length");
        const drawer = await evaluate(`(() => {
          const sheet = document.querySelector(".sidebar.mobile-open");
          const menu = sheet.querySelector(".nav-list");
          const rows = [...menu.children].map(row => row.getBoundingClientRect());
          const folder = sheet.querySelector(".folder-row");
          const arrow = folder.querySelector(".folder-expand-toggle").getBoundingClientRect();
          const icon = folder.querySelector(".folder-open svg").getBoundingClientRect();
          const actions = folder.querySelector(".folder-more");
          return {
            fits: sheet.scrollWidth <= sheet.clientWidth + 1 && sheet.getBoundingClientRect().bottom <= innerHeight,
            menuFits: menu.scrollWidth <= menu.clientWidth + 1 && getComputedStyle(menu).maskImage === "none",
            fullWidth: menu.clientWidth >= sheet.clientWidth - 24,
            stacked: rows.slice(1).every((row, index) => row.top >= rows[index].bottom - 1),
            aligned: icon.left >= arrow.right && icon.left <= arrow.right + 14,
            actionsVisible: getComputedStyle(actions).opacity === "1" && actions.getBoundingClientRect().width >= 36,
          };
        })()`);
        assert(Object.values(drawer).every(Boolean), "Mobile drawer at " + width + ": " + JSON.stringify(drawer));
        await click(".sidebar.mobile-open .folder-expand-toggle");
        await wait(dom(".sidebar.mobile-open .workspace-tree-children .folder-open") + "?.getClientRects().length");
        await click(".sidebar.mobile-open .folder-expand-toggle");
        await click(".sidebar.mobile-open .sidebar-toggle-button");
        await wait("!document.querySelector('.sidebar.mobile-open')");
        await checkWidth("Navigation after closing drawer at " + width);
      }
      await resize(1024, 768, false);
      await wait(dom(".sidebar.sidebar-collapsed") + "?.getClientRects().length");
      await click(".sidebar-toggle-button");
      await wait("!document.querySelector('.sidebar.sidebar-collapsed')");
      await resize(390, 844);
      await open("/qa/chat?pending-connections", ".chat-bubble-toggle");
      for (let attempt = 0; attempt < 2; attempt++) {
        await click(".chat-bubble-toggle", true);
        await chatOpened();
        await wait(dom(".connections-people [role=status]") + "?.getClientRects().length");
        await click(".chat-bubble-close", true);
        await chatClosed();
      }
      console.log("Mobile tools drawer and chat clearance passed at six widths. Chat closes by touch even while loading.");
    }

    async function checkInteractions() {

      await resize(1366, 768, false);
      await open("/?canvas=11111111-1111-4111-8111-111111111111", ".canvas-svg");
      const center = () => evaluate("(() => {const f=document.querySelector('.editor-frame'), m=document.querySelector('[data-canvas-viewport]').transform.baseVal.consolidate().matrix;return [(f.clientWidth/2-m.e)/m.a,(f.clientHeight/2-m.f)/m.d];})()");
      const before = await center();
      const sameCanvas = await evaluate("(window.qaCanvas = document.querySelector('.canvas-svg'), true)");
      assert(sameCanvas);
      await resize(844, 390, false);
      await delay(230);
      const after = await center();
      assert(before.every((value, index) => Math.abs(after[index] - value) <= 2), "Canvas center moved: " + [before, after]);
      assert(await evaluate("window.qaCanvas === document.querySelector('.canvas-svg')"));
      await checkWidth("Canvas landscape");
      await resize(512, 768, false);
      await delay(190);
      if (!await evaluate(dom(".canvas-inspector.is-open") + "?.getClientRects().length")) await click(".inspector-toggle");
      await wait(dom('.canvas-inspector[data-overlay="true"].is-open') + "?.getClientRects().length");
      await click(".canvas-inspector .inspector-close");

      await resize(390, 844);
      await open("/?canvas=22222222-2222-4222-8222-222222222222", ".a4-page-actions select");
      await click(".a4-page-actions > button:nth-of-type(2)");
      await wait(dom(".a4-page-actions select") + ".value === '1' && " + dom(".a4-scroll") + ".scrollTop > 100");
      await resize(844, 390, false);
      await delay(220);
      assert.equal(await evaluate(dom(".a4-page-actions select") + ".value"), "1", "A4 current page lost on resize");
      assert(await evaluate(dom(".a4-scroll") + ".getBoundingClientRect().height >= 100"), "A4 working area collapsed");

      await resize(320, 568);
      await open("/qa/pdf", ".pdf-page-shell[data-fit]");
      assert(await evaluate("document.querySelector('.document-pdf-body').scrollWidth <= document.querySelector('.document-pdf-body').clientWidth + 1"));
      await click(".document-reader-footer button:last-child");
      await wait(dom(".document-reader-footer") + ".textContent.includes('2 / 2')");
      await resize(844, 390, false);
      await wait(dom(".pdf-page-shell[data-fit]") + "?.clientWidth > 400", "PDF refits after rotation", 8000);
      await checkWidth("PDF landscape");

      console.log("Canvas resize and inspector, A4 page return, and PDF fit and pagination passed.");

      await resize(320, 568);
      await open("/?learn=quiz", ".quiz-test-card .primary-button");
      await click(".quiz-test-card .primary-button");
      await wait(dom(".activity-screen .quiz-options button") + "?.getClientRects().length");
      await click(".activity-screen .quiz-options button");
      await resize(844, 390, false);
      await click(".activity-screen .quiz-runner-actions .primary-button");
      assert(await evaluate(dom(".activity-screen .quiz-question-card") + ".textContent.includes('Câu 2')"));
      await click(".activity-screen .page-back-button");

      await resize(320, 568);
      await open("/?learn=flashcards", ".deck-item button");
      await click(".deck-item button");
      await wait(dom(".flashcard-tabs [role=tab]:last-child:not(:disabled)") + "?.getClientRects().length");
      await click(".flashcard-tabs [role=tab]:last-child");
      await wait(dom(".activity-flashcards .review-card-scene") + "?.getClientRects().length");
      await click(".activity-flashcards .review-card-scene");
      await resize(844, 390, false);
      assert(await evaluate(dom(".activity-flashcards .review-card-scene") + ".getAttribute('aria-pressed') === 'true'"));
      await click(".activity-screen .page-back-button");

      await open("/?learn=lab", ".lab-card-open");
      await click(".lab-card-open");
      await wait(dom(".activity-lab .lab-player iframe") + "?.getClientRects().length");
      await resize(320, 568);
      await click(".activity-lab .page-back-button");
      await wait(dom(".lab-card-open") + "?.getClientRects().length");
      console.log("Quiz, Flashcard and Lab interaction checks passed.");
    }
  } finally {
    browser.kill();
    await new Promise(resolve => { if (browser.exitCode !== null || browser.signalCode !== null) resolve(); else browser.once("exit", resolve); });
    await rm(tmp, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}

if (useWebKit) await runWebKit();
else await runChromium();


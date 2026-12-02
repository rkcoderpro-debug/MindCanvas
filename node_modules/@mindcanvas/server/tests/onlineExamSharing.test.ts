import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response as ExpressResponse } from "express";

process.env.SUPABASE_URL = "https://share.unit.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "pk";
const { workspaceSharing } = await import("../src/workspaceSharing.js");
const { config } = await import("../src/config.js");

const owner = "66000000-0000-4000-8000-000000000001";
const other = "66000000-0000-4000-8000-000000000002";
const examId = "66000000-0000-4000-8000-000000000003";
const publicId = "66000000-0000-4000-8000-000000000004";

function invoke(path: string, body: unknown, bearer?: string) {
  return new Promise<{ status: number; data: any; headers: Record<string, string> }>((resolve, reject) => {
    const headers: Record<string, string> = {};
    let status = 200;
    const req = {
      method: "POST", url: path, originalUrl: path, body,
      header: (name: string) => name.toLowerCase() === "authorization" && bearer ? `Bearer ${bearer}` : undefined,
    };
    const res = {
      headersSent: false,
      set: (fields: Record<string, string>) => Object.assign(headers, fields),
      status: (code: number) => { status = code; return res; },
      json: (result: unknown) => resolve({ status, data: result, headers }),
    };
    workspaceSharing(req as Request, res as unknown as ExpressResponse, error => reject(error ?? new Error("No matching route")));
  });
}

test("owners publish and revoke mixed exams. Guest open redacts keys until valid submission", async t => {
  const previous = config.SUPABASE_SERVICE_ROLE_KEY;
  config.SUPABASE_SERVICE_ROLE_KEY = "service-qa";
  t.after(() => { config.SUPABASE_SERVICE_ROLE_KEY = previous; });
  const stored = new Map<string, { id: string; token: string; revision: string; exam: unknown; createdAt: string }>();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const address = String(url), auth = new Headers(init?.headers).get("Authorization");
    if (address.endsWith("/auth/v1/user")) {
      return Response.json({ id: auth === "Bearer owner" ? owner : other });
    }
    assert.equal(auth, "Bearer service-qa");
    const args = JSON.parse(String(init?.body));
    if (address.endsWith("online_exam_share_manage")) {
      const key = args.p_actor + ":" + args.p_exam_id;
      if (args.p_operation === "publish") {
        stored.set(key, { id: publicId, token: stored.get(key)?.token ?? args.p_token, revision: args.p_revision, exam: args.p_exam, createdAt: new Date().toISOString() });
      }
      if (args.p_operation === "revoke") stored.delete(key);
      const row = stored.get(key);
      return Response.json(row ? { token: row.token, revision: row.revision } : null);
    }
    assert.match(address, /online_exam_share_read$/);
    return Response.json([...stored.values()].find(row => row.token === args.p_token) ?? null);
  });

  const exam = { schemaVersion: 2, totalPoints: 4, reviewIssues: [], title: "Đề có nhiều dạng", durationMinutes: 45, questions: [
    { id: "c1", type: "mcq", prompt: "Chọn chữ cái", options: ["Aa", "Bb", "Cc", "Dd"], correctIndex: 1, points: 1, answer: "Bb", explanation: "Giải thích riêng" },
    { id: "c2", type: "numeric", prompt: "Tính vận tốc", points: 1, answer: "42 m/s", explanation: "Tính lại", numeric: { value: 42, units: ["m/s"], unitRequired: true } },
    { id: "c3", type: "blank", prompt: "Ô {{b1}}", points: 1, answer: "Mật", explanation: "Điền chữ", blanks: [{ id: "b1", label: "Ô 1", acceptedAnswers: ["Mật"] }] },
    { id: "c4", type: "truefalse", prompt: "Chọn Đúng hoặc Sai", points: 1, answer: "Đ/S", explanation: "Giải riêng", trueFalse: {
      scoreByCorrect: [0, .25, 1], parts: [{ id: "a", prompt: "Mệnh đề 1", correct: true, explanation: "Lời giải a" },
        { id: "b", prompt: "Mệnh đề 2", correct: false, explanation: "Lời giải b" }],
    } },
  ] };
  const publish = { id: examId, operation: "publish", exam };
  assert.equal((await invoke("/exam/manage", publish)).status, 401);
  assert.equal((await invoke("/exam/manage", { ...publish, exam: { ...exam, reviewIssues: ["Cần duyệt"] } }, "owner")).status, 400);
  const published = await invoke("/exam/manage", publish, "owner");
  assert.equal(published.status, 200);
  const { token, revision } = published.data;
  assert.match(token, /^[a-f0-9]{48}$/);
  assert.equal((await invoke("/exam/manage", { id: examId, operation: "status" }, "other")).data, null);
  await invoke("/exam/manage", { id: examId, operation: "revoke" }, "other");

  const opened = await invoke("/exam/open", { token });
  assert.equal(opened.status, 200);
  assert.equal(opened.headers["Cache-Control"], "private, no-store");
  assert.equal(opened.data.title, exam.title);
  assert.equal(opened.data.id, publicId);
  assert.deepEqual(opened.data.questions[1].numeric, { hasUnit: true, unitRequired: true });
  assert.deepEqual(opened.data.questions[2].blanks, [{ id: "b1", label: "Ô 1" }]);
  assert.deepEqual(opened.data.questions[3].trueFalse.parts, [{ id: "a", prompt: "Mệnh đề 1" }, { id: "b", prompt: "Mệnh đề 2" }]);
  assert.doesNotMatch(JSON.stringify(opened.data), /correctIndex|acceptedAnswers|scoreByCorrect|explanation|Giải thích riêng|"sources"/);

  const startedAt = Date.now();
  const attempt = { examId: publicId, revision, startedAt, endsAt: startedAt + 45 * 60000, submittedAt: startedAt + 1, responses: { c1: { choice: 1 } }, selfScores: {} };
  assert.equal((await invoke("/exam/submit", { token, attempt: { ...attempt, responses: { c1: { choice: 4 } } } })).status, 400);
  assert.equal((await invoke("/exam/submit", { token, attempt: { ...attempt, submittedAt: null } })).status, 400);
  const finish = await invoke("/exam/submit", { token, attempt });
  assert.equal(finish.status, 200);
  assert.equal(finish.data.questions[0].explanation, "Giải thích riêng");
  assert.deepEqual(finish.data.sources, []);

  const update = await invoke("/exam/manage", { ...publish, exam: { ...exam, title: "Bản cập nhật" } }, "owner");
  assert.equal(update.data.token, token);
  assert.notEqual(update.data.revision, revision);
  assert.equal((await invoke("/exam/submit", { token, attempt })).status, 409);

  assert.equal((await invoke("/exam/manage", { id: examId, operation: "revoke" }, "owner")).status, 200);
  assert.equal((await invoke("/exam/open", { token })).status, 404);
  assert.equal((await invoke("/exam/submit", { token, attempt })).status, 404);
  const recreated = await invoke("/exam/manage", publish, "owner");
  assert.notEqual(recreated.data.token, token);
});

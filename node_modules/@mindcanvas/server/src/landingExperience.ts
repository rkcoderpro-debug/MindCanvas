import { json, Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { config } from "./config.js";
import { landingAssetPaths, landingAssetSlots, landingSections, type LandingContent } from "../../../packages/shared/src/landingExperience.js";

export const landingExperienceAdmin = Router();
const bucket = "landing-experience";
const assetPath = z.string().regex(/^[a-f0-9-]{36}\.(json|html|pdf|docx|pptx|xlsx|png|jpe?g|webp|mp4|webm|mp3|wav|m4a)$/);
const asset = z.object({ path: assetPath, name: z.string().trim().min(1).max(180) });
const label = z.string().trim().min(1).max(140);
const links = z.string().trim().max(1800).refine(value => !value || /^https:\/\//i.test(value) && URL.canParse(value));
const copy = z.object({ title: label, description: z.string().trim().max(700) });
const region = z.object({ x: z.number().min(-1e6).max(1e6), y: z.number().min(-1e6).max(1e6), width: z.number().min(1).max(1e6), height: z.number().min(1).max(1e6) });
const manifest = z.object({
  copy: z.object(Object.fromEntries(landingSections.map(key => [key, copy.optional()]))),
  assets: z.object(Object.fromEntries(landingAssetSlots.map(key => [key, asset.optional()]))),
  boardFiles: z.record(asset).refine(values => Object.keys(values).length <= 40),
  boardViews: z.object({ sources: region.optional(), capture: region.optional(), mindmap: region.optional() }),
  files: z.array(asset.extend({ id: z.string().uuid(), folders: z.array(label).max(8) })).max(30),
  features: z.array(z.object({ id: z.string().uuid(), title: label, description: z.string().max(350), asset: asset.optional(), href: links.optional() })).max(24),
  themes: z.array(z.string().regex(/^[a-z][a-zA-Z]{1,30}$/)).max(30),
  takenotePrompt: z.string().max(1600), examPrompt: z.string().max(1600),
  playlist: links, facebook: links, zalo: links,
});
const extension = (value: { path: string }) => value.path.split(".").at(-1) ?? "";
const imageTypes = new Set(["png","jpg","jpeg","webp"]);
const documentTypes = new Set(["html","pdf","docx","pptx","xlsx"]);
const mediaTypes = new Set([...imageTypes,"mp4","webm","mp3","wav","m4a"]);
const expectedSlot = (slot: string, ext: string) => {
  if (["board","cards","quiz","exam"].includes(slot)) return ext === "json";
  if (slot === "lab") return ext === "html";
  if (slot === "takenote") return ["html","pdf","docx"].includes(ext);
  return imageTypes.has(ext);
};
const change = z.object({ revision: z.number().int().nonnegative(), action: z.enum(["draft", "publish", "restore"]), content: manifest.nullable() });
const storeRequest = (path: string, init: RequestInit = {}) => {
  const key = config.SUPABASE_SERVICE_ROLE_KEY!;
  return fetch(config.SUPABASE_URL + path, {
    ...init, signal: AbortSignal.timeout(15_000),
    headers: { apikey: key, Authorization: "Bearer " + key, ...init.headers },
  });
};

async function signAssets(paths: string[]) {
  const response = await storeRequest("/storage/v1/object/sign/" + bucket, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paths, expiresIn: 3600 }),
  });
  if (!response.ok) throw new Error();
  const rows = await response.json() as { path: string; signedURL?: string }[];
  return Object.fromEntries(rows.flatMap(row => row.signedURL ? [[row.path, config.SUPABASE_URL + "/storage/v1" + row.signedURL]] : []));
}

landingExperienceAdmin.get("/", async (_req, res) => {
  try {
    const response = await storeRequest("/rest/v1/landing_experience_admin?id=eq.true&select=revision,draft,published,previous");
    if (!response.ok) throw new Error();
    const [row] = await response.json();
    if (!row) throw new Error();
    return res.json({ revision: row.revision, draft: row.draft, published: row.published, hasPrevious: row.previous !== null });
  } catch { return res.status(503).json({ error: "Chưa mở được trình biên tập. Kiểm tra migration 0054." }); }
});

landingExperienceAdmin.put("/", json({ limit: "256kb" }), async (req, res) => {
  const parsed = change.safeParse(req.body);
  if (!parsed.success || (parsed.data.action !== "restore" && !parsed.data.content)) return res.status(400).json({ error: "Cấu hình trang giới thiệu chưa hợp lệ." });
  const { revision, action, content } = parsed.data;
  const candidate = content as LandingContent | null;
  if (candidate && (
    Object.entries(candidate.assets).some(([slot, item]) => !expectedSlot(slot, extension(item))) ||
    Object.values(candidate.boardFiles).some(item => !documentTypes.has(extension(item))) ||
    candidate.files.some(item => !documentTypes.has(extension(item)) && !mediaTypes.has(extension(item))) ||
    candidate.features.some(item => item.asset && !imageTypes.has(extension(item.asset)) && !["mp4","webm"].includes(extension(item.asset)))
  )) return res.status(400).json({ error: "Có tài nguyên được gán sai loại tệp." });
  const assets = candidate ? landingAssetPaths(candidate) : [];
  if (assets.length > 100) return res.status(400).json({ error: "Trang giới thiệu hỗ trợ tối đa 100 tài nguyên." });
  try {
    if (action === "publish" && assets.length) {
      const signed = await signAssets(assets);
      if (assets.some(path => !signed[path])) return res.status(400).json({ error: "Có tệp mẫu chưa tải lên kho. Hãy xem trước và tải lại tệp bị thiếu." });
    }
    const response = await storeRequest("/rest/v1/rpc/update_landing_experience", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expected_revision: revision, action, next_content: content, next_assets: assets }),
    });
    const result = await response.json();
    if (result?.code === "40001") return res.status(409).json({ error: "Có bản chỉnh sửa mới từ một tab khác. Tải lại trình biên tập trước khi lưu." });
    if (!response.ok) throw new Error();
    return res.json(result);
  } catch { return res.status(503).json({ error: "Chưa xác nhận được thao tác. Kiểm tra trạng thái bản nháp trước khi thử lại." }); }
});

const typedAssets: Record<string, [string, (bytes: Buffer) => boolean]> = {
  png: ["image/png", b => b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"],
  jpg: ["image/jpeg", b => b.subarray(0, 3).toString("hex") === "ffd8ff"],
  jpeg: ["image/jpeg", b => b.subarray(0, 3).toString("hex") === "ffd8ff"],
  webp: ["image/webp", b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP"],
  mp4: ["video/mp4", b => b.toString("ascii", 4, 8) === "ftyp"],
  webm: ["video/webm", b => b.subarray(0, 4).toString("hex") === "1a45dfa3"],
  m4a: ["audio/mp4", b => b.toString("ascii", 4, 8) === "ftyp"],
  wav: ["audio/wav", b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WAVE"],
  mp3: ["audio/mpeg", b => b.toString("ascii", 0, 3) === "ID3" || (b[0] === 255 && (b[1] & 224) === 224)],
  pdf: ["application/octet-stream", b => b.subarray(0, 1024).includes("%PDF-")],
};
const receiveAsset = multer({ storage: multer.memoryStorage(), limits: { files: 1, fields: 0, fileSize: 40 * 1024 * 1024 } }).single("asset");
landingExperienceAdmin.post("/asset", (req, res) => {
  receiveAsset(req, res, async error => {
    if (error || !req.file?.size) return res.status(400).json({ error: "Chọn một tệp hợp lệ tối đa 40 MB." });
    const name = Buffer.from(req.file.originalname, "latin1").toString("utf8").replace(/[\u0000-\u001f\/\\]/g, "_").slice(-180);
    const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
    const path = randomUUID() + "." + ext;
    const bytes = req.file.buffer;
    const known = typedAssets[ext];
    let valid = known?.[1](bytes) ?? false;
    if (["docx","pptx","xlsx"].includes(ext)) valid = bytes.subarray(0, 4).toString("hex") === "504b0304";
    if (ext === "html" && bytes.length <= 1_500_000) {
      try { valid = /<\/?[a-z][^>]*>/i.test(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { valid = false; }
    }
    if (ext === "json") {
      try { const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "")); valid = !!value && typeof value === "object"; } catch { valid = false; }
    }
    if (!assetPath.safeParse(path).success || !valid) return res.status(400).json({ error: "Định dạng hoặc nội dung tệp chưa hợp lệ. HTML cần dùng UTF-8 và tối đa 1,5 MB." });
    try {
      const response = await storeRequest("/storage/v1/object/" + bucket + "/" + path, {
        method: "POST", headers: { "Content-Type": known?.[0] ?? "application/octet-stream", "x-upsert": "false" }, body: new Uint8Array(bytes),
      });
      if (!response.ok) throw new Error();
      return res.json({ path, name });
    } catch { return res.status(503).json({ error: "Chưa tải được tài nguyên lên kho landing. Kiểm tra migration 0054." }); }
  });
});

landingExperienceAdmin.post("/preview", json({ limit: "16kb" }), async (req, res) => {
  const paths = z.array(assetPath).max(100).safeParse(req.body?.paths);
  if (!paths.success) return res.status(400).json({ error: "Danh sách tài nguyên xem trước không hợp lệ." });
  if (!paths.data.length) return res.json({ urls: {} });
  try {
    return res.json({ urls: await signAssets(paths.data) });
  } catch { return res.status(503).json({ error: "Chưa mở được tài nguyên bản nháp." }); }
});

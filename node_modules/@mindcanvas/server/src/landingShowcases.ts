import { json, Router } from "express";
import multer from "multer";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { requireAdmin } from "./auth.js";
import { landingExperienceAdmin } from "./landingExperience.js";
import { MAX_LAB_HTML, validateLabHtml } from "../../../packages/shared/src/labHtml.js";

export const landingAdmin = Router();
landingAdmin.use(requireAdmin);
landingAdmin.use("/experience", landingExperienceAdmin);
const receive = multer({storage: multer.memoryStorage(), limits: {files: 1, fileSize: 40 * 1024 * 1024, fields: 3, fieldSize: 4096}}).single("video");
const slot = z.enum(["canvas","sources","capture","mindmap","quiz","lab"]);
const copy = z.object({ title: z.string().trim().min(1).max(90), description: z.string().trim().min(1).max(400) });
const labFields = z.object({title: z.string().trim().min(1).max(90), html: z.string().max(MAX_LAB_HTML)});

landingAdmin.put("/lab-html", json({ limit: "3mb" }), async (req, res) => {
  let row: { title: string; html: string } | null = null;
  if (req.body?.useDefault !== true) {
    const parsed = labFields.safeParse(req.body);
    if (!parsed.success || Buffer.byteLength(parsed.data.html, "utf8") > MAX_LAB_HTML) {
      return res.status(400).json({error:"Chọn tệp HTML UTF-8 tối đa 1,5 MB và nhập tên Lab."});
    }
    const check = validateLabHtml(parsed.data.html);
    if (!check.ok) return res.status(400).json({error:"Lab cần là HTML chạy độc lập. " + check.warnings.join(" · ")});
    row = parsed.data;
  }
  const key = config.SUPABASE_SERVICE_ROLE_KEY!;
  const table = config.SUPABASE_URL + "/rest/v1/landing_public_lab";
  const headers = {apikey:key, Authorization:"Bearer " + key};
  try {
    const result = await fetch(row ? table + "?on_conflict=id" : table + "?id=eq.true", {
      method:row ? "POST" : "DELETE",
      headers:row ? {...headers, "Content-Type":"application/json", Prefer:"resolution=merge-duplicates"} : headers,
      body:row ? JSON.stringify({id:true, ...row, updated_at:new Date().toISOString()}) : undefined,
      signal:AbortSignal.timeout(10_000),
    });
    if (!result.ok) return res.status(503).json({error:"Chưa lưu được Lab công khai. Kiểm tra migration và thử lại."});
    return res.json({ok:true});
  } catch {
    return res.status(503).json({error:"Chưa xác nhận được lần đăng. Kiểm tra trang công khai trước khi thử lại."});
  }
});

landingAdmin.post("/:slot", (req, res) => {
  receive(req,res, async error => {
    if (error) return res.status(400).json({error:"Video tối đa 40 MB."});
    const id = slot.safeParse(req.params.slot);
    const content = copy.safeParse(req.body);
    if (!id.success || !content.success) return res.status(400).json({error:"Kiểm tra tiêu đề và mô tả."});
    const key = config.SUPABASE_SERVICE_ROLE_KEY!;
    const headers = {apikey:key, Authorization:"Bearer " + key};
    const base = config.SUPABASE_URL;
    const table = base + "/rest/v1/landing_showcases";
    const storage = base + "/storage/v1/object/landing-showcases/";
    let path: string | undefined;
    let previousPath: string | undefined;
    try {
      if (req.file) {
        const bytes = req.file.buffer;
        const mp4 = bytes.toString("ascii",4,8) === "ftyp" && req.file.mimetype === "video/mp4";
        const webm = bytes.subarray(0,4).toString("hex") === "1a45dfa3" && req.file.mimetype === "video/webm";
        if (!mp4 && !webm) return res.status(400).json({error:"Hãy chọn video MP4 hoặc WebM."});
        const previous = await fetch(table + "?select=media_path&slot=eq." + id.data,{headers});
        if (!previous.ok) throw new Error("read");
        previousPath = (await previous.json())[0]?.media_path;
        path = id.data + "/" + randomUUID() + (mp4 ? ".mp4" : ".webm");
        const uploaded = await fetch(storage + path,{method:"POST",headers:{...headers,"Content-Type":req.file.mimetype},body:new Uint8Array(bytes)});
        if (!uploaded.ok) throw new Error("upload");
      }
      const result = await fetch(table + "?on_conflict=slot",{method:"POST",headers:{...headers,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({slot:id.data,...content.data,...(path ? {media_path:path}:{}),updated_at:new Date().toISOString()})});
      if (!result.ok) {
        if (path) await fetch(storage + path,{method:"DELETE",headers});
        throw new Error("publish");
      }
      const published = (await result.json())[0];
      if (path && previousPath?.startsWith(id.data + "/")) {
        await fetch(storage + previousPath,{method:"DELETE",headers}).catch(()=>undefined);
      }
      return res.json(published);
    } catch {return res.status(503).json({error:"Chưa xác nhận được bản đăng. Hãy kiểm tra trang giới thiệu rồi thử lại."});}
  });
});

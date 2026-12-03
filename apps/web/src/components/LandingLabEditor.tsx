import { useEffect, useRef, useState } from "react";
import { publishLandingLab } from "../lib/api";
import { readLandingLab, type PublishedLandingLab } from "../lib/landing";
import { LAB_LIMITS, validateLabHtml } from "../lib/lab";
import { landingLabSample } from "../lib/landingLabSample";
import LabViewer from "./LabViewer";

const defaultTitle = "Mô phỏng dao động điều hòa";

export default function LandingLabEditor() {
  const [published, setPublished] = useState<PublishedLandingLab | null>();
  const [draft, setDraft] = useState<PublishedLandingLab | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const reading = useRef(0);

  useEffect(() => {
    return () => { reading.current++; };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(() => request.abort("timeout"), 5000);
    setLoading(true);
    void readLandingLab(request.signal).then(value => {
      if (!request.signal.aborted) setPublished(value);
    }).catch(() => {
      if (!request.signal.aborted || request.signal.reason === "timeout") setMessage("Không tải được Lab công khai. Hãy kiểm tra migration rồi tải lại.");
    }).finally(() => {
      window.clearTimeout(timer);
      if (!request.signal.aborted || request.signal.reason === "timeout") setLoading(false);
    });
    return () => { request.abort(); window.clearTimeout(timer); };
  }, [reload]);

  const readFile = async (file?: File) => {
    const selection = ++reading.current;
    setDraft(null);
    setMessage("");
    if (!file) return;
    if (!/\.html?$/i.test(file.name) || file.size > LAB_LIMITS.maxHtml) {
      setMessage("Chọn tệp .html hoặc .htm tối đa 1,5 MB.");
      return;
    }
    try {
      const html = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
      if (selection !== reading.current) return;
      const check = validateLabHtml(html);
      if (!check.ok) {
        setMessage("Không thể chạy tệp HTML này. Lab cần tự chứa CSS và JavaScript. " + check.warnings.join(" · "));
        return;
      }
      setDraft({html, title:file.name.replace(/\.html?$/i, "").slice(0,90)});
      if (check.warnings.length) setMessage("Hãy chạy thử nội dung bên dưới trước khi đăng.");
    } catch {
      if (selection === reading.current) setMessage("Không đọc được tệp HTML UTF-8.");
    }
  };
  const publish = async (value: PublishedLandingLab | null) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await publishLandingLab(value);
      setPublished(value);
      setDraft(null);
      if (fileInput.current) fileInput.current.value = "";
      setMessage(value ? "Đã đăng Lab. Khách sẽ thấy bản mới khi mở lại trang giới thiệu." : "Đã dùng lại Lab mẫu.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Chưa đăng được Lab.");
    } finally { setBusy(false); }
  };

  if (loading) return <p role="status">Đang đọc Lab đang đăng…</p>;
  if (published === undefined) return <div><p role="status">{message}</p><button type="button" onClick={() => {setMessage("");setReload(value => value + 1);}}>Tải lại</button></div>;
  const preview = draft ?? published ?? {html:landingLabSample,title:defaultTitle};
  return <section className="landing-admin-lab">
    <h3>Lab tương tác</h3>
    <p>Chọn tệp HTML tự chứa. Bản xem trước dùng cùng trình chạy với trang công khai.</p>
    <label>Chọn HTML · tối đa 1,5 MB
      <input ref={fileInput} type="file" accept=".html,.htm,text/html" disabled={busy} onChange={event => void readFile(event.currentTarget.files?.[0])}/>
    </label>
    {draft && <label>Tên Lab <input value={draft.title} maxLength={90} disabled={busy} onChange={event => setDraft({...draft,title:event.target.value})}/></label>}
    <LabViewer key={preview.html === landingLabSample ? "sample" : draft ? "draft" : "published"} html={preview.html} title={preview.title}
      viewerConfig={{presentation:"auto",aspectRatio:"16:9"}}/>
    <div className="landing-admin-lab-actions">
      {draft && <button className="primary-button" type="button" disabled={busy || !draft.title.trim()} onClick={() => void publish(draft)}>Đăng Lab</button>}
      {published && <button className="secondary-button" type="button" disabled={busy} onClick={() => {
        if (window.confirm("Đổi Lab công khai về mẫu dao động điều hòa?")) void publish(null);
      }}>Dùng lại Lab mẫu</button>}
    </div>
    <p role="status">{busy ? "Đang đăng…" : message}</p>
  </section>;
}

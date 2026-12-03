import { useState } from "react";
import { Play } from "lucide-react";
import LabViewer from "./LabViewer";
import { readLandingLab } from "../lib/landing";
import { fetchLandingAsset, type LandingAsset } from "../lib/landingExperience";
import { landingLabSample } from "../lib/landingLabSample";
import { validateLabHtml } from "../lib/lab";
import { useLandingResource } from "../hooks/useLandingResource";

export default function LandingLab({ asset, url, cover }: { asset?: LandingAsset; url?: string; cover?: string } = {}) {
  const [started, setStarted] = useState(false);
  const result = useLandingResource(started ? asset?.path ?? "legacy-lab" : "", async signal => {
    if (asset) {
      const html = await (await fetchLandingAsset(url ?? "", signal)).text();
      if (!validateLabHtml(html).ok) throw new Error("Không mở được nội dung HTML của Lab.");
      return { html, title: asset.name.replace(/\.html$/i,"") };
    }
    const lab = await readLandingLab(signal).catch(() => null);
    return lab && validateLabHtml(lab.html).ok ? lab : { title:"Mô phỏng dao động điều hòa", html:landingLabSample };
  });
  if (!started) return <div className="intro-lab-cover">
    {cover ? <img src={cover} alt="" loading="lazy"/> : <div className="intro-lab-diagram" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div>}
    <button className="landing-cta" type="button" onClick={() => setStarted(true)}><Play size={17}/> Chạy Lab</button>
  </div>;
  if (result.error) return <div className="landing-surface-loading" role="alert"><p>{result.error}</p><button type="button" onClick={result.retry}>Thử lại</button></div>;
  return result.value
    ? <LabViewer title={result.value.title} html={result.value.html} viewerConfig={{presentation:"auto",aspectRatio:"16:9"}}/>
    : <p className="landing-surface-loading" role="status">Đang mở Lab…</p>;
}

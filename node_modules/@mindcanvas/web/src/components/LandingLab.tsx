import { useLayoutEffect, useRef, useState } from "react";
import { Activity, Play } from "lucide-react";
import LabViewer from "./LabViewer";
import { readLandingLab } from "../lib/landing";
import { fetchLandingAsset, type LandingAsset } from "../lib/landingExperience";
import { landingLabSample } from "../lib/landingLabSample";
import { validateLabHtml } from "../lib/lab";
import { useLandingResource } from "../hooks/useLandingResource";

export default function LandingLab({ asset, url, cover }: { asset?: LandingAsset; url?: string; cover?: string } = {}) {
  const [started, setStarted] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const keepFocus = useRef(false);
  const result = useLandingResource(started ? asset?.path ?? "legacy-lab" : "", async signal => {
    if (asset) {
      const html = await (await fetchLandingAsset(url ?? "", signal)).text();
      if (!validateLabHtml(html).ok) throw new Error("Không mở được nội dung HTML của Lab.");
      return { html, title: asset.name.replace(/\.html$/i,"") };
    }
    const lab = await readLandingLab(signal).catch(() => null);
    return lab && validateLabHtml(lab.html).ok ? lab : { title:"Mô phỏng dao động điều hòa", html:landingLabSample };
  });
  useLayoutEffect(() => {
    if (keepFocus.current && result.value) {
      keepFocus.current = false;
      if (document.activeElement === document.body) stage.current?.querySelector<HTMLButtonElement>(".lab-player-toolbar button")?.focus({preventScroll:true});
    }
  }, [result.value]);

  return <div className="intro-lab-stage" ref={stage} data-running={Boolean(result.value)}>
    {result.value ? <LabViewer title={result.value.title} html={result.value.html} fitViewport viewerConfig={{presentation:"scene",aspectRatio:"16:9"}}/>
      : <div className="intro-lab-cover">
        {cover ? <img src={cover} alt="" loading="lazy"/> : <div className="intro-lab-diagram" aria-hidden="true">
          <div className="intro-lab-grid"/><Activity size={160} strokeWidth={1.1}/>
        </div>}
        {result.error ? <div className="intro-lab-status" role="alert"><p>{result.error}</p>
          <button type="button" className="landing-cta" onClick={result.retry}>Thử lại</button></div>
          : <button className="landing-cta" type="button" aria-disabled={started} onClick={event => {
            if (started) return;
            keepFocus.current = event.currentTarget.matches(":focus-visible");
            setStarted(true);
          }}>
            <Play size={17}/><span role={started ? "status" : undefined}>{started ? "Đang mở Lab…" : "Chạy Lab"}</span>
          </button>}
      </div>}
  </div>;
}

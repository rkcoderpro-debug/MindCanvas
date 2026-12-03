import { useEffect, useState } from "react";
import LabViewer from "./LabViewer";
import { readLandingLab, type PublishedLandingLab } from "../lib/landing";
import { landingLabSample } from "../lib/landingLabSample";
import { validateLabHtml } from "../lib/lab";

export default function LandingLab() {
  const [lab, setLab] = useState<PublishedLandingLab | null>();
  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(() => request.abort(), 4000);
    let mounted = true;
    void readLandingLab(request.signal).then(value => {
      if (mounted) setLab(value && validateLabHtml(value.html).ok ? value : null);
    }).catch(() => { if (mounted) setLab(null); }).finally(() => window.clearTimeout(timer));
    return () => { mounted = false; request.abort(); window.clearTimeout(timer); };
  }, []);
  if (lab === undefined) return <div className="landing-surface-loading" role="status">Đang mở Lab…</div>;
  return <LabViewer title={lab?.title ?? "Mô phỏng dao động điều hòa"} html={lab?.html ?? landingLabSample} viewerConfig={{presentation:"auto",aspectRatio:"16:9"}}/>;
}

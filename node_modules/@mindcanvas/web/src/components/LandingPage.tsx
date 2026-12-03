import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, Clapperboard, Sparkles } from "lucide-react";
import { readShowcases, showcases, videoUrl, type Showcase } from "../lib/landing";
import "./landing.css";

const LandingCanvas = lazy(() => import("./LandingCanvas"));
const LandingStudy = lazy(() => import("./LandingStudy"));
const LandingLab = lazy(() => import("./LandingLab"));

function LoadingSurface({ className = "" }: { className?: string }) {
  return <div className={`landing-surface-loading ${className}`} role="status">Đang mở bản dùng thử…</div>;
}

function NearViewport({ children }: { children: ReactNode }) {
  const target = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!target.current || !window.IntersectionObserver) {
      setShow(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setShow(true);
        observer.disconnect();
      }
    }, {rootMargin:"420px"});
    observer.observe(target.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={target} className="landing-deferred">
    {show ? <Suspense fallback={<LoadingSurface/>}>{children}</Suspense> : <div className="landing-surface-loading" aria-hidden="true"/>}
  </div>;
}

function VideoNotes({ rows }: { rows: Showcase[] }) {
  const clips = rows.flatMap(row => {
    const url = videoUrl(row.media_path);
    return url ? [{url, label:showcases.find(slot => slot.slot === row.slot)?.label ?? row.title, key:row.slot}] : [];
  });
  if (!clips.length) return null;
  return <div className="landing-video-notes">
    {clips.map(clip => <details key={clip.key}><summary><Clapperboard size={16}/> Video {clip.label}</summary>
      <video controls playsInline preload="none" src={clip.url} aria-label={clip.label}/></details>)}
  </div>;
}

export default function LandingPage() {
  const [rows, setRows] = useState<Showcase[]>([]);
  useEffect(() => {
    let mounted = true;
    void readShowcases().then(data => { if (mounted) setRows(data); }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const canvas = rows.find(row => row.slot === "canvas");
  const study = rows.find(row => row.slot === "quiz");
  const lab = rows.find(row => row.slot === "lab");
  return <div className="mc-intro">
    <header className="landing-nav">
      <a href="#canvas" className="landing-brand"><span><Sparkles size={20}/></span> MindCanvas</a>
      <nav aria-label="Trang giới thiệu">
        <a href="#canvas">Canvas</a><a href="#quiz">Ôn tập</a><a href="#lab">Lab</a>
      </nav>
      <a href="/?workspace=1" className="landing-cta">Mở MindCanvas <ArrowRight size={16}/></a>
    </header>
    <main className="landing-content">
      <section id="canvas" className="landing-hero">
        <div className="landing-hero-copy">
          <div><p className="landing-kicker">Canvas vô hạn</p><h1>{canvas?.title ?? "Mở tài liệu. Vẽ ý tưởng."}</h1></div>
          <p>{canvas?.description ?? "Thử trên bài Dao động điều hòa. Kéo tài liệu vào cạnh ghi chú, vẽ lên đồ thị hoặc thêm một nhánh vào sơ đồ."}</p>
        </div>
        <div className="landing-anchor-points" aria-hidden="true"><span id="sources"/><span id="capture"/><span id="mindmap"/></div>
        <Suspense fallback={<LoadingSurface className="landing-canvas-loading"/>}><LandingCanvas/></Suspense>
        <div className="landing-section-foot">
          <p>Tệp và chỉnh sửa chỉ ở trong tab này.</p><a href="#quiz">Ôn lại kiến thức <ArrowDown size={16}/></a>
        </div>
        <VideoNotes rows={rows.filter(row => ["canvas","sources","capture","mindmap"].includes(row.slot))}/>
      </section>
      <section className="landing-learning-section" id="quiz">
        <div className="landing-section-title"><p className="landing-kicker">Ôn tập</p>
          <h2>{study?.title ?? "Nhớ lại trước khi xem đáp án"}</h2>
          <p>{study?.description ?? "Lật thẻ về đồ thị vừa xem, rồi làm ba câu quiz để kiểm tra cách đọc biên độ và chu kì."}</p>
        </div>
        <NearViewport><LandingStudy/></NearViewport>
        <div className="landing-section-foot"><a href="#lab">Thử trên đồ thị <ArrowDown size={16}/></a></div>
        <VideoNotes rows={rows.filter(row => row.slot === "quiz")}/>
      </section>
      <section className="landing-learning-section" id="lab">
        <div className="landing-section-title"><p className="landing-kicker">Lab tương tác</p>
          <h2>{lab?.title ?? "Đổi tham số, xem kết quả"}</h2>
          <p>{lab?.description ?? "Thử các điều khiển trong mô phỏng dưới đây để quan sát kết quả thay đổi."}</p>
        </div>
        <NearViewport><LandingLab/></NearViewport>
        <VideoNotes rows={rows.filter(row => row.slot === "lab")}/>
      </section>
    </main>
    <footer className="landing-footer"><a href="#canvas" className="landing-brand"><Sparkles size={19}/> MindCanvas</a>
      <a className="landing-cta" href="/?workspace=1">Mở không gian của bạn <ArrowRight size={17}/></a>
    </footer>
  </div>;
}

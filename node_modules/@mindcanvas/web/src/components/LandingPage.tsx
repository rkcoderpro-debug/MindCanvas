import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, AudioLines, Clapperboard, Facebook, FileText, Network, Sparkles } from "lucide-react";
import { readShowcases, videoUrl, type Showcase } from "../lib/landing";
import { defaultExamPrompt, defaultLandingPlaylist, defaultTakenotePrompt, emptyLandingContent, landingCopy, landingExtension, readLandingExperience, type LandingAssetUrls, type LandingContent, type LandingSection } from "../lib/landingExperience";
import { SurfaceTheme } from "../lib/i18n";
import LandingTheme, { isLandingDark, landingThemeStyle, type LandingThemeId } from "./LandingTheme";
import "./landing.css";

const LandingCanvasDemo = lazy(() => import("./LandingCanvasDemo"));
const LandingStudyDemo = lazy(() => import("./LandingStudyDemo"));
const LandingLab = lazy(() => import("./LandingLab"));
const LandingGeneration = lazy(() => import("./LandingGeneration"));
const LandingFiles = lazy(() => import("./LandingFiles"));
const LandingMusic = lazy(() => import("./LandingMusic"));
const LandingGallery = lazy(() => import("./LandingGallery"));

type PageProps = {
  guest?: boolean;
  draft?: { content: LandingContent; urls: LandingAssetUrls };
  navigate?: (path: string, state?: Record<string, unknown>) => void;
};

export function LandingLoading({ text = "Đang mở bản dùng thử…" }: { text?: string }) {
  return <div className="landing-surface-loading" role="status">{text}</div>;
}

function ViewportReveal({ children, canvas = false }: { children: ReactNode; canvas?: boolean }) {
  const target = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = target.current;
    if (!node || !window.IntersectionObserver) { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin:"160px 0px", threshold:0.01 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <div ref={target} className={"intro-reveal" + (canvas ? " intro-reveal-canvas" : "")} data-visible={visible}>
    {visible ? <Suspense fallback={<LandingLoading/>}>{children}</Suspense> : <div className="intro-reveal-placeholder" aria-hidden="true"/>}
  </div>;
}

function VideoNotes({ rows }: { rows: Showcase[] }) {
  const clips = rows.flatMap(row => {
    const url = videoUrl(row.media_path);
    return url ? [{ url, label:row.title, key:row.slot }] : [];
  });
  if (!clips.length) return null;
  return <div className="landing-video-notes">
    {clips.map(clip => <details key={clip.key}><summary><Clapperboard size={16}/> Video {clip.label}</summary>
      <video controls playsInline preload="none" src={clip.url} aria-label={clip.label}/></details>)}
  </div>;
}

function SectionCopy({ section, content, rows }: { section: LandingSection; content: LandingContent; rows: Showcase[] }) {
  const defaults = landingCopy[section];
  const legacy = section === "canvas" || section === "quiz" || section === "lab" ? rows.find(row => row.slot === section) : undefined;
  const copy = content.copy[section] ?? legacy ?? defaults;
  return <div className="intro-section-copy">
    <p className="landing-kicker">{defaults.label}</p><h2>{copy.title}</h2><p>{copy.description}</p>
  </div>;
}

export default function LandingPage({ draft, navigate, guest = false }: PageProps = {}) {
  const [published, setPublished] = useState<{ content: LandingContent; urls: LandingAssetUrls } | null>(null);
  const [rows, setRows] = useState<Showcase[]>([]);
  const [selected, setSelected] = useState<LandingThemeId>("pure");
  const [hover, setHover] = useState<LandingThemeId | null>(null);
  useEffect(() => {
    if (draft) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5500);
    void readLandingExperience(controller.signal).then(value => {
      if (!controller.signal.aborted) setPublished(value);
    }).catch(() => {}).finally(() => window.clearTimeout(timeout));
    void readShowcases().then(value => { if (!controller.signal.aborted) setRows(value); }).catch(() => {});
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [draft]);
  const data = draft ?? published;
  const content = data?.content ?? emptyLandingContent();
  const urls = data?.urls ?? {};
  const theme = hover ?? selected;
  const hero = content.copy.hero ?? landingCopy.hero;
  const footer = content.copy.footer ?? landingCopy.footer;
  const cover = content.assets.portrait;
  const logo = content.assets.logo;
  const cta = (label: string) => <a className="landing-cta" href="/?workspace=1" onClick={event => {
    if (navigate && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault(); navigate("/?workspace=1");
    }
  }}>{label}<ArrowRight size={17}/></a>;
  const sectionCopy = (section: LandingSection) => <SectionCopy section={section} content={content} rows={rows}/>;
  const featureAsset = content.assets.musicCover;
  return <div className="mc-intro" data-tone={isLandingDark(theme) ? "dark" : "light"} data-intro-theme={theme} style={landingThemeStyle(theme)}>
    <header className="landing-nav">
      <a href="#intro" className="landing-brand"><span>{logo && urls[logo.path] ? <img src={urls[logo.path]} alt=""/> : <Sparkles size={20}/>}</span> MindCanvas</a>
      <nav aria-label="Trang giới thiệu"><a href="#canvas">Canvas</a><a href="#quiz">Ôn tập</a><a href="#features">Khám phá</a></nav>
      {cta("Mở MindCanvas")}
    </header>
    <main className="landing-content">
      <section id="intro" className="intro-masthead">
        <div className="intro-scene" aria-hidden="true">
          <div className="intro-scene-grid"/>
          <div className="intro-float intro-float-doc"><FileText size={23}/><span>Ghi chú buổi học</span><strong>Học cách<br/>tự học.</strong><i/><i/><i/></div>
          <div className="intro-float intro-float-map"><Network size={21}/><span>Mindmap</span><div><b>Hiểu</b><b>Nhớ</b><b>Ôn</b></div></div>
          <div className="intro-float intro-float-audio"><AudioLines size={21}/><span>Tự giải thích</span><i/><i/><i/><i/><i/></div>
        </div>
        <div className="intro-masthead-copy"><p className="landing-kicker">{landingCopy.hero.label}</p>
          <h1>{hero.title.split("\n").map((line, index) => <span key={index}>{line}</span>)}</h1>
          <p>{hero.description}</p>
          <a className="intro-jump" href="#canvas">Thử canvas <ArrowDown size={17}/></a>
        </div>
        <LandingTheme selected={selected} onSelect={setSelected} onPreview={setHover} themes={content.themes}/>
      </section>

      <section id="canvas" className="intro-chapter intro-chapter-canvas">
        <div className="landing-anchor-points" aria-hidden="true"><span id="sources"/><span id="capture"/><span id="mindmap"/></div>
        {sectionCopy("canvas")}
        <ViewportReveal canvas><SurfaceTheme theme={theme === "pure" ? "light" : theme}><LandingCanvasDemo content={content} urls={urls}/></SurfaceTheme></ViewportReveal>
        <p className="intro-note">Thử kéo một tài liệu, mở một trang PDF hoặc thêm nhánh mới. Chỉnh sửa được giữ trong tab này.</p>
        <VideoNotes rows={rows.filter(row => ["canvas","sources","capture","mindmap"].includes(row.slot))}/>
      </section>

      <section id="quiz" className="intro-chapter intro-chapter-split">
        {sectionCopy("quiz")}
        <ViewportReveal><LandingStudyDemo content={content} urls={urls} /></ViewportReveal>
        <VideoNotes rows={rows.filter(row => row.slot === "quiz")}/>
      </section>

      <section id="lab" className="intro-chapter intro-chapter-split intro-inverse">
        {sectionCopy("lab")}
        <ViewportReveal><LandingLab asset={content.assets.lab} url={urls[content.assets.lab?.path ?? ""]} cover={urls[content.assets.labCover?.path ?? ""]}/></ViewportReveal>
        <VideoNotes rows={rows.filter(row => row.slot === "lab")}/>
      </section>

      <section id="takenote" className="intro-chapter intro-chapter-split">
        {sectionCopy("takenote")}
        <ViewportReveal><LandingGeneration kind="takenote" prompt={content.takenotePrompt || defaultTakenotePrompt} asset={content.assets.takenote} url={urls[content.assets.takenote?.path ?? ""]} navigate={navigate}/></ViewportReveal>
      </section>

      <section id="exam" className="intro-chapter intro-chapter-split intro-inverse">
        {sectionCopy("exam")}
        <ViewportReveal><LandingGeneration kind="exam" prompt={content.examPrompt || defaultExamPrompt} asset={content.assets.exam} url={urls[content.assets.exam?.path ?? ""]} navigate={navigate}/></ViewportReveal>
      </section>

      <section id="files" className="intro-chapter">
        {sectionCopy("files")}
        <ViewportReveal><LandingFiles content={content} urls={urls}/></ViewportReveal>
      </section>

      <section id="music" className="intro-chapter intro-chapter-split">
        {sectionCopy("music")}
        <ViewportReveal><LandingMusic playlist={content.playlist || defaultLandingPlaylist} cover={featureAsset ? urls[featureAsset.path] : undefined} preview={!!draft} guest={guest}/></ViewportReveal>
      </section>

      <section id="features" className="intro-chapter">
        {sectionCopy("features")}
        <ViewportReveal><LandingGallery features={content.features} urls={urls} navigate={navigate}/></ViewportReveal>
      </section>

      <section id="creator" className="intro-chapter intro-creator">
        <div className="intro-portrait">{cover && urls[cover.path] && landingExtension(cover) ? <img src={urls[cover.path]} alt={content.copy.creator?.title ?? landingCopy.creator.title} loading="lazy"/> : <span aria-hidden="true">VT</span>}</div>
        <div>{sectionCopy("creator")}
          <div className="intro-social">
            {content.facebook && <a href={content.facebook} target="_blank" rel="noreferrer"><Facebook size={19}/> Facebook</a>}
            {content.zalo && <a href={content.zalo} target="_blank" rel="noreferrer"><span className="intro-zalo-symbol" aria-hidden="true">Z</span> Zalo</a>}
          </div>
        </div>
      </section>
    </main>
    <footer className="intro-footer"><div><h2>{footer.title}</h2><p>{footer.description}</p></div>{cta("Mở không gian của bạn")}</footer>
  </div>;
}

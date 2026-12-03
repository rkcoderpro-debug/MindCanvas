import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Clapperboard, Facebook, Sparkles } from "lucide-react";
import { readShowcases, videoUrl, type Showcase } from "../lib/landing";
import { defaultExamPrompt, defaultTakenotePrompt, landingPlaylist, emptyLandingContent, landingCopy, landingExtension, readLandingExperience, type LandingAssetUrls, type LandingContent, type LandingSection } from "../lib/landingExperience";
import { SurfaceTheme } from "../lib/i18n";
import LandingHero from "./LandingHero";
import { useLandingScroll } from "../hooks/useLandingScroll";
import { useLandingVisibility } from "../hooks/useLandingVisibility";
import { isLandingDark, landingThemeStyle, type LandingThemeId } from "./LandingTheme";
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
  musicIsland?: ReactNode;
  draft?: { content: LandingContent; urls: LandingAssetUrls };
  navigate?: (path: string, state?: Record<string, unknown>) => void;
};

export function LandingLoading({ text = "Đang mở bản dùng thử…" }: { text?: string }) {
  return <div className="landing-surface-loading" role="status">{text}</div>;
}

function ViewportReveal({ children, variant }: {
  children: ReactNode | ((visible: boolean) => ReactNode);
  variant: "canvas" | "study" | "lab" | "takenote" | "exam" | "files" | "music" | "features";
}) {
  const { ref, near, visible, revealed } = useLandingVisibility<HTMLDivElement>();
  return <div ref={ref} className={`intro-reveal intro-stage-${variant}`} data-in-view={visible} data-revealed={revealed}>
    {near ? <Suspense fallback={<LandingLoading/>}>{typeof children === "function" ? children(visible) : children}</Suspense>
      : <div className="intro-reveal-placeholder" aria-hidden="true"/>}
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
  const {ref, revealed} = useLandingVisibility<HTMLDivElement>();
  return <div className="intro-section-copy" ref={ref} data-revealed={revealed}>
    <p className="landing-kicker">{defaults.label}</p><h2>{copy.title}</h2><p>{copy.description}</p>
  </div>;
}

export default function LandingPage({ draft, navigate, guest = false, musicIsland }: PageProps = {}) {
  const root = useRef<HTMLDivElement>(null);
  useLandingScroll(root, !draft);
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
  useLayoutEffect(() => {
    const page = root.current;
    if (draft || !page || page.parentElement?.id !== "root") return;
    const html = document.documentElement;
    const palette = getComputedStyle(page);
    const slots = { thumb:"scroll-thumb", panel:"panel", ink:"ink", muted:"muted", line:"line" };
    for (const [key, color] of Object.entries(slots)) {
      html.style.setProperty("--landing-root-" + key, palette.getPropertyValue("--intro-" + color));
    }
    return () => {
      for (const key of Object.keys(slots)) html.style.removeProperty("--landing-root-" + key);
    };
  }, [theme, draft]);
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
  const canvasTheme = theme === "pure" ? "light" : theme === "black" ? "dark" : theme;
  const neutral = theme === "pure" || theme === "black";
  return <div ref={root} className="mc-intro" data-tone={isLandingDark(theme) ? "dark" : "light"} data-intro-theme={theme} data-neutral={neutral} style={landingThemeStyle(theme)}>
    <header className="landing-nav">
      <a href="#intro" className="landing-brand"><span>{logo && urls[logo.path] ? <img src={urls[logo.path]} alt=""/> : <Sparkles size={20}/>}</span> MindCanvas</a>
      <nav aria-label="Trang giới thiệu"><a href="#canvas">Canvas</a><a href="#quiz">Ôn tập</a><a href="#features">Khám phá</a></nav>
      <div className="intro-nav-actions">{musicIsland && <div className="intro-music-slot">{musicIsland}</div>}{cta("Mở MindCanvas")}</div>
    </header>
    <main className="landing-content">
      <LandingHero title={hero.title} description={hero.description} label={landingCopy.hero.label}
        selected={selected} setSelected={setSelected} setHover={setHover} themes={content.themes}/>

      <section id="canvas" className="intro-chapter intro-chapter-canvas">
        <div className="landing-anchor-points" aria-hidden="true"><span id="sources"/><span id="capture"/><span id="mindmap"/></div>
        {sectionCopy("canvas")}
        <ViewportReveal variant="canvas">{visible => <SurfaceTheme theme={canvasTheme}>
          <LandingCanvasDemo content={content} urls={urls} visible={visible} neutral={neutral} dark={theme === "black"}/>
        </SurfaceTheme>}</ViewportReveal>
        <p className="intro-note">Thử kéo một tài liệu, mở một trang PDF hoặc thêm nhánh mới. Chỉnh sửa được giữ trong tab này.</p>
        <VideoNotes rows={rows.filter(row => ["canvas","sources","capture","mindmap"].includes(row.slot))}/>
      </section>

      <section id="quiz" className="intro-chapter intro-chapter-split">
        {sectionCopy("quiz")}
        <ViewportReveal variant="study"><LandingStudyDemo content={content} urls={urls}/></ViewportReveal>
        <VideoNotes rows={rows.filter(row => row.slot === "quiz")}/>
      </section>

      <section id="lab" className="intro-chapter intro-chapter-split intro-inverse">
        {sectionCopy("lab")}
        <ViewportReveal variant="lab"><LandingLab asset={content.assets.lab} url={urls[content.assets.lab?.path ?? ""]} cover={urls[content.assets.labCover?.path ?? ""]}/></ViewportReveal>
        <VideoNotes rows={rows.filter(row => row.slot === "lab")}/>
      </section>

      <section id="takenote" className="intro-chapter intro-chapter-split intro-chapter-creation">
        {sectionCopy("takenote")}
        <ViewportReveal variant="takenote">{visible => <LandingGeneration kind="takenote" visible={visible} prompt={content.takenotePrompt || defaultTakenotePrompt} asset={content.assets.takenote} url={urls[content.assets.takenote?.path ?? ""]} navigate={navigate}/>}</ViewportReveal>
      </section>

      <section id="exam" className="intro-chapter intro-chapter-exam">
        {sectionCopy("exam")}
        <ViewportReveal variant="exam">{visible => <LandingGeneration kind="exam" visible={visible} prompt={content.examPrompt || defaultExamPrompt} asset={content.assets.exam} url={urls[content.assets.exam?.path ?? ""]} navigate={navigate}/>}</ViewportReveal>
      </section>

      <section id="files" className="intro-chapter">
        {sectionCopy("files")}
        <ViewportReveal variant="files"><LandingFiles content={content} urls={urls}/></ViewportReveal>
      </section>

      <section id="music" className="intro-chapter intro-chapter-split">
        {sectionCopy("music")}
        <ViewportReveal variant="music">{visible => <LandingMusic visible={visible} playlist={landingPlaylist(content.playlist)} cover={featureAsset ? urls[featureAsset.path] : undefined} preview={!!draft} guest={guest}/>}</ViewportReveal>
      </section>

      <section id="features" className="intro-chapter">
        {sectionCopy("features")}
        <ViewportReveal variant="features"><LandingGallery features={content.features} urls={urls} navigate={navigate}/></ViewportReveal>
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
    <LandingFooter title={footer.title} description={footer.description}>{cta("Mở không gian của bạn")}</LandingFooter>
  </div>;
}

function LandingFooter({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const {ref, revealed} = useLandingVisibility<HTMLElement>();
  return <footer className="intro-footer" ref={ref} data-revealed={revealed}><div><h2>{title}</h2><p>{description}</p></div>{children}</footer>;
}

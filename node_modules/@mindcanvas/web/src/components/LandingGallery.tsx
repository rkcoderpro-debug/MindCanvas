import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, FileSignature, Music2, Share2, Video } from "lucide-react";
import { landingExtension, type LandingAssetUrls, type LandingFeature } from "../lib/landingExperience";

const bundled = [
  { id:"rooms", title:"Họp online", description:"Cùng giải bài và trao đổi ngay trong phòng học.", icon:Video, href:"/?workspace=1&learn=rooms" },
  { id:"music", title:"Nghe nhạc cùng nhau", description:"Duy trì một buổi học nhóm với cùng danh sách nhạc.", icon:Music2, href:"/?workspace=1&learn=rooms" },
  { id:"share", title:"Chia sẻ tài liệu", description:"Gửi tệp, quiz và flashcard để người khác có thể mở.", icon:Share2, href:"/?workspace=1&learn=shared" },
  { id:"plan", title:"Kế hoạch học", description:"Chọn điều muốn ôn cho hôm nay và theo dõi tiến độ.", icon:CalendarDays, href:"/?workspace=1&learn=plan" },
  { id:"pdf", title:"Chú thích PDF", description:"Khoanh, gạch chân và xuất một bản đã chú thích.", icon:FileSignature, href:"#files" },
  { id:"focus", title:"Phiên tập trung", description:"Chia thời gian học thành từng phiên.", icon:Clock3, href:"/?workspace=1" },
];
export default function LandingGallery({ features, urls, navigate }: { features: LandingFeature[]; urls: LandingAssetUrls; navigate?: (path: string) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const rows = features.length ? features : bundled;
  const [progress, setProgress] = useState(0);
  const [canScroll, setCanScroll] = useState(false);
  const sync = () => {
    const element = track.current;
    if (!element) return;
    const max = Math.max(0, element.scrollWidth - element.clientWidth);
    setCanScroll(max > 1);
    setProgress(max > 1 ? Math.min(1, Math.max(0, element.scrollLeft / max)) : 0);
  };
  useEffect(() => {
    sync();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    if (track.current) observer?.observe(track.current);
    window.addEventListener("resize", sync);
    return () => { observer?.disconnect(); window.removeEventListener("resize", sync); };
  }, [rows.length]);
  const move = (direction: number) => {
    const scroller = track.current;
    if (!scroller) return;
    const amount = scroller.firstElementChild?.getBoundingClientRect().width ?? 270;
    scroller.scrollBy({ left:direction * (amount + 16), behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return <div className="intro-gallery" style={{ "--intro-gallery-progress":progress } as CSSProperties}>
    {rows.length > 1 && <div className="intro-gallery-nav"><button type="button" aria-label="Tính năng trước" disabled={!canScroll || progress < .01} onClick={() => move(-1)}><ArrowLeft size={20}/></button><button type="button" aria-label="Tính năng sau" disabled={!canScroll || progress > .99} onClick={() => move(1)}><ArrowRight size={20}/></button></div>}
    <div className="intro-gallery-track" ref={track} tabIndex={0} onScroll={sync} aria-label="Các tính năng khác" data-few={rows.length < 4}>
      {rows.map((item, index) => {
        const asset = "asset" in item ? item.asset : undefined;
        const url = asset ? urls[asset.path] : undefined;
        const Icon = "icon" in item ? item.icon : FileSignature;
        return <article className="intro-feature" data-variant={index % 4} key={item.id} style={{ "--intro-card-index":Math.min(index, 5) } as CSSProperties}>
          <div className="intro-feature-media">
            {url && asset ? /^(mp4|webm)$/.test(landingExtension(asset))
              ? <video src={url} aria-label={item.title} controls playsInline preload="none"/>
              : <img src={url} alt={item.title} loading="lazy"/>
              : <Icon size={47} aria-hidden="true"/>}
          </div>
          <h3>{item.title}</h3><p>{item.description}</p>
          {item.href && <a href={item.href} aria-label={"Mở " + item.title} onClick={event => {
            if (!navigate || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
            const destination = new URL(item.href!, window.location.origin);
            if (destination.origin === window.location.origin && destination.pathname === "/" && destination.searchParams.get("workspace") === "1") {
              event.preventDefault(); navigate(destination.pathname + destination.search + destination.hash);
            }
          }}>Xem thêm <ArrowRight size={15}/></a>}
        </article>;
      })}
    </div>
    {canScroll && <div className="intro-gallery-progress" aria-hidden="true"><i/></div>}
  </div>;
}

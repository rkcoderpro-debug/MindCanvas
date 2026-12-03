import {useEffect,useState} from "react";
import {ArrowRight,FileText,Mic,Network,Pencil,Play,Sparkles} from "lucide-react";
import {readShowcases,showcases,videoUrl,type Showcase} from "../lib/landing";
import "./landing.css";

function CanvasPoster({slot}:{slot:string}) {
  if(slot==="quiz")return <div className="mc-poster mc-poster-quiz" aria-hidden="true"><div className="mc-flash"><small>FLASHCARD</small><strong>Chu kì là gì?</strong><span>Thời gian để vật thực hiện một dao động toàn phần.</span></div></div>;
  if(slot==="lab")return <div className="mc-poster mc-poster-lab" aria-hidden="true"><div className="mc-lab"><small>Dao động điều hòa</small><svg viewBox="0 0 240 75"><path d="M0 37H240" stroke="#99b0ba"/><path d="M0 37 Q15 -14 30 37 T60 37 T90 37 T120 37 T150 37 T180 37 T210 37 T240 37" stroke="#157887" strokeWidth="3" fill="none"/></svg><span>Biên độ A</span></div></div>;
  if(slot==="mindmap")return <div className="mc-poster mc-map" aria-hidden="true"><span>Dao động</span><i>Li độ</i><i>Biên độ</i><i>Chu kì</i></div>;
  return <div className={"mc-poster mc-poster-"+slot} aria-hidden="true">
    <div className="mc-paper"><FileText size={19}/><small>VẬT LÍ 11</small><strong>Dao động</strong><span>A · Biên độ</span><span>T · Chu kì</span></div>
    <div className="mc-note"><Pencil size={17}/><strong>Điều cần nhớ</strong><i>x = A cos(ωt + φ)</i></div>
    <div className="mc-branch"><Network size={18}/> Liên hệ kiến thức</div><div className="mc-audio"><Mic size={15}/> Ghi âm bài học</div>
  </div>;
}
function ShowcaseMedia({url,title,slot}:{url?:string;title:string;slot:string}){
  const [playing,setPlaying]=useState(false);
  if(url && playing)return <video controls autoPlay playsInline aria-label={title} src={url}/>;
  if(url)return <button className="mc-play" type="button" onClick={()=>setPlaying(true)} aria-label={"Xem video · "+title}><CanvasPoster slot={slot}/><span><Play size={18}/> Xem demo</span></button>;
  return <CanvasPoster slot={slot}/>;
}
export default function LandingPage() {
  const [rows,setRows]=useState<Showcase[]>([]);
  useEffect(()=>{let active=true;readShowcases().then(data=>{if(active)setRows(data)}).catch(()=>{});return()=>{active=false}},[]);
  return <main className="mc-intro"><header className="mc-nav"><a href="#canvas" className="mc-brand"><Sparkles/> MindCanvas</a><nav><a href="#sources">Khám phá</a><a href="#quiz">Công cụ học</a><a className="mc-enter" href="/?workspace=1">Mở MindCanvas <ArrowRight size={16}/></a></nav></header>
    {showcases.map((item,index)=>{
      const row=rows.find(r=>r.slot===item.slot), url=videoUrl(row?.media_path);
      const title=row?.title ?? item.title;
      return <section id={item.slot} key={item.slot} className={"mc-scene "+(index===0?"mc-hero":"")}>
        <div className="mc-copy"><small>{item.label}</small>{index===0?<h1>{title}</h1>:<h2>{title}</h2>}<p>{row?.description ?? item.description}</p>{index===0 && <a className="mc-enter" href="#sources">Khám phá canvas <ArrowRight size={18}/></a>}</div>
        <div className="mc-screen"><ShowcaseMedia key={url} url={url} title={title} slot={item.slot}/></div>
      </section>;
    })}
    <footer><strong>MindCanvas</strong><a className="mc-enter" href="/?workspace=1">Mở không gian của bạn <ArrowRight size={16}/></a></footer></main>;
}

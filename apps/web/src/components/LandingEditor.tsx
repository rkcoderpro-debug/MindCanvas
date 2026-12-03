import {useEffect,useState} from "react";
import {publishLandingShowcase} from "../lib/api";
import {LANDING_PAGE_HREF} from "../lib/landingRoute";
import LandingLabEditor from "./LandingLabEditor";
import LandingExperienceEditor from "./LandingExperienceEditor";
import {readShowcases,showcases,videoUrl,type Showcase} from "../lib/landing";
import "./landing.css";

export default function LandingEditor() {
  return <LandingExperienceEditor legacy={<LegacyLandingEditor/>}/>;
}
function LegacyLandingEditor(){
  const [rows,setRows]=useState<Showcase[]>([]),[ready,setReady]=useState(false),[failure,setFailure]=useState(false),[reload,setReload]=useState(0);
  const [index,setIndex]=useState(0);
  useEffect(()=>{let active=true;setFailure(false);readShowcases().then(data=>{if(active){setRows(data);setReady(true)}}).catch(()=>{if(active)setFailure(true)});return()=>{active=false}},[reload]);
  if(!ready)return <p>{failure?<button onClick={()=>setReload(n=>n+1)}>Tải lại nội dung trang giới thiệu</button>:"Đang tải các khung showcase…"}</p>;
  const item=showcases[index];
  return <>
    <SlotEditor key={item.slot} index={index} select={setIndex} row={rows.find(r=>r.slot===item.slot)} published={row=>setRows(list=>[...list.filter(r=>r.slot!==row.slot),row])}/>
    {item.slot === "lab" && <LandingLabEditor/>}
  </>;
}
function SlotEditor({index,select,row,published}:{index:number;select:(n:number)=>void;row?:Showcase;published:(r:Showcase)=>void}){
  const item=showcases[index];
  const [title,setTitle]=useState(row?.title??item.title),[description,setDescription]=useState(row?.description??item.description);
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  useEffect(()=>{if(!file){setPreview("");return}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url)},[file]);
  const src=preview||videoUrl(row?.media_path);
  return <form className="mc-edit" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setNotice("");try{
    const body=new FormData();body.set("title",title);body.set("description",description);if(file)body.set("video",file);
    published(await publishLandingShowcase(item.slot,body));setNotice("Đã đăng. Khách mở trang sẽ thấy nội dung mới.");
  }catch(err){setNotice(err instanceof Error?err.message:"Đăng thất bại.")}finally{setBusy(false)}}}>
    <h2>Biên tập trang giới thiệu</h2><a href={LANDING_PAGE_HREF} target="_blank" rel="noreferrer">Xem trang công khai ↗</a>
    <label>Khung showcase<select disabled={busy} value={index} onChange={e=>select(Number(e.target.value))}>{showcases.map((s,i)=><option value={i} key={s.slot}>{i+1}. {s.label}</option>)}</select></label>
    <p><strong>Gợi ý quay</strong><br/>{item.shot}</p>
    <label>Tiêu đề<input required maxLength={90} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Mô tả<textarea required maxLength={400} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <label>Video · MP4 hoặc WebM · tối đa 40 MB<input type="file" disabled={busy} accept="video/mp4,video/webm" onChange={e=>{const selected=e.target.files?.[0];if(selected && selected.size>41943040){e.target.value="";setFile(null);setNotice("Video vượt quá 40 MB.");return}setFile(selected??null);setNotice("")}}/></label>
    {src && <video key={src} src={src} controls playsInline preload="metadata" aria-label="Xem trước video"/>}
    <button className="primary-button" disabled={busy||!title.trim()||!description.trim()}>{busy?"Đang đăng…":"Đăng khung này"}</button><span role="status">{notice}</span>
  </form>;
}

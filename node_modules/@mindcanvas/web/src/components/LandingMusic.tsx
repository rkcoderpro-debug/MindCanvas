import { useState } from "react";
import { AudioLines, Link2, Pause, Play } from "lucide-react";
import { useOptionalMusic } from "./MusicPlayer";
import { useLandingTyping } from "../hooks/useLandingTyping";
import { rememberLandingPlaylist } from "../lib/landingHandoff";
import { parseMusicLink } from "../lib/musicStorage";

export default function LandingMusic({ playlist, cover, preview = false, guest = false, visible = true }: { playlist: string; cover?: string; preview?: boolean; guest?: boolean; visible?: boolean }) {
  return <LandingMusicForm key={playlist} playlist={playlist} cover={cover} preview={preview} guest={guest} visible={visible}/>;
}
function LandingMusicForm({ playlist, cover, preview, guest, visible }: { playlist: string; cover?: string; preview: boolean; guest: boolean; visible: boolean }) {
  const music = useOptionalMusic();
  const typing = useLandingTyping(playlist, 19, visible, true);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState("");
  const active = music?.activeTrack;
  const parsed = parseMusicLink(typing.value);
  const current = music && added && active && parseMusicLink(active.url ?? "")?.embedUrl === parsed?.embedUrl;
  return <div className="intro-music">
    <div className="intro-music-art" aria-hidden="true" data-playing={!!(current && music?.playing)}>{cover ? <img src={cover} alt="" loading="lazy"/> : <AudioLines size={64}/>}</div>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!music || preview || music.busy) return;
      setError("");
      if (!parsed) { setError("Nhập liên kết YouTube, YouTube Music, Spotify hoặc SoundCloud hợp lệ."); return; }
      music.setHidden(false);
      music.setYoutubeMinimized(false);
      const saved = await music.addOnline(parsed.url!, undefined, true, parsed.isPlaylist && (parsed.source === "youtube" || parsed.source === "youtube-music"));
      if (saved && guest) rememberLandingPlaylist(parsed.url!);
      setAdded(saved);
    }}>
      <label className="intro-field"><span>Liên kết nhạc hoặc playlist {typing.typing && <i className="intro-caret" aria-hidden="true"/>}</span><input {...typing.input} type="url" required placeholder="https://…" inputMode="url" maxLength={1800}/></label>
      <div className="intro-studio-actions">
        <button className="intro-text-button" type="button" onClick={typing.fill}><Link2 size={15}/> Dùng link mẫu</button>
        <button className="landing-cta" type="submit" disabled={!music || music.busy || preview || !typing.complete && !parsed}><Play size={16}/> {music?.busy ? "Đang thêm…" : "Thêm và phát"}</button>
      </div>
      {preview && <p className="intro-note">Phát nhạc khả dụng từ trang công khai.</p>}
      {(error || music?.error) && <p role="alert" className="intro-note">{error || music?.error}</p>}
      {current && active.isPlaylist && music.youtubeNote && !music.pending && <a className="intro-text-button" href={active.url} target="_blank" rel="noreferrer">Mở playlist trên YouTube</a>}
      {current && <div className="intro-music-now" role="status"><strong>{music.nowPlayingTitle}</strong>
        <button className="secondary-button" type="button" aria-label={music.playing ? "Tạm dừng" : "Phát nhạc"} onClick={() => music.playing ? music.pause() : music.play()}>
          {music.playing ? <Pause size={16}/> : <Play size={16}/>}</button>
        <small>{music.youtubeNote || (music.playing ? "Đang phát · Đã lưu trong Nhạc tự học" : "Đã thêm vào Nhạc tự học")}</small>
      </div>}
    </form>
    {current && (music.youtubeOpen || music.linkOpen) && <div className="intro-player-slot" ref={music.setPlayerSlot} aria-label="Trình phát nhúng"/>}
  </div>;
}

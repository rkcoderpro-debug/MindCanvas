import { useState } from "react";
import Dialog from "./Dialog";
import { useOptionalMusic } from "./MusicPlayer";
import { forgetLandingPlaylist, readLandingPlaylist } from "../lib/landingHandoff";
import { parseMusicLink } from "../lib/musicStorage";

export default function LandingMusicTransfer() {
  const [url, setUrl] = useState(readLandingPlaylist);
  const music = useOptionalMusic();
  if (!url || !parseMusicLink(url) || !music) return null;
  const dismiss = () => { forgetLandingPlaylist(); setUrl(null); };
  return <Dialog title="Giữ playlist vừa thử?" onClose={dismiss}>
    <p>Thêm playlist từ trang giới thiệu vào mục Nhạc tự học của tài khoản này.</p>
    <div className="actions"><button type="button" className="secondary-button" onClick={dismiss}>Để sau</button>
      <button type="button" className="primary-button" disabled={music.busy} onClick={async () => {
        if (await music.addOnline(url)) dismiss();
      }}>Lưu playlist</button></div>
    {music.error && <p role="alert">{music.error}</p>}
  </Dialog>;
}

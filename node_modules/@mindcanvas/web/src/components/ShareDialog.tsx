import type { AccountPlan } from "../lib/account";
import type { CanvasEmbed } from "@mindcanvas/shared";
import { WorkspaceShareButton,WorkspaceShareSettings } from "./WorkspaceShareDialog";
import { shareErrorText } from "../lib/workspaceSharing";
import { BackButton } from "./PageNavigation";
import { useEffect, useRef, useState } from "react";
import { Check, Clipboard, Mail, Share2, Shield, Trash2, UserPlus, Users } from "lucide-react";
import { useLanguage } from "../lib/i18n";
import { isIOSDevice } from "../lib/canvasInput";
import { canUseNativeShare, copyTextWithFallback, shareProjectLink } from "../lib/share";
import { listConnections, type Connection } from "../lib/connections";
import {
  createProjectInvitation,
  inviteProjectFriend,
  listProjectInvitations,
  listProjectMembers,
  removeProjectMember,
  revokeProjectInvitation,
  setProjectMemberRole,
  type ProjectInvitation,
  type ProjectMember,
} from "../lib/collaboration";

type Props = {
  accountPlan?: AccountPlan;
  attachmentEmbeds?:CanvasEmbed[];
  prepareSharing?:()=>Promise<void>;
  prepareAttachment?:(embed:CanvasEmbed)=>Promise<string>;
  shellBack?: boolean; projectId: string; title: string; onClose: () => void; isAuthenticated?: boolean; onSignIn?: () => void };

export default function ShareDialog({ projectId, title, onClose, isAuthenticated = true, onSignIn, attachmentEmbeds,prepareSharing,prepareAttachment,shellBack,accountPlan }: Props) {
  const { t, language } = useLanguage();
  const tr = (vi: string, en: string) => language === "vi" ? vi : en;
  const linkInput = useRef<HTMLInputElement>(null);
  const iosDevice = isIOSDevice();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [invitations, setInvitations] = useState<ProjectInvitation[]>([]);
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [friends, setFriends] = useState<Connection[] | null>(null);
  const [friendId, setFriendId] = useState("");
  const [friendRole, setFriendRole] = useState<ProjectMember["role"]>("viewer");
  const [friendLoadFailed, setFriendLoadFailed] = useState(false);
  const [friendLoadAttempt, setFriendLoadAttempt] = useState(0);
  const [friendNotice, setFriendNotice] = useState("");
  const friendWrite = useRef(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [nextMembers, nextInvitations] = await Promise.all([listProjectMembers(projectId), listProjectInvitations(projectId)]);
      setMembers(nextMembers);
      setInvitations(nextInvitations);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("shareLoadError"));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      setMembers([]);
      setInvitations([]);
      return;
    }
    void load();
  }, [projectId, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    setFriendLoadFailed(false);
    void listConnections().then(rows => { if (active) setFriends(rows); })
      .catch(() => { if (active) setFriendLoadFailed(true); });
    return () => { active = false; };
  }, [projectId, isAuthenticated, friendLoadAttempt]);

  const inviteFriend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!friendId || working || friendWrite.current) return;
    friendWrite.current = true;
    setWorking(true);
    setFriendNotice("");
    setError("");
    try {
      if (prepareSharing) await prepareSharing();
      await inviteProjectFriend(projectId, friendId, friendRole);
      setFriendNotice(tr("Đã gửi lời mời vào Thông báo của bạn bè.", "Invitation sent to your friend's notifications."));
      setFriendId("");
      await load();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      setError(code === "CONNECTION_REQUIRED"
        ? tr("Hai tài khoản cần đang kết nối với nhau.", "The accounts must be connected.")
        : code === "PROJECT_FRIEND_ALREADY_MEMBER"
          ? tr("Người này đã có quyền truy cập. Hãy đổi quyền trong danh sách thành viên.", "This person already has access. Change their role in the members list.")
          : code || t("shareInviteError"));
    } finally {
      friendWrite.current = false;
      setWorking(false);
    }
  };

  const copy = async (value: string) => {
    setError("");
    const success = await copyTextWithFallback(value, linkInput.current);
    if (success) {
      setCopied(true);
      setShared(false);
      window.setTimeout(() => setCopied(false), 1800);
      return;
    }
    setError(t("shareCopyError"));
  };

  const share = async (value: string) => {
    setError("");
    const result = await shareProjectLink(value, title, t("shareProjectHint"));
    if (result === "shared") {
      setShared(true);
      setCopied(false);
      window.setTimeout(() => setShared(false), 1800);
      return;
    }
    if (result === "cancelled") return;
    await copy(value);
  };

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;
    setWorking(true);
    setError("");
    setInviteUrl("");
    try {
      const result = await createProjectInvitation(projectId, email, role);
      setInviteUrl(result.url);
      setEmail("");
      setInvitations(items => [result.invitation, ...items.filter(item => item.email !== result.invitation.email)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("shareInviteError"));
    } finally {
      setWorking(false);
    }
  };

  const updateRole = async (member: ProjectMember, nextRole: "editor" | "viewer") => {
    setWorking(true);
    setError("");
    try {
      await setProjectMemberRole(projectId, member.userId, nextRole);
      setMembers(items => items.map(item => item.userId === member.userId ? { ...item, role: nextRole } : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("shareUpdateError"));
    } finally {
      setWorking(false);
    }
  };

  const remove = async (member: ProjectMember) => {
    setWorking(true);
    setError("");
    try {
      await removeProjectMember(projectId, member.userId);
      setMembers(items => items.filter(item => item.userId !== member.userId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("shareUpdateError"));
    } finally {
      setWorking(false);
    }
  };

  const revoke = async (invitation: ProjectInvitation) => {
    setWorking(true);
    setError("");
    try {
      await revokeProjectInvitation(invitation.id);
      setInvitations(items => items.map(item => item.id === invitation.id ? { ...item, status: "revoked" } : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("shareUpdateError"));
    } finally {
      setWorking(false);
    }
  };
  const [attachment,setAttachment]=useState<{id:string;title:string}|null>(null);
  const [attachmentError,setAttachmentError]=useState("");
  const [attachmentBusy,setAttachmentBusy]=useState(false);
  const [attachmentNotice,setAttachmentNotice]=useState("");
  return <section className="share-page" aria-labelledby="share-page-title">
    <header className="share-page-header">
      <div className="share-page-title-group">
        {!shellBack && <BackButton className="share-page-back" onClick={onClose}>{language === "vi" ? "Về canvas" : "Back to canvas"}</BackButton>}
        <div>
          <p className="eyebrow">{t("shareProject")}</p>
          <h1 id="share-page-title">{t("shareProject")}</h1>
          <p>{t("shareProjectHint")}</p>
        </div>
      </div>
      {!shellBack && <button type="button" className="secondary-button share-page-close" onClick={onClose}>{t("close")}</button>}
    </header>
    {isAuthenticated&&<div className="share-dialog">
      <section className="workspace-share-block">
        <h2><Users size={18}/> {tr("Mời bạn bè", "Invite friends")}</h2>
        {friendLoadFailed ? <div className="workspace-share-friend-error">
          <span role="status">{tr("Chưa tải được danh sách bạn bè.", "Could not load friends.")}</span>
          <button type="button" className="secondary-button" onClick={() => setFriendLoadAttempt(attempt => attempt + 1)}>{t("retry")}</button>
        </div> : !friends ? <p role="status">{t("loading")}</p>
          : !friends.some(friend => !members.some(member => member.userId === friend.peer_id))
            ? <p>{tr("Chưa có bạn bè để mời thêm. Bạn có thể kết nối trong Không gian học tập.", "There are no more friends to invite. You can connect in the Learning Hub.")}</p>
            : <form className="share-invite-form" onSubmit={inviteFriend}>
              <label>{tr("Bạn bè", "Friend")}<select required value={friendId} disabled={working} onChange={event => setFriendId(event.target.value)}>
                <option value="">{tr("Chọn bạn bè", "Choose a friend")}</option>
                {friends.filter(friend => !members.some(member => member.userId === friend.peer_id))
                  .map(friend => <option key={friend.peer_id} value={friend.peer_id}>{friend.display_name}</option>)}
              </select></label>
              <label>{t("sharePermission")}<select value={friendRole} disabled={working} onChange={event => setFriendRole(event.target.value as ProjectMember["role"])}>
                <option value="viewer">{t("shareViewer")}</option><option value="editor">{t("shareEditor")}</option>
              </select></label>
              <button className="primary-button" disabled={working || !friendId}><UserPlus size={17}/>{t("sendInvite")}</button>
            </form>}
        {friendNotice && <p role="status">{friendNotice}</p>}
      </section>
      <WorkspaceShareSettings item={{kind:"canvas",id:projectId,title}} prepare={prepareSharing}/>
      {!!attachmentEmbeds?.length&&prepareAttachment&&<section className="workspace-share-block">
        <h2>{language==="vi"?"Chia sẻ riêng tài liệu đính kèm":"Share an attachment separately"}</h2>
        {prepareSharing&&<button type="button" className="secondary-button" disabled={attachmentBusy} onClick={()=>{
          setAttachmentBusy(true);setAttachmentError("");setAttachmentNotice("");
          void prepareSharing().then(()=>setAttachmentNotice(language==="vi"?"Đã đồng bộ tài liệu đính kèm.":"Attachments synced."))
            .catch(error=>setAttachmentError(shareErrorText(error,language==="vi"))).finally(()=>setAttachmentBusy(false));
        }}>{language==="vi"?"Đồng bộ tất cả tài liệu":"Sync all attachments"}</button>}
        {attachmentEmbeds.map(embed=><button key={embed.id} type="button" className="secondary-button" disabled={attachmentBusy} onClick={()=>{
          setAttachmentBusy(true);setAttachmentError("");setAttachment(null);
          void prepareAttachment(embed).then(id=>setAttachment({id,title:embed.fileName||embed.title||"document"}))
            .catch(error=>setAttachmentError(shareErrorText(error,language==="vi"))).finally(()=>setAttachmentBusy(false));
        }}>{embed.fileName||embed.title||"document"}</button>)}
        {attachmentBusy&&<p role="status">{t("loading")}</p>}
        {attachmentError&&<p role="alert">{attachmentError}</p>}
        {attachmentNotice&&<p role="status">{attachmentNotice}</p>}
        {attachment&&<WorkspaceShareButton key={attachment.id} item={{kind:"file",...attachment}} friends={{plan:accountPlan}}/>}
      </section>}
    </div>}
    <div className="share-dialog">
      <div className="share-project-heading"><Users size={22}/><div><strong>{title}</strong><small>{t("shareProjectHint")}</small></div></div>
      {!isAuthenticated ? <div className="share-auth-box"><strong>{t("shareLoginRequired")}</strong><p>{t("accountHint")}</p><button type="button" className="primary-button" disabled={!onSignIn} onClick={onSignIn}><UserPlus size={17}/>{t("login")}</button></div> : <>
        <form className="share-invite-form" onSubmit={invite}>
          <label><Mail size={16}/>{t("shareEmail")}<input type="email" required autoFocus value={email} onChange={event => setEmail(event.target.value)} placeholder="name@example.com"/></label>
          <label><Shield size={16}/>{t("sharePermission")}<select value={role} onChange={event => setRole(event.target.value as "editor" | "viewer")}><option value="editor">{t("shareEditor")}</option><option value="viewer">{t("shareViewer")}</option></select></label>
          <button className="primary-button" disabled={working || !email.trim()}><UserPlus size={17}/>{working ? t("sharing") : t("sendInvite")}</button>
        </form>
        {inviteUrl && <div className="share-link-box"><div><strong>{t("shareLinkReady")}</strong><small>{t("shareLinkHint")}</small></div><input ref={linkInput} aria-label={t("shareLinkReady")} readOnly value={inviteUrl}/><div className="share-link-actions">{iosDevice && canUseNativeShare() && <button type="button" className="secondary-button" onClick={() => void share(inviteUrl)}>{shared ? <Check size={16}/> : <Share2 size={16}/>} {shared ? t("shareSent") : t("shareWithDevice")}</button>}<button type="button" className="secondary-button" onClick={() => void copy(inviteUrl)}>{copied ? <Check size={16}/> : <Clipboard size={16}/>} {copied ? t("shareCopied") : t("copyLink")}</button></div></div>}
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {isAuthenticated && <>
        <section className="share-list-section"><h2>{t("shareMembers")}</h2>{loading ? <p>{t("loading")}</p> : !members.length ? <p>{t("shareNoMembers")}</p> : <ul className="share-list">{members.map(member => <li key={member.userId}><span className="share-member-avatar">{member.avatarUrl ? <img src={member.avatarUrl} alt=""/> : (member.displayName[0] ?? "M").toUpperCase()}</span><span className="share-member-copy"><strong>{member.displayName}</strong><small>{member.email}</small></span><select disabled={working} value={member.role} onChange={event => void updateRole(member, event.target.value as "editor" | "viewer")}><option value="editor">{t("shareEditor")}</option><option value="viewer">{t("shareViewer")}</option></select><button type="button" className="icon-button danger" aria-label={t("removeMember")} title={t("removeMember")} disabled={working} onClick={() => void remove(member)}><Trash2 size={16}/></button></li>)}</ul>}</section>
        {!!invitations.length && <section className="share-list-section"><h2>{t("shareInvitations")}</h2><ul className="share-list">{invitations.map(invitation => <li key={invitation.id}><Mail size={17}/><span className="share-member-copy"><strong>{invitation.email}</strong><small>{t(invitation.status === "pending" ? "sharePending" : invitation.status === "accepted" ? "shareAccepted" : invitation.status === "declined" ? "shareDeclined" : invitation.status === "expired" ? "shareExpired" : "shareRevoked")} · {new Date(invitation.expiresAt).toLocaleDateString()}</small></span><span className="share-role">{invitation.role === "editor" ? t("shareEditor") : t("shareViewer")}</span>{invitation.status === "pending" && <button type="button" className="icon-button danger" aria-label={t("revokeInvite")} title={t("revokeInvite")} disabled={working} onClick={() => void revoke(invitation)}><Trash2 size={16}/></button>}</li>)}</ul></section>}
      </>}
      <footer className="actions share-page-actions"><button type="button" className="secondary-button" onClick={onClose}>{t("close")}</button></footer>
    </div>
  </section>;
}

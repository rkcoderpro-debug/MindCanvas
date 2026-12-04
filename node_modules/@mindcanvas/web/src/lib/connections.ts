import { getCurrentSession, supabase } from "./supabase";
import { hashInvitationToken, normalizeInviteEmail } from "./collaboration";
import { normalizedUsername, signProfileAvatars } from "./accountProfile";
import type { LearningKind } from "./learningShare";

export type Connection = {
  peer_id: string; display_name: string; unread_count: number; connected_at: string; avatar?: string;
  lastMessage?: { at: string; body: string; kind: LearningKind | null; title: string | null; outgoing: boolean };
};
export type ConnectionInvitation = { id: string; sender_id: string; sender_name: string; recipient_email: string | null; recipient_username?: string | null; token_hash: string; status: string; expires_at: string; outgoing: boolean };
export type UsernameConnection = {
  peer_id: string; username: string; display_name: string;
  relationship: "available" | "connected" | "incoming" | "outgoing";
};
export type BlockedConnection = { peer_id: string; display_name: string; blocked_at: string };
export type DirectMessage = { id: string; sender_id: string; recipient_id: string; body: string; resource_kind: LearningKind | null; resource_id: string | null; resource_title: string | null; workspace_file_token?: string | null; workspace_folder_card?: boolean; created_at: string };

function client() {
  if (!supabase) throw new Error("Cần cấu hình cloud để dùng kết nối.");
  return supabase;
}
function checked<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
  if (result.error) {
    if (result.error.code === "PGRST202" || /schema cache|could not find the function/i.test(result.error.message))
      throw new Error("Chưa chạy migration 0026_v5_15_0_connections_messages.sql trên Supabase.");
    throw new Error(result.error.message);
  }
  return result.data;
}
function connectionToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function normalizeConnectionUsername(value: string) {
  return normalizedUsername(value).replace(/^@/, "");
}

function checkedUsername<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
  if (result.error?.code === "PGRST202" || result.error?.code === "42883") {
    throw new Error("Tìm bạn theo tên người dùng cần migration 0055 trên Supabase.");
  }
  if (result.error?.message === "INVITATION_ALREADY_EXISTS") throw new Error("Hai bạn đã kết nối hoặc đang có lời mời. Hãy làm mới kết quả.");
  if (result.error?.message === "CONNECTION_UNAVAILABLE") throw new Error("Không thể gửi lời mời đến tài khoản này.");
  if (result.error?.message === "INVITATION_RATE_LIMIT") throw new Error("Bạn đã dùng hết số lượt mời hôm nay.");
  return checked(result);
}

export async function findConnectionUsername(value: string): Promise<UsernameConnection | null> {
  const username = normalizeConnectionUsername(value);
  if (!/^[a-z0-9][a-z0-9_]{2,23}$/.test(username)) return null;
  const rows = checkedUsername(await client().rpc("find_connection_username", { p_username: username }));
  return (rows?.[0] ?? null) as UsernameConnection | null;
}

export async function inviteConnectionUsername(person: UsernameConnection): Promise<void> {
  checkedUsername(await client().rpc("invite_connection_username", {
    p_username: person.username, p_peer: person.peer_id, p_hash: await hashInvitationToken(connectionToken()),
  }));
}

export async function createConnectionInvitation(email: string) {
  const token = connectionToken();
  checked(await client().rpc("create_connection_invitation", { p_email: email.trim() ? normalizeInviteEmail(email) : null, p_hash: await hashInvitationToken(token) }));
  const link = new URL(window.location.href);
  link.search = "";
  link.searchParams.set("connection_invite", token);
  return link.toString();
}
export async function respondConnectionInvitation(tokenOrHash: string, action: "accepted" | "declined", alreadyHashed = false) {
  const hash = alreadyHashed ? tokenOrHash : await hashInvitationToken(tokenOrHash.trim());
  checked(await client().rpc("respond_connection_invitation", { p_hash: hash, p_action: action }));
}
export async function listConnections(includePreview = false): Promise<Connection[]> {
  let result = await client().rpc(includePreview ? "list_connection_inbox" : "list_connections_with_profile");
  if (includePreview && (result.error?.code === "PGRST202" || result.error?.code === "42883")) result = await client().rpc("list_connections_with_profile");
  if (result.error?.code === "PGRST202") return (checked(await client().rpc("list_connections")) ?? []) as Connection[];
  const people = (checked(result) ?? []) as Array<Connection & {
    avatar_url?: string | null; avatar_slot?: number | null; avatar_revision?: string | null;
    last_message_at?: string | null; last_message_body?: string | null; last_resource_kind?: LearningKind | null;
    last_resource_title?: string | null; last_message_outgoing?: boolean | null;
  }>;
  const urls = await signProfileAvatars(people.map(person => ({ ...person, id: person.peer_id })));
  return people.map(row => ({
    peer_id: row.peer_id, display_name: row.display_name, unread_count: Number(row.unread_count), connected_at: row.connected_at, avatar: urls.get(row.peer_id),
    lastMessage: row.last_message_at ? { at: row.last_message_at, body: row.last_message_body ?? "", kind: row.last_resource_kind ?? null, title: row.last_resource_title ?? null, outgoing: row.last_message_outgoing === true } : undefined,
  }));
}
export async function listConnectionInvitations(): Promise<ConnectionInvitation[]> {
  const db = client();
  let result = await db.rpc("list_connection_invitations_with_usernames");
  if (result.error?.code === "PGRST202" || result.error?.code === "42883") result = await db.rpc("list_connection_invitations");
  return (checked(result) ?? []) as ConnectionInvitation[];
}
export async function cancelConnectionInvitation(id: string) {
  checked(await client().rpc("cancel_connection_invitation", { p_id: id }));
}
export async function listDirectMessages(peerId: string, before?: Pick<DirectMessage, "created_at" | "id">): Promise<DirectMessage[]> {
  const session = await getCurrentSession();
  if (!session) throw new Error("Hãy đăng nhập để xem tin nhắn.");
  const ownId = session.user.id;
  const cursor = before ? `,or(created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id}))` : "";
  const columns = "id,sender_id,recipient_id,body,resource_kind,resource_id,resource_title,created_at";
  const list = (fields: string) => client().from("direct_messages").select(fields)
    .or(`and(sender_id.eq.${ownId},recipient_id.eq.${peerId}${cursor}),and(sender_id.eq.${peerId},recipient_id.eq.${ownId}${cursor})`)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
  const missingColumn = (code?: string) => code === "42703" || code === "PGRST204";
  let result = await list(columns + ",workspace_file_token,workspace_folder_card");
  if (missingColumn(result.error?.code)) result = await list(columns + ",workspace_file_token");
  if (missingColumn(result.error?.code)) result = await list(columns);
  return checked(result) as unknown as DirectMessage[];
}
export async function sendDirectMessage(peerId: string, body: string, kind?: LearningKind, resourceId?: string) {
  if (!body.trim() && !resourceId) throw new Error("Nhập tin nhắn hoặc chọn học liệu để gửi.");
  checked(await client().rpc("send_direct_message", { p_peer: peerId, p_body: body.trim(), p_kind: kind ?? null, p_resource_id: resourceId ?? null }));
}
export async function markDirectMessagesRead(peerId: string) {
  checked(await client().rpc("mark_direct_messages_read", { p_peer: peerId }));
}
export async function removeConnection(peerId: string) {
  checked(await client().rpc("remove_connection", { p_peer: peerId }));
}
export async function blockConnection(peerId: string) {
  checked(await client().rpc("block_connection", { p_peer: peerId }));
}
export async function listBlockedConnections(): Promise<BlockedConnection[]> {
  return checked(await client().rpc("list_blocked_connections")) as BlockedConnection[];
}
export async function unblockConnection(peerId: string) {
  checked(await client().rpc("unblock_connection", { p_peer: peerId }));
}
export async function reportConnection(peerId: string, reason: string) {
  checked(await client().rpc("report_connection", { p_peer: peerId, p_reason: reason }));
}

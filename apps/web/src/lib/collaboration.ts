import type { BoardState } from "@mindcanvas/shared";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getCurrentSession, requestTimeoutSignal, supabase } from "./supabase";
import { canvasMediaTransport, isCompactCanvas, unpackCloudCanvas } from "./canvasCloudMedia";

export type CollaborationRole = "owner" | "editor" | "viewer";
export type ProjectMember = {
  userId: string;
  role: Exclude<CollaborationRole, "owner">;
  displayName: string;
  avatarUrl: string;
  email: string;
  createdAt: string;
};
export type ProjectInvitation = {
  id: string;
  projectId: string;
  email: string;
  role: Exclude<CollaborationRole, "owner">;
  status: "pending" | "accepted" | "declined" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
};
export type IncomingProjectInvitation = ProjectInvitation & {
  projectTitle: string;
  inviterId: string;
  inviterName: string;
};
export type CollaborationUpdate = {
  assetFormat?: 2;
  projectId: string;
  board: BoardState;
  revision?: number;
  title?: string;
  folderId?: string | null;
  updatedAt?: string;
};

export type ProjectPresence = {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  role: CollaborationRole;
  color: string;
};

const COLLABORATION_RPC_MIGRATION_HINT =
  "Không tìm thấy RPC chia sẻ trên Supabase (PGRST202). Hãy chạy lần lượt supabase/migrations/0011_v4_4_collaboration.sql, 0012_v4_5_1_share_rpc_repair.sql, 0013_v4_5_1_runtime_repairs.sql, 0014_v4_5_9_share_inbox_pricing.sql và 0016_v4_5_9_share_rpc_ambiguity_repair.sql trên đúng project Supabase của Render, sau đó tải lại ứng dụng.";
const COLLABORATION_RPC_RUNTIME_HINT =
  "RPC chia sẻ đang bị tham chiếu project_id mơ hồ (42702). Hãy chạy supabase/migrations/0016_v4_5_9_share_rpc_ambiguity_repair.sql trên đúng project Supabase của Render, rồi tải lại ứng dụng.";

/** Convert PostgREST's opaque missing-function error into an actionable message. */
export function collaborationRpcError(error: unknown): Error {
  const candidate = error as { code?: unknown; message?: unknown; details?: unknown } | null;
  const code = typeof candidate?.code === "string" ? candidate.code : "";
  const message = typeof candidate?.message === "string" ? candidate.message : "";
  const details = typeof candidate?.details === "string" ? candidate.details : "";
  const raw = `${code} ${message} ${details}`;
  if (code === "PGRST202" && /project_(invitation|members)/i.test(raw)) return new Error(COLLABORATION_RPC_MIGRATION_HINT);
  if (code === "42702" && /project_id/i.test(raw)) return new Error(COLLABORATION_RPC_RUNTIME_HINT);
  if (error instanceof Error) return error;
  return new Error(message || "Không thể hoàn tất thao tác cộng tác.");
}

function requireClient() {
  if (!supabase) throw new Error("Supabase chưa được cấu hình.");
  return supabase;
}

async function requireSession() {
  const session = await getCurrentSession();
  if (!session) throw new Error("Bạn cần đăng nhập để dùng tính năng chia sẻ.");
  return session;
}

export function normalizeInviteEmail(value: string) {
  return value.trim().toLocaleLowerCase();
}

export async function hashInvitationToken(token: string) {
  if (typeof crypto?.subtle?.digest !== "function") throw new Error("Trình duyệt không hỗ trợ tạo link mời an toàn.");
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function invitationUrl(projectId: string, token: string, origin = typeof window === "undefined" ? "" : window.location.origin) {
  const url = new URL(origin || "http://localhost", origin || "http://localhost");
  url.searchParams.set("invite", token);
  url.searchParams.set("project", projectId);
  return origin ? url.toString() : url.pathname + url.search;
}

export async function createProjectInvitation(projectId: string, email: string, role: Exclude<CollaborationRole, "owner">, expiresInDays = 7) {
  const client = requireClient();
  await requireSession();
  const token = randomToken();
  const tokenHash = await hashInvitationToken(token);
  const expiresAt = new Date(Date.now() + Math.min(Math.max(expiresInDays, 1), 14) * 86400000).toISOString();
  const { data, error } = await client.rpc("create_project_invitation", {
    p_project_id: projectId,
    p_email: normalizeInviteEmail(email),
    p_role: role,
    p_token_hash: tokenHash,
    p_expires_at: expiresAt,
  });
  if (error) throw collaborationRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id) throw new Error("Supabase không trả về lời mời hợp lệ.");
  return { invitation: invitationFromRow(row), url: invitationUrl(projectId, token) };
}

export async function inviteProjectFriend(projectId: string, peerId: string, role: ProjectMember["role"]) {
  const client = requireClient();
  await requireSession();
  const { error } = await client.rpc("invite_project_friend", {
    p_project_id: projectId,
    p_peer_id: peerId,
    p_role: role,
  });
  if (error?.code === "PGRST202") throw new Error("Cần chạy migration 0057 để mời bạn bè vào Canvas.");
  if (error) throw collaborationRpcError(error);
}

function invitationFromRow(row: any): ProjectInvitation {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    email: typeof row.email === "string" ? row.email : "",
    role: row.role === "editor" ? "editor" : "viewer",
    status: ["accepted", "declined", "revoked", "expired"].includes(row.status) ? row.status : "pending",
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
  };
}

function memberFromRow(row: any): ProjectMember {
  return {
    userId: String(row.user_id),
    role: row.role === "editor" ? "editor" : "viewer",
    displayName: typeof row.display_name === "string" && row.display_name ? row.display_name : String(row.email ?? "Member"),
    avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : "",
    email: typeof row.email === "string" ? row.email : "",
    createdAt: String(row.created_at),
  };
}

export async function listProjectMembers(projectId: string) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("list_project_members", { p_project_id: projectId });
  if (error) throw collaborationRpcError(error);
  return (data ?? []).map(memberFromRow);
}

export async function listProjectInvitations(projectId: string) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("list_project_invitations", { p_project_id: projectId });
  if (error) throw collaborationRpcError(error);
  return (data ?? []).map(invitationFromRow);
}

export async function revokeProjectInvitation(invitationId: string) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("revoke_project_invitation", { p_invitation_id: invitationId });
  if (error) throw collaborationRpcError(error);
  if (!data) throw new Error("Lời mời đã được dùng hoặc không còn tồn tại.");
}

export async function setProjectMemberRole(projectId: string, userId: string, role: Exclude<CollaborationRole, "owner">) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("set_project_member_role", { p_project_id: projectId, p_user_id: userId, p_role: role });
  if (error) throw collaborationRpcError(error);
  if (!data) throw new Error("Không thể đổi quyền thành viên.");
}

export async function removeProjectMember(projectId: string, userId: string) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("remove_project_member", { p_project_id: projectId, p_user_id: userId });
  if (error) throw collaborationRpcError(error);
  if (!data) throw new Error("Thành viên đã được xoá hoặc không còn quyền quản lý.");
}

export async function acceptProjectInvitation(token: string) {
  const client = requireClient();
  await requireSession();
  const tokenHash = await hashInvitationToken(token);
  const { data, error } = await client.rpc("accept_project_invitation", { p_token_hash: tokenHash });
  if (error) throw collaborationRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.project_id) throw new Error("Lời mời không trả về project.");
  return { projectId: String(row.project_id), role: (row.role === "editor" ? "editor" : "viewer") as "editor" | "viewer", title: String(row.title ?? "") };
}

function incomingInvitationFromRow(row: any): IncomingProjectInvitation {
  return {
    ...invitationFromRow(row),
    projectTitle: String(row.project_title ?? "MindCanvas project"),
    inviterId: String(row.inviter_id),
    inviterName: typeof row.inviter_name === "string" && row.inviter_name ? row.inviter_name : "MindCanvas",
  };
}

/** Lists only invitations addressed to the currently authenticated email. */
export async function listMyPendingProjectInvitations(signal?: AbortSignal): Promise<IncomingProjectInvitation[]> {
  const client = requireClient();
  await requireSession();
  if (signal?.aborted) throw new Error("Đã dừng tải lời mời.");
  const query = client.rpc("list_my_pending_project_invitations");
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw collaborationRpcError(error);
  return (data ?? []).map(incomingInvitationFromRow);
}

export async function acceptProjectInvitationById(invitationId: string) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("accept_project_invitation_by_id", { p_invitation_id: invitationId });
  if (error) throw collaborationRpcError(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.project_id) throw new Error("Lời mời không trả về project.");
  return { projectId: String(row.project_id), role: (row.role === "editor" ? "editor" : "viewer") as "editor" | "viewer", title: String(row.title ?? "") };
}

export async function declineProjectInvitation(invitationId: string) {
  const client = requireClient();
  await requireSession();
  const { data, error } = await client.rpc("decline_project_invitation", { p_invitation_id: invitationId });
  if (error) throw collaborationRpcError(error);
  if (!data) throw new Error("Lời mời đã được xử lý hoặc không còn tồn tại.");
}

export function subscribeToProject(projectId: string, onUpdate: (update: CollaborationUpdate) => void, onStatus?: (status: string) => void, account?: string) {
  if (!supabase) return () => undefined;
  let channel: RealtimeChannel | null = supabase.channel("mindcanvas:project:" + projectId);
  channel.on(
    "postgres_changes",
    { event: "UPDATE", schema: "public", table: "notes", filter: "id=eq." + projectId },
    (payload: any) => {
      const row = payload?.new;
      const client = supabase;
      if (!client || !row?.content || row.id !== projectId) return;
      const activeChannel = channel;
      void unpackCloudCanvas(account ?? "", projectId, row.title ?? undefined, row.content,
        canvasMediaTransport(client, requestTimeoutSignal(30000))).then(board => {
        if (channel !== activeChannel) return;
        onUpdate({
          projectId, board, ...(isCompactCanvas(row.content) ? { assetFormat: 2 as const } : {}),
          revision: typeof row.revision === "number" ? row.revision : Number.isFinite(Number(row.revision)) ? Number(row.revision) : undefined,
          title: typeof row.title === "string" ? row.title : undefined,
          folderId: typeof row.folder_id === "string" ? row.folder_id : row.folder_id === null ? null : undefined,
          updatedAt: typeof row.updated_at === "string" ? row.updated_at : undefined,
        });
      }).catch(() => { /* Do not apply an incomplete board. Reopening retries. */ });
    },
  );
  channel.subscribe(status => onStatus?.(status));
  const active = channel;
  return () => {
    if (channel === active) {
      channel = null;
      void supabase?.removeChannel(active);
    }
  };
}

/**
 * Lightweight awareness for a shared project. This intentionally does not
 * mutate board data: durable edits still use the revision-safe autosave path.
 */
export function subscribeToProjectPresence(
  projectId: string,
  identity: ProjectPresence,
  onPresence: (people: ProjectPresence[]) => void,
  onStatus?: (status: string) => void,
) {
  if (!supabase) return () => undefined;
  const channel = supabase.channel("mindcanvas:presence:" + projectId, {
    config: { presence: { key: identity.userId } },
  });
  const emit = () => {
    const state = channel.presenceState<ProjectPresence>();
    const people = Object.values(state)
      .flat()
      .filter(person => person && typeof person.userId === "string")
      .reduce<ProjectPresence[]>((all, person) => {
        if (!all.some(item => item.userId === person.userId)) all.push(person);
        return all;
      }, []);
    onPresence(people);
  };
  channel
    .on("presence", { event: "sync" }, emit)
    .on("presence", { event: "join" }, emit)
    .on("presence", { event: "leave" }, emit)
    .subscribe(status => {
      onStatus?.(status);
      if (status === "SUBSCRIBED") void channel.track(identity);
    });
  return () => { void supabase?.removeChannel(channel); };
}

import { guideForId, mergeGuideProgress, readGuideProgress, type GuideProgress } from "./featureGuides";
import { requestTimeoutSignal, supabase } from "./supabase";

export async function claimFeatureGuide(owner: string, guide: string, attempt: string) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc("claim_feature_guide", {
    p_owner_id: owner, p_guide_id: guide, p_attempt_id: attempt,
  }).abortSignal(requestTimeoutSignal(7000));
  if (error) throw error;
  return data === true;
}

export async function saveFeatureGuide(owner: string, guide: string, status: "active" | "completed" | "skipped" | "cancelled", attempt?: string) {
  if (!supabase) return;
  const { error } = await supabase.rpc("update_feature_guide", {
    p_owner_id: owner, p_guide_id: guide, p_status: status, p_attempt_id: attempt ?? null,
  }).abortSignal(requestTimeoutSignal(7000));
  if (error) throw error;
}

export async function syncFeatureGuides(owner: string) {
  if (!supabase) return;
  const { data, error } = await supabase.from("feature_guide_progress")
    .select("guide_id,status,started_at,completed_at").eq("user_id", owner).abortSignal(requestTimeoutSignal(7000));
  if (error) throw error;
  const remote: GuideProgress = {};
  for (const row of data ?? []) {
    remote[row.guide_id] = { status: row.status, startedAt: row.started_at, completedAt: row.completed_at ?? undefined };
  }
  const local = readGuideProgress(owner);
  mergeGuideProgress(owner, remote);
  // Retry progress saved on this device while the account was offline.
  await Promise.all(Object.entries(local).flatMap(([guide, entry]) => {
    if (guideForId(guide)?.id !== guide || entry.status === "unseen") return [];
    const cloudStatus = remote[guide]?.status;
    if (cloudStatus === "completed" || cloudStatus === entry.status || cloudStatus === "skipped" && entry.status === "active") return [];
    return [saveFeatureGuide(owner, guide, entry.status)];
  }));
}

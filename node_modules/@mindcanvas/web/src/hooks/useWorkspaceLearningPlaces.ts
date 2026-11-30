import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentSession, requestTimeoutSignal, supabase } from "../lib/supabase";

export type WorkspaceLearningKind = "quiz" | "flashcard";
type LearningResource = { kind: WorkspaceLearningKind; id: string; source?: "local" | "cloud" };
type Places = Record<string, string>;
type Snapshot = { places: Places; loading: boolean; error: boolean };
type CloudPlace = { quiz_id: string | null; deck_id: string | null; folder_id: string };

const empty: Snapshot = { places: {}, loading: false, error: false };

function key(kind: WorkspaceLearningKind, id: string) {
  return `${kind}:${id}`;
}

function localPlaces(scope: string): Places {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(scope) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([, folder]) => typeof folder === "string"))
      : {};
  } catch {
    return {};
  }
}

function withPlace(places: Places, item: string, folder: string | null) {
  const next = { ...places };
  if (folder) next[item] = folder;
  else delete next[item];
  return next;
}

export function useWorkspaceLearningPlaces(owner: string | null, enabled: boolean) {
  const scope = `mindcanvas:workspace-learning-places:v1:${owner ?? "guest"}`;
  const [local, setLocal] = useState(() => localPlaces(scope));
  const [cloud, setCloud] = useState<Snapshot>(empty);
  const request = useRef(0);
  const cloudMutations = useRef(0);

  const refresh = useCallback(async () => {
    const client = supabase;
    if (!enabled || !owner || !client) return;
    const run = ++request.current;
    const mutation = cloudMutations.current;
    setCloud(current => ({ ...current, loading: true, error: false }));
    try {
      const session = await getCurrentSession();
      if (session?.user.id !== owner) throw Error("WORKSPACE_LEARNING_SESSION");
      const { data, error } = await client.from("workspace_learning_placements")
        .select("quiz_id,deck_id,folder_id").abortSignal(requestTimeoutSignal(12000));
      if (error) throw error;
      if (run !== request.current || mutation !== cloudMutations.current) return;
      const places = Object.fromEntries(((data ?? []) as CloudPlace[]).map(row => [
        row.quiz_id ? key("quiz", row.quiz_id) : key("flashcard", row.deck_id!),
        row.folder_id,
      ]));
      setCloud({ places, loading: false, error: false });
    } catch {
      if (run === request.current && mutation === cloudMutations.current) {
        setCloud(current => ({ ...current, loading: false, error: true }));
      }
    }
  }, [enabled, owner]);

  useEffect(() => {
    void refresh();
    return () => { request.current++; };
  }, [refresh]);

  async function move(item: LearningResource, folder: string | null) {
    const itemKey = key(item.kind, item.id);
    if (owner && item.source === "cloud") {
      const client = supabase;
      const session = await getCurrentSession();
      if (!client || session?.user.id !== owner) throw Error("WORKSPACE_LEARNING_SESSION");
      const { error } = await client.rpc("workspace_learning_place", {
        p_kind: item.kind, p_item: item.id, p_folder: folder,
      }).abortSignal(requestTimeoutSignal(12000));
      if (error) throw error;
      cloudMutations.current++;
      setCloud(current => ({ ...current, loading: false, places: withPlace(current.places, itemKey, folder) }));
      void refresh();
      return;
    }
    const places = withPlace(localPlaces(scope), itemKey, folder);
    localStorage.setItem(scope, JSON.stringify(places));
    setLocal(places);
  }

  function folderFor(item: LearningResource) {
    const itemKey = key(item.kind, item.id);
    return (item.source === "cloud" && owner ? cloud.places[itemKey] : local[itemKey]) ?? null;
  }

  return { folderFor, move, refresh, loading: cloud.loading, error: cloud.error };
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { listWorkspaceFiles, WORKSPACE_FILES_CHANGED, type WorkspaceFile } from "../lib/workspaceFiles";

const emptyFiles: WorkspaceFile[] = [];

export function useWorkspaceFiles(owner: string | null, enabled: boolean) {
  const [snapshot, setSnapshot] = useState({ owner, files: emptyFiles });
  const currentOwner = useRef(owner);
  useLayoutEffect(() => { currentOwner.current = owner; }, [owner]);
  const setFiles = useCallback((action: SetStateAction<WorkspaceFile[]>) => {
    if (currentOwner.current !== owner) return;
    setSnapshot(current => ({
      owner,
      files: typeof action === "function" ? action(current.owner === owner ? current.files : emptyFiles) : action,
    }));
  }, [owner]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState<unknown>(null);
  const [version,setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(prev => prev+1),[]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true); setError(null);
    setSnapshot(current => current.owner === owner ? current : { owner, files: emptyFiles });
    void listWorkspaceFiles(owner).then(rows => { if (active) setFiles(rows); })
      .catch(cause => { if (active) setError(cause); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [owner,enabled,version,setFiles]);
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener(WORKSPACE_FILES_CHANGED, refresh);
    return () => window.removeEventListener(WORKSPACE_FILES_CHANGED, refresh);
  }, [enabled, refresh]);
  const current = snapshot.owner === owner;
  return { files: current ? snapshot.files : emptyFiles, setFiles, loading: !current || loading, error: current ? error : null, refresh };
}

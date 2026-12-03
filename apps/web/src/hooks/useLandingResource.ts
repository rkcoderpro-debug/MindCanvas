import { useEffect, useState } from "react";

type Resource<T> = { key: string; value?: T; error?: string };

export function useLandingResource<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<Resource<T>>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort("timeout"), 25000);
    void load(controller.signal).then(value => {
      if (!controller.signal.aborted) setResult({ key, value });
    }).catch(error => {
      if (!controller.signal.aborted || controller.signal.reason === "timeout") {
        setResult({ key, error: error instanceof Error ? error.message : "Chưa mở được bản mẫu." });
      }
    }).finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [key, attempt]);
  return { ...(result?.key === key ? result : undefined), retry: () => { setResult(undefined); setAttempt(old => old + 1); } };
}

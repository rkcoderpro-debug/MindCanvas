export type LandingCreation = { kind: "note" | "exam"; prompt: string };
export function readLandingCreation(): LandingCreation | null {
  const value: unknown = window.history.state?.mindcanvasLandingCreation;
  if (typeof value !== "object" || !value) return null;
  const { kind, prompt } = value as Partial<LandingCreation>;
  return (kind === "note" || kind === "exam") && typeof prompt === "string" && prompt.length <= 1600 && prompt.trim()
    ? { kind, prompt } : null;
}

const playlistKey = "mindcanvas:landing-playlist";
export function rememberLandingPlaylist(url: string) {
  try { sessionStorage.setItem(playlistKey, url); } catch { /* The playlist is still saved for the guest Workspace. */ }
}
export function readLandingPlaylist() {
  try { return sessionStorage.getItem(playlistKey); } catch { return null; }
}
export function forgetLandingPlaylist() {
  try { sessionStorage.removeItem(playlistKey); } catch { /* Session storage is optional. */ }
}

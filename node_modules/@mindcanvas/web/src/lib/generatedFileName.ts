export function generatedFileStem(title: string, fallback: string) {
  const topic = title.normalize("NFC")
    .trim()
    .replace(/^(?:MindCanvas[\s_-]+)+/i, "")
    .replace(/\.(?:html?|docx|pdf|md|json)$/i, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return `MindCanvas_${Array.from(topic || fallback).slice(0, 100).join("").replace(/_+$/, "")}`;
}

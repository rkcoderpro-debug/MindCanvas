export const MAX_LAB_HTML = 1_500_000;

export function validateLabHtml(html, options = {}) {
  const value = html.trim();
  if (!value) return { ok: false, code: "emptyHtml", warnings: [] };
  if (value.length > MAX_LAB_HTML) return { ok: false, code: "htmlTooLarge", warnings: [] };
  const allowExternalResources = options.allowExternalResources === true;
  // SVG documents commonly declare the W3C namespace in an inline string or
  // createElementNS call. It does not load a resource, so it must not be
  // confused with a script, stylesheet, image or network URL.
  const scanValue = value
    .replace(/https?:\/\/www\.w3\.org\/(?:1999\/xlink|1999\/xhtml|2000\/svg)(?=["'\s>])/gi, "")
    .replace(/http:\/\/www\.geogebra\.org\/apps\/5\.0\/ggb(?=["'\s>])/gi, "");
  const forbidden = [
    { pattern: /<\/?(?:object|embed|form|base)\b/i, label: "embedded or navigation elements" },
    ...(!allowExternalResources ? [{ pattern: /<\/?iframe\b/i, label: "embedded or navigation elements" }] : []),
    ...(!allowExternalResources ? [{ pattern: /<script\b[^>]*\bsrc\s*=|<link\b/i, label: "external resource loading" }] : []),
    { pattern: /(?:javascript:|vbscript:|data:text\/html)/i, label: "script URLs" },
    ...(!allowExternalResources ? [{ pattern: /(?:https?:\/\/|\/\/)(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]|["']|\s|$)/i, label: "external URLs" }] : []),
    ...(!allowExternalResources ? [{ pattern: /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/i, label: "network APIs" }] : []),
    { pattern: /\b(?:window|globalThis|self)\s*\.\s*(?:top|parent|opener)\b|\b(?:top|parent|opener)\s*\.\s*(?:window|document|location|frames|opener|parent|top)\b/i, label: "parent-window access" },
  ];
  const hit = forbidden.find(item => item.pattern.test(scanValue));
  if (hit) return { ok: false, code: "unsafeHtml", warnings: [hit.label] };
  if (allowExternalResources) {
    const permittedCdnHosts = new Set(["unpkg.com", "cdn.jsdelivr.net", "cdn.tailwindcss.com", "cdnjs.cloudflare.com"]);
    const permittedLiteralHosts = new Set([...permittedCdnHosts, "generativelanguage.googleapis.com", "aistudio.google.com", "www.geogebra.org"]);
    const externalUrlPattern = /(?:https?:)?\/\/((?:[a-z0-9-]+\.)+[a-z]{2,})(?=[:/\?#"'\s`]|$)/gi;
    for (const match of scanValue.matchAll(externalUrlPattern)) {
      const host = match[1].toLowerCase();
      if (!permittedLiteralHosts.has(host)) return { ok: false, code: "unsafeHtml", warnings: [`external URL host is not approved: ${host}`] };
    }
  }
  const warnings = [];
  if (!/<(?:html|main|body|svg|canvas)\b/i.test(value)) warnings.push("The HTML has no common document or drawing root; check the preview after running it.");
  if (!/<script\b/i.test(value)) warnings.push("No script tag was found, so the result may be a static preview.");
  if (allowExternalResources) warnings.push("Đang cho phép thư viện từ CDN: cần Internet. API/Gemini bị chặn; localStorage chỉ lưu tạm trong phiên Lab và không đọc được dữ liệu MindCanvas.");
  return { ok: true, warnings };
}

export const MAX_LAB_HTML: number;
export function validateLabHtml(html: string, options?: { allowExternalResources?: boolean }):
  | { ok: true; warnings: string[] }
  | { ok: false; code: "emptyHtml" | "htmlTooLarge" | "unsafeHtml"; warnings: string[] };

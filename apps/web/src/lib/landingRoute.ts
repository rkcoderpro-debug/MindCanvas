// The root document is available on static hosting without a rewrite rule.
export const LANDING_PAGE_HREF = "/?view=intro";

export function isLandingPageRoute(location: Pick<Location, "pathname" | "search">) {
  return /^\/gioi-thieu\/?$/.test(location.pathname)
    || (location.pathname === "/" && new URLSearchParams(location.search).get("view") === "intro");
}

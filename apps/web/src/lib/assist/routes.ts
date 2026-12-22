import type { Section } from "./sections";

/**
 * Which part of the guide a page of the app belongs to, and back: the app page where a part of the guide is done.
 * src/content/assist/routes.json names the guide section for every page of the app ("/invoices/[id]" →
 * "sales/invoices#the-invoice-page"; a tab or view is "/banking?tab=transfer"). The way back also uses the guide's
 * screenshots, each taken on a known page.
 */

const split = (pattern: string): { parts: string[]; query: [string, string][] } => {
  const [path, query = ""] = pattern.split("?");
  return { parts: path.split("/").filter(Boolean), query: [...new URLSearchParams(query)] };
};

/** The id of the guide section an app page belongs to ("sales/invoices#the-invoice-list"), or null when none is named. */
export function helpFor(routes: Record<string, string>, pathname: string, search: URLSearchParams | string = ""): string | null {
  const at = pathname.split("/").filter(Boolean);
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  let best: string | null = null;
  let bestScore = -1;
  for (const [pattern, target] of Object.entries(routes)) {
    const { parts, query } = split(pattern);
    if (parts.length !== at.length) continue;
    let score = 0;
    let fits = true;
    for (let i = 0; i < parts.length && fits; i++) {
      if (parts[i].startsWith("[")) continue;
      if (parts[i] === at[i]) score += 2; else fits = false;
    }
    if (!fits || !query.every(([k, v]) => params.get(k) === v)) continue;
    score += query.length;
    if (score > bestScore) { bestScore = score; best = target; }
  }
  return best === null ? null : best.includes("#") ? best : `${best}#`;
}

const known = (routes: Record<string, string>, path: string) => helpFor(routes, path.split("?")[0]) !== null;

/**
 * The app page where what a section describes is done ("/invoices/new" for "Create an invoice"), or null. First a
 * page of the app that names this very section, then a screenshot the section shows, then the same for the section
 * it sits in, then the guide page as a whole.
 */
export function placeFor(routes: Record<string, string>, shots: Record<string, string>, section: Section, all: Section[]): string | null {
  const fixed = Object.entries(routes).filter(([pattern]) => !pattern.includes("["));
  const named = (id: string) => fixed.find(([, target]) => (target.includes("#") ? target : `${target}#`) === id)?.[0] ?? null;
  const shown = (s: Section) => s.shots.map((name) => shots[name]).find((path) => path !== undefined && known(routes, path)) ?? null;
  const own = named(section.id) ?? shown(section);
  if (own) return own;
  const siblings = all.filter((s) => s.page === section.page);
  if (section.depth === 3) {
    const parent = siblings.find((s) => s.anchor === section.parent);
    const above = parent ? named(parent.id) ?? shown(parent) : null;
    if (above) return above;
  }
  const whole = named(`${section.page}#`);
  if (whole) return whole;
  for (const s of siblings) { const place = named(s.id) ?? shown(s); if (place) return place; }
  return null;
}

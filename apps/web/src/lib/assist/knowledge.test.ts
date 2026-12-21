import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ASSIST_QUESTIONS, ASSIST_ROUTES, ASSIST_SHOTS, ASSIST_VOCABULARY } from "@/content/assist-bundle";
import { guide } from "@/lib/guide";
import { collect } from "../../../scripts/assist-bundle.mjs";
import { everySection, guideHref, pageForSection, sectionById, sectionForGuideLink, sectionForPage, sectionHtml, sectionsOfPage, START_HERE } from "./knowledge";
import { looksLikeQuestion } from "./question";
import { helpFor, placeFor } from "./routes";
import { allSections, leadOf, sectionsOf } from "./sections";

const pages = guide().flatMap((c) => c.pages);
const sections = allSections(guide());
const ids = new Set(sections.map((s) => s.id));
const idOf = (target: string) => (target.includes("#") ? target : `${target}#`);

/** Every page of the app, as its folder says: "/invoices/[id]/edit". */
function appRoutes(): string[] {
  const out: string[] = [];
  const walk = (dir: string, route: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === "page.tsx") out.push(route || "/");
    }
  };
  walk("src/app/(app)", "");
  return out.sort();
}

describe("what the assistant knows", () => {
  it("is bundled as written (run node scripts/assist-bundle.mjs after changing src/content/assist or a shots.json)", () => {
    expect({ questions: ASSIST_QUESTIONS, vocabulary: ASSIST_VOCABULARY, routes: ASSIST_ROUTES, shots: ASSIST_SHOTS }).toEqual(collect());
  });

  it("cuts the guide at the headings the guide itself numbers", () => {
    for (const c of guide()) {
      for (const p of c.pages) {
        const cut = sectionsOf(p, c.title);
        expect(cut[0].id, `${p.category}/${p.slug}`).toBe(`${p.category}/${p.slug}#`);
        const kept = p.headings.filter((h) => h.id !== "related");
        expect(cut.slice(1).map((s) => s.anchor), `${p.category}/${p.slug}`).toEqual(kept.map((h) => h.id));
        expect(cut.slice(1).map((s) => s.heading), `${p.category}/${p.slug}`).toEqual(kept.map((h) => h.text));
        for (const s of cut.slice(1)) expect(s.markdown.startsWith(s.depth === 2 ? "## " : "### "), s.id).toBe(true);
        for (const s of cut) if (s.depth === 3) expect(cut.some((x) => x.depth === 2 && x.anchor === s.parent), s.id).toBe(true);
      }
    }
    expect(new Set(sections.map((s) => s.id)).size).toBe(sections.length);
  });

  it("has ways of asking for every page of the guide, each for a section that exists", () => {
    for (const p of pages) {
      const id = `${p.category}/${p.slug}`;
      const asked = Object.values(ASSIST_QUESTIONS[id] ?? {}).flat();
      expect(asked.length, `${id} has ${asked.length} ways of asking`).toBeGreaterThanOrEqual(5);
    }
    for (const [page, bySection] of Object.entries(ASSIST_QUESTIONS)) {
      for (const [anchor, list] of Object.entries(bySection)) {
        expect(ids.has(`${page}#${anchor}`), `${page}#${anchor} is not a section of the guide`).toBe(true);
        expect(sectionById(`${page}#${anchor}`)?.depth, `${page}#${anchor}`).not.toBe(3);
        expect(new Set(list.map((q) => q.trim().toLowerCase())).size, `${page}#${anchor} says a thing twice`).toBe(list.length);
        for (const q of list) expect(q.trim().length >= 2 && q.length <= 90, `${page}#${anchor}: "${q}"`).toBe(true);
      }
    }
  });

  it("gives every section that says how a thing is done several ways of asking", () => {
    const thin = sections.filter((s) => s.depth === 2 && (ASSIST_QUESTIONS[s.page]?.[s.anchor]?.length ?? 0) < 5).map((s) => s.id);
    expect(thin).toEqual([]);
  });

  it("keeps each synonym in one group only", () => {
    const seen = new Map<string, string>();
    for (const group of ASSIST_VOCABULARY.synonyms) {
      expect(group.length, group[0]).toBeGreaterThan(1);
      for (const term of group) {
        expect(seen.has(term), `"${term}" is in the groups of "${seen.get(term)}" and "${group[0]}"`).toBe(false);
        seen.set(term, group[0]);
      }
    }
  });

  it("names a part of the guide for every page of the app", () => {
    const routes = appRoutes();
    expect(routes.length).toBeGreaterThan(150);
    const named = new Set(Object.keys(ASSIST_ROUTES).map((pattern) => pattern.split("?")[0]));
    expect(routes.filter((r) => !named.has(r))).toEqual([]);
    // A route written in routes.json is a page of the app: the folder itself, or a page one of its [parts] stands for.
    const fits = (path: string) => routes.some((r) => {
      const a = r.split("/"), b = path.split("/");
      return a.length === b.length && a.every((part, i) => part === b[i] || part.startsWith("["));
    });
    expect([...named].filter((path) => !fits(path))).toEqual([]);
    for (const [pattern, target] of Object.entries(ASSIST_ROUTES)) expect(ids.has(idOf(target)), `${pattern} → ${target}`).toBe(true);
  });

  it("finds the part of the guide for the page a person is on", () => {
    expect(sectionForPage("/invoices")?.page).toBe("sales/invoices");
    expect(sectionForPage("/invoices/new")?.id).toBe("sales/invoices#create-an-invoice");
    expect(sectionForPage("/invoices/018f3a1c-0000-7000-8000-000000000001")?.page).toBe("sales/invoices");
    expect(sectionForPage("/banking", "tab=transfer")?.id).toBe("banking/transfers-and-cash-counts#move-money-between-accounts");
    expect(sectionForPage("/banking", new URLSearchParams("tab=nothing"))?.page).toBe("banking/bank-and-cash-accounts");
    expect(sectionForPage("/reports/open-invoices")?.id).toBe(idOf(ASSIST_ROUTES["/reports/open-invoices"]));
    expect(sectionForPage("/no/such/page")).toBeNull();
    // A written page wins over a [part]: "/invoices/new" is not an invoice called "new".
    expect(helpFor({ "/a/[id]": "x#one", "/a/new": "x#two" }, "/a/new")).toBe("x#two");
    expect(helpFor({ "/a/[id]": "x#one", "/a/new": "x#two" }, "/a/7")).toBe("x#one");
    expect(helpFor({ "/a": "x", "/a?tab=b": "x#b" }, "/a", "tab=b")).toBe("x#b");
    expect(helpFor({ "/a": "x", "/a?tab=b": "x#b" }, "/a")).toBe("x#");
  });

  it("finds the page of the app where a part of the guide is done", () => {
    const place = (id: string) => pageForSection(sectionById(id)!);
    expect(place("sales/invoices#create-an-invoice")).toBe("/invoices/new");
    expect(place("banking/transfers-and-cash-counts#move-money-between-accounts")).toBe("/banking?tab=transfer");
    expect(place("reports/ledger-reports#trial-balance")).toBe("/reports/trial-balance");
    // Never a page with an [id] in it: there is no such address to go to.
    for (const s of sections) expect(pageForSection(s) ?? "", s.id).not.toContain("[");
    // A section with no page of its own goes where its guide page goes.
    const all = allSections(guide());
    const sub = all.find((s) => s.depth === 3 && s.page === "sales/invoices")!;
    expect(placeFor(ASSIST_ROUTES, ASSIST_SHOTS, sub, all)).toMatch(/^\/invoices/);
  });

  it("starts from pieces that exist, each with a page of the app to go to", () => {
    for (const id of START_HERE) expect(sectionById(id), id).not.toBeNull();
    expect(sectionById("sales/invoices")?.id).toBe("sales/invoices#");
    expect(sectionById("sales/invoices#no-such-section")).toBeNull();
    expect(everySection().length).toBe(sections.length);
    expect(sectionsOfPage("sales/invoices").every((s) => s.depth === 2)).toBe(true);
    expect(sectionsOfPage("sales/invoices").length).toBeGreaterThan(5);
  });

  it("follows a link into the guide to its piece", () => {
    const s = sectionById("sales/invoices#send-an-invoice")!;
    expect(guideHref(s)).toBe("/guide/sales/invoices#send-an-invoice");
    expect(guideHref(sectionById("sales/invoices")!)).toBe("/guide/sales/invoices");
    expect(sectionForGuideLink("/guide/sales/invoices#send-an-invoice")?.id).toBe(s.id);
    expect(sectionForGuideLink("/guide/sales/invoices")?.id).toBe("sales/invoices#");
    expect(sectionForGuideLink("/guide/sales/invoices#gone")?.id).toBe("sales/invoices#");
    expect(sectionForGuideLink("/invoices/new")).toBeNull();
    expect(sectionForGuideLink("https://example.com/guide/sales/invoices")).toBeNull();
  });

  it("shows a piece as the guide writes it, without its heading and without ids", () => {
    for (const s of sections) {
      const html = sectionHtml(s);
      expect(html, s.id).not.toMatch(/<h[12][\s>]/);
      expect(html, s.id).not.toMatch(/<h[1-6][^>]* id=/);
      expect(html, s.id).not.toContain('class="anchor"');
      // Its own heading is the panel's title; a sub-heading right under it (one level down) may come first.
      if (s.depth > 1) expect(html.trimStart().startsWith("<h3"), s.id).toBe(false);
    }
    const html = sectionHtml(sectionById("sales/invoices#fix-a-mistake")!);
    expect(html).toContain('href="/guide/sales/credit-notes-and-refunds"');
    expect(html).toContain("callout");
  });

  it("gives a piece a first line to show under its name", () => {
    const lead = leadOf(sectionById("sales/invoices#fix-a-mistake")!);
    expect(lead.startsWith("Click More, then Fix a mistake.")).toBe(true);
    expect(lead.length).toBeLessThanOrEqual(161);
    expect(lead).not.toMatch(/[*#`]/);
  });

  it("tells a question from a page's name in the search box", () => {
    for (const q of ["how do I record a payment", "why is my balance wrong", "can I delete an invoice", "undo a bank reconciliation", "vat return?"]) {
      expect(looksLikeQuestion(q), q).toBe(true);
    }
    for (const q of ["", "inv", "invoices", "trial balance", "INV-0042"]) expect(looksLikeQuestion(q), q).toBe(false);
  });
});

import { ASSIST_QUESTIONS, ASSIST_ROUTES, ASSIST_SHOTS, ASSIST_VOCABULARY } from "@/content/assist-bundle";
import { guide, renderPage, type GuideHeading } from "@/lib/guide";
import { helpFor, placeFor } from "./routes";
import { ask, buildIndex, type AskOptions, type Hit, type Index } from "./search";
import { allSections, type Section } from "./sections";

/**
 * Everything the assistant knows, put together once on first use: the guide cut into pieces, the ways people ask,
 * and which page of the app each piece belongs to. It is all in the app already (nothing is fetched from anywhere
 * else), and this module is only loaded when Help is opened or a question is typed in the search box.
 */

let sections: Section[] | null = null;
let byId: Map<string, Section> | null = null;
let index: Index | null = null;

export function everySection(): Section[] {
  return (sections ??= allSections(guide()));
}

export function sectionById(id: string): Section | null {
  byId ??= new Map(everySection().map((s) => [s.id, s]));
  return byId.get(id.includes("#") ? id : `${id}#`) ?? null;
}

/** Where to begin, for a page of the app the guide has no part for: shown as "Start here". */
export const START_HERE = [
  "getting-started/find-your-way-around#",
  "sales/invoices#create-an-invoice",
  "sales/payments-received#receive-a-payment",
  "purchases/bills#enter-a-bill",
  "banking/bank-statements#import-a-statement",
  "reports/running-reports#find-a-report",
];

/** The pieces of the guide that answer a question, best first. */
export function answers(question: string, options?: AskOptions): Hit[] {
  index ??= buildIndex(everySection(), ASSIST_QUESTIONS, ASSIST_VOCABULARY);
  return ask(index, question, options);
}

/** The piece of the guide an app page belongs to, or null. */
export function sectionForPage(pathname: string, search: URLSearchParams | string = ""): Section | null {
  const id = helpFor(ASSIST_ROUTES, pathname, search);
  return id ? sectionById(id) : null;
}

/** The app page where a piece of the guide is done, or null. */
export function pageForSection(section: Section): string | null {
  return placeFor(ASSIST_ROUTES, ASSIST_SHOTS, section, everySection());
}

/** A guide page's sections (not its sub-sections), in the order they are read: what can be done there. */
export function sectionsOfPage(page: string): Section[] {
  return everySection().filter((s) => s.page === page && s.depth === 2);
}

/** The address of a piece in the guide itself ("/guide/sales/invoices#send-an-invoice"). */
export const guideHref = (section: Section): string => `/guide/${section.page}${section.anchor ? `#${section.anchor}` : ""}`;

/** The piece a link into the guide points at ("/guide/sales/invoices#send-an-invoice"), or null. */
export function sectionForGuideLink(href: string): Section | null {
  const m = /^\/guide\/([a-z0-9-]+\/[a-z0-9-]+)(?:#(.*))?$/.exec(href);
  return m ? sectionById(`${m[1]}#${m[2] ?? ""}`) ?? sectionById(`${m[1]}#`) : null;
}

/**
 * A piece of the guide as HTML for the panel: rendered as the guide renders it (screenshots, callouts, links into
 * the guide), without its own heading (the panel shows it as the title), headings one level down, and no ids, so
 * nothing in the panel repeats an id of the page beside it.
 */
export function sectionHtml(section: Section): string {
  const [category, slug] = section.page.split("/");
  const page = guide().find((c) => c.slug === category)?.pages.find((p) => p.slug === slug);
  if (!page) return "";
  let headings: GuideHeading[] = [];
  if (section.depth > 1) {
    const from = page.headings.findIndex((h) => h.id === section.anchor);
    let to = from + 1;
    while (to < page.headings.length && page.headings[to].depth > section.depth) to++;
    headings = page.headings.slice(from, to);
  }
  const html = renderPage({ ...page, markdown: section.markdown, headings });
  return html
    .replace(section.depth > 1 ? /^\s*<h[23][^>]*>[\s\S]*?<\/h[23]>\s*/ : /^$/, "")
    .replace(/<a class="anchor"[^>]*>#<\/a>/g, "")
    .replace(/<(\/?)h3(?=[\s>])/g, "<$1h4")
    .replace(/<(\/?)h2(?=[\s>])/g, "<$1h3")
    .replace(/<(h[34]) id="[^"]*"/g, "<$1");
}

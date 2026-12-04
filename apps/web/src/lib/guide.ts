import { Marked, type Tokens } from "marked";
import { GUIDE_FILES } from "@/content/guide-bundle";

/**
 * The user guide (/guide and its PDF): categories and pages written in Markdown under src/content/guide (see
 * AUTHORING.md there), bundled by scripts/guide-bundle.mjs. Rendered here: headings get anchors, `shot:NAME` images
 * become captioned screenshots, `[!TIP]` blockquotes become callouts and `guide:` links point into the guide.
 */

/** The edition printed on the PDF's cover: change it when the guide is brought up to date. */
export const GUIDE_EDITION = "December 2026";

export interface GuideHeading { id: string; text: string; depth: 2 | 3 }
export interface GuidePage {
  category: string;
  slug: string;
  title: string;
  summary: string;
  markdown: string;
  headings: GuideHeading[];
}
export interface GuideCategory { slug: string; title: string; summary: string; icon: string; pages: GuidePage[] }

const slugOf = (name: string) => name.replace(/^\d\d-/, "").replace(/\.md$/, "");

/** Lower case, words joined by "-": the anchor of a heading ("Send an invoice" → "send-an-invoice"). */
export function anchorOf(text: string): string {
  return text.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** The frontmatter (title, summary) and the body of a page. */
function split(source: string): { meta: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(source);
  if (!m) return { meta: {}, body: source };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return { meta, body: source.slice(m[0].length) };
}

/** Headings of level 2 and 3 with unique anchors, in the order they appear. */
function headingsOf(markdown: string): GuideHeading[] {
  const seen = new Map<string, number>();
  const out: GuideHeading[] = [];
  for (const t of new Marked().lexer(markdown)) {
    if (t.type !== "heading" || (t.depth !== 2 && t.depth !== 3)) continue;
    const text = (t as Tokens.Heading).text.replace(/\*\*|`/g, "");
    const base = anchorOf(text) || "section";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ id: n === 0 ? base : `${base}-${n + 1}`, text, depth: t.depth as 2 | 3 });
  }
  return out;
}

let cache: GuideCategory[] | null = null;

/** Every category with its pages, in their order. */
export function guide(): GuideCategory[] {
  if (cache) return cache;
  const categories = new Map<string, GuideCategory>();
  for (const [path, source] of Object.entries(GUIDE_FILES)) {
    const [dir, file] = path.split("/");
    const slug = slugOf(dir);
    if (!categories.has(slug)) categories.set(slug, { slug, title: slug, summary: "", icon: "books", pages: [] });
    const category = categories.get(slug)!;
    if (file === "_category.json") {
      const c = JSON.parse(source) as { title: string; summary: string; icon?: string };
      Object.assign(category, { title: c.title, summary: c.summary, icon: c.icon ?? "books" });
      continue;
    }
    const { meta, body } = split(source);
    category.pages.push({ category: slug, slug: slugOf(file), title: meta.title ?? slugOf(file), summary: meta.summary ?? "", markdown: body,
      headings: headingsOf(body) });
  }
  cache = [...categories.values()].filter((c) => c.pages.length > 0);
  return cache;
}

export function findPage(category: string, slug: string): { category: GuideCategory; page: GuidePage; prev: GuidePage | null; next: GuidePage | null } | null {
  const all = guide().flatMap((c) => c.pages);
  const at = all.findIndex((p) => p.category === category && p.slug === slug);
  if (at < 0) return null;
  return { category: guide().find((c) => c.slug === category)!, page: all[at], prev: all[at - 1] ?? null, next: all[at + 1] ?? null };
}

export const pageHref = (p: { category: string; slug: string }) => `/guide/${p.category}/${p.slug}`;

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CALLOUTS: Record<string, string> = { TIP: "Tip", NOTE: "Note", IMPORTANT: "Important", WARNING: "Warning" };

/**
 * A page's Markdown as HTML. inPrint: links to other pages become anchors within the printed guide (#category-page),
 * and heading anchors are prefixed with the page, so every id in the one long document is unique.
 */
export function renderPage(page: GuidePage, { inPrint = false }: { inPrint?: boolean } = {}): string {
  const ids = page.headings.map((h) => h.id);
  let h = 0;
  const prefix = inPrint ? `${page.category}-${page.slug}-` : "";
  const href = (target: string) => {
    if (!target.startsWith("guide:")) return target;
    const [path, hash] = target.slice("guide:".length).split("#");
    const [category, slug] = path.split("/");
    if (inPrint) return `#${category}-${slug}${hash ? `-${hash}` : ""}`;
    return `/guide/${category}/${slug}${hash ? `#${hash}` : ""}`;
  };
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        if (depth !== 2 && depth !== 3) return `<h${depth}>${inner}</h${depth}>\n`;
        const id = prefix + (ids[h++] ?? anchorOf(inner));
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>\n`;
      },
      image({ href: src, text }) {
        const caption = escape(text);
        const url = src.startsWith("shot:") ? `/guide/shots/${src.slice(5)}.png` : src;
        return `<figure class="shot"><img src="${escape(url)}" alt="${caption}" loading="lazy" decoding="async" /><figcaption>${caption}</figcaption></figure>`;
      },
      link({ href: target, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const url = href(target);
        const external = /^https?:/.test(url);
        return `<a href="${escape(url)}"${title ? ` title="${escape(title)}"` : ""}${external ? ' target="_blank" rel="noopener"' : ""}>${inner}</a>`;
      },
      blockquote({ tokens }) {
        const first = tokens[0];
        const m = first?.type === "paragraph" ? /^\[!(TIP|NOTE|IMPORTANT|WARNING)\]\s*/.exec((first as Tokens.Paragraph).raw) : null;
        if (!m) return `<blockquote>${this.parser.parse(tokens)}</blockquote>`;
        const kind = m[1];
        const rest = (first as Tokens.Paragraph).raw.slice(m[0].length);
        // The rest of the first paragraph and the blocks after it, through this same renderer (links, images, kbd).
        const body = this.parser.parse([...marked.lexer(rest), ...tokens.slice(1)]);
        return `<aside class="callout callout-${kind.toLowerCase()}" role="note"><p class="callout-label">${CALLOUTS[kind]}</p>${body}</aside>`;
      },
      table(token) {
        const head = token.header.map((c) => `<th scope="col">${this.parser.parseInline(c.tokens)}</th>`).join("");
        const rows = token.rows.map((r) => `<tr>${r.map((c) => `<td>${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`).join("");
        return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
      },
    },
  });
  return marked.parse(page.markdown, { async: false }) as string;
}

/** What the search box looks through: each page's title, summary, category and headings. */
export function searchIndex() {
  return guide().flatMap((c) => c.pages.map((p) => ({
    href: pageHref(p), title: p.title, summary: p.summary, category: c.title,
    headings: p.headings.map((h) => ({ id: h.id, text: h.text })),
  })));
}
export type GuideSearchEntry = ReturnType<typeof searchIndex>[number];

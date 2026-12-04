import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE_FILES } from "@/content/guide-bundle";
import { anchorOf, guide, renderPage } from "./guide";
import { collect } from "../../scripts/guide-bundle.mjs";

const root = "src/content/guide";
const shotsDeclared = new Set(readdirSync(root).filter((d) => /^\d\d-/.test(d))
  .flatMap((d) => existsSync(`${root}/${d}/shots.json`) ? (JSON.parse(readFileSync(`${root}/${d}/shots.json`, "utf8")) as { name: string }[]).map((s) => s.name) : []));
const pages = guide().flatMap((c) => c.pages);

describe("the user guide", () => {
  it("is bundled as written (run node scripts/guide-bundle.mjs after changing it)", () => {
    expect(GUIDE_FILES).toEqual(collect());
  });

  it("gives every chapter a title and summary, and every page a title and a one-line summary", () => {
    for (const c of guide()) expect(c.title && c.summary, c.slug).toBeTruthy();
    for (const p of pages) {
      expect(p.title, `${p.category}/${p.slug}`).not.toBe(p.slug);
      expect(p.summary.length, `${p.category}/${p.slug}`).toBeGreaterThan(10);
      expect(p.markdown, `${p.category}/${p.slug}`).not.toMatch(/^# /m);   // the title is the page's only h1
    }
  });

  it("links only to pages and sections that exist", () => {
    const known = new Map(pages.map((p) => [`${p.category}/${p.slug}`, new Set(p.headings.map((h) => h.id))]));
    for (const p of pages) {
      for (const [, target] of p.markdown.matchAll(/\]\(guide:([^)\s]+)\)/g)) {
        const [path, hash] = target.split("#");
        expect(known.has(path), `${p.category}/${p.slug} links to ${target}`).toBe(true);
        if (hash) expect(known.get(path)?.has(hash), `${p.category}/${p.slug} links to ${target}`).toBe(true);
      }
    }
  });

  it("shows only screenshots it takes, and has each one once taken", () => {
    const taken = existsSync("public/guide/shots") ? new Set(readdirSync("public/guide/shots").map((f) => f.replace(/\.png$/, ""))) : null;
    for (const p of pages) {
      for (const [, name] of p.markdown.matchAll(/\]\(shot:([a-z0-9-]+)\)/g)) {
        expect(shotsDeclared.has(name), `${p.category}/${p.slug} shows ${name}, which no shots.json takes`).toBe(true);
        if (taken) expect(taken.has(name), `public/guide/shots/${name}.png`).toBe(true);
      }
    }
  });

  it("renders anchors, captioned screenshots, callouts and links into the guide", () => {
    const html = renderPage({ category: "x", slug: "y", title: "T", summary: "S", headings: [{ id: "send-an-invoice", text: "Send an invoice", depth: 2 }],
      markdown: "## Send an invoice\n\n![The invoice](shot:sales-invoice)\n\n> [!TIP]\n> Press <kbd>Ctrl</kbd> and see [customers](guide:sales/customers#add).\n" });
    expect(html).toContain('<h2 id="send-an-invoice">');
    expect(html).toContain('<img src="/guide/shots/sales-invoice.png" alt="The invoice"');
    expect(html).toContain("<figcaption>The invoice</figcaption>");
    expect(html).toContain('class="callout callout-tip"');
    expect(html).toContain('href="/guide/sales/customers#add"');
    expect(html).not.toContain("[!TIP]");
    expect(anchorOf("Pay many bills at once")).toBe("pay-many-bills-at-once");
  });
});

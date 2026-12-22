import type { GuideCategory, GuidePage } from "@/lib/guide";

/**
 * The user guide cut into the pieces the assistant answers with: each page as a whole (its opening words), each of
 * its sections (a level-2 heading with everything under it), and each sub-section (a level-3 heading), so the answer
 * to "how do I add a payment term" is those few lines and not the whole Sales settings page. "Related" lists are
 * left out: they answer nothing.
 */
export interface Section {
  /** "sales/invoices#send-an-invoice"; the page as a whole is "sales/invoices#". */
  id: string;
  /** "sales/invoices", as in the guide's addresses. */
  page: string;
  /** The heading's anchor on the guide page; empty for the page as a whole. */
  anchor: string;
  /** For a sub-section, the anchor of the section it is in; otherwise empty. */
  parent: string;
  depth: 1 | 2 | 3;
  /** The chapter's title ("Sales"). */
  chapter: string;
  /** The page's title ("Create and send invoices"). */
  title: string;
  /** Its own heading; for the page as a whole, the page's one-line summary. */
  heading: string;
  /** For a sub-section, the heading of the section it is in. */
  under: string;
  /** Its Markdown: for a section, from its heading to the next of its level; for the page, what comes before the first. */
  markdown: string;
  /** The screenshots it shows, by name (shots.json says which app page each was taken on). */
  shots: string[];
}

export const sectionId = (page: string, anchor = ""): string => `${page}#${anchor}`;

const LEFT_OUT = new Set(["related"]);

/** A page's pieces, in the order they are read. */
export function sectionsOf(page: GuidePage, chapter: string): Section[] {
  const id = `${page.category}/${page.slug}`;
  const base = { page: id, chapter, title: page.title };
  const out: Section[] = [{ ...base, id: sectionId(id), anchor: "", parent: "", depth: 1, heading: page.summary, under: "", markdown: "", shots: [] }];
  const lines = page.markdown.split("\n");
  let fenced = false;
  let h = 0;
  let two: Section | null = null;     // the section being read
  let three: Section | null = null;   // the sub-section being read
  const intro: string[] = [];
  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    const m = fenced ? null : /^(##|###)\s+(.*?)\s*#*\s*$/.exec(line);
    if (m) {
      const heading = page.headings[h++];
      const depth = m[1] === "##" ? 2 : 3;
      const text = heading?.text ?? m[2];
      const anchor = heading?.id ?? "";
      if (depth === 2) {
        two = { ...base, id: sectionId(id, anchor), anchor, parent: "", depth: 2, heading: text, under: "", markdown: "", shots: [] };
        three = null;
        out.push(two);
      } else {
        three = { ...base, id: sectionId(id, anchor), anchor, parent: two?.anchor ?? "", depth: 3, heading: text, under: two?.heading ?? "", markdown: "", shots: [] };
        out.push(three);
      }
    }
    if (two) two.markdown += `${line}\n`; else intro.push(line);
    if (three) three.markdown += `${line}\n`;
  }
  out[0].markdown = intro.join("\n").trim();
  for (const s of out) {
    s.markdown = s.markdown.trim();
    s.shots = [...s.markdown.matchAll(/\]\(shot:([a-z0-9-]+)\)/g)].map((x) => x[1]);
  }
  return out.filter((s) => !LEFT_OUT.has(s.anchor) && !(s.parent && LEFT_OUT.has(s.parent)));
}

/** Every piece of the guide. */
export function allSections(categories: GuideCategory[]): Section[] {
  return categories.flatMap((c) => c.pages.flatMap((p) => sectionsOf(p, c.title)));
}

/** The words of a piece without its Markdown signs, pictures and link addresses: what the search reads. */
export function wordsOf(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s*\[!(TIP|NOTE|IMPORTANT|WARNING)\]/gm, " ")
    .replace(/[#>*_`|]/g, " ");
}

/**
 * The first plain sentence or two of a piece, for a result's second line. Of a piece that opens with its steps, the
 * first step: what comes after the steps is a remark on them, and would read as if it were what the piece is about.
 */
export function leadOf(section: Section, max = 160): string {
  const body = section.depth === 1 ? section.markdown : section.markdown.replace(/^#{2,3}\s.*$/m, "");
  for (const block of body.split(/\r?\n\s*\r?\n/)) {
    let first = block.trim();
    if (!first || /^(#{2,3}\s|!\[|\||>|```)/.test(first)) continue;
    if (/^([-*]|\d+\.)\s/.test(first)) first = first.replace(/^([-*]|\d+\.)\s+/, "").split(/\r?\n\s*(?:[-*]|\d+\.)\s/)[0];
    // Bold, italic and code marks go without leaving a gap, so "**More**," reads "More," and not "More ,".
    const text = wordsOf(first.replace(/\*\*|`|(?<![A-Za-z0-9])[*_]|[*_](?![A-Za-z0-9])/g, "")).replace(/\s+/g, " ").trim();
    if (text.length < 20) continue;
    return text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")}…`;
  }
  return "";
}

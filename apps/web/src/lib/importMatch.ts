/*
 * Step 11: "Match your columns". After a check, each heading of the person's file is shown with the field it is read
 * as, in a list they can change; the next check or import writes the chosen field's own heading over the file's, so
 * the API reads the file as it always has. These helpers read and rewrite a CSV file's heading line.
 */

/** A heading as the importer compares it: lower case, spaces and hyphens as underscores ("Due date" is "due_date"). */
export function normalizeHeading(h: string): string {
  return h.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/^_+|_+$/g, "");
}

/** The file without its byte order mark, split at the end of its first line (a line break inside quotes does not count). */
function splitHead(csv: string): { head: string; rest: string } {
  const text = csv.replace(/^\uFEFF/, "");
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) {
      const end = ch === "\r" && text[i + 1] === "\n" ? i + 2 : i + 1;
      return { head: text.slice(0, i), rest: text.slice(end) };
    }
  }
  return { head: text, rest: "" };
}

/** The separator, as the importer works it out: semicolons when the first line has more of them than commas. */
export function delimiterOf(line: string): "," | ";" {
  return (line.match(/;/g)?.length ?? 0) > (line.match(/,/g)?.length ?? 0) ? ";" : ",";
}

function cells(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** The headings of a CSV file, as written. */
export function headingsOf(csv: string): string[] {
  const { head } = splitHead(csv);
  return cells(head, delimiterOf(head)).map((h) => h.trim());
}

/** The file with its heading line replaced (the rows untouched); an empty heading is a column not read. */
export function rewriteHeadings(csv: string, headings: string[]): string {
  const { head, rest } = splitHead(csv);
  const d = delimiterOf(head);
  const cell = (v: string) => (v.includes(d) || /["\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `${headings.map(cell).join(d)}\n${rest}`;
}

/** For each heading, the field the importer reads it as (from its table of headings), or null. */
export function suggestFields(headings: string[], columns: Record<string, string>): (string | null)[] {
  return headings.map((h) => columns[normalizeHeading(h)] ?? null);
}

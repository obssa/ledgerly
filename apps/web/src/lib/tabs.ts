/**
 * Tabs inside a page, kept in the address as ?tab=key: a link can open one, and a save (which refreshes the page)
 * stays on it. The first tab has no ?tab, so the page's plain address opens it. Only the open tab is drawn, so a
 * page with many parts (a project, an asset, an item) no longer stacks them all one under another.
 */
export type PageTab<K extends string = string> = { key: K; label: string; count?: number };

type Query = Record<string, string | string[] | undefined>;

/** The open tab: the one named in ?tab=, or the first when it names none of them (or one not shown to this role). */
export function pickTab<K extends string>(tabs: readonly PageTab<K>[], value: string | string[] | undefined): K {
  const wanted = Array.isArray(value) ? value[0] : value;
  return (tabs.find((t) => t.key === wanted) ?? tabs[0]).key;
}

/** The address of a tab: the page's other query (a period, a filter) is kept; the first tab drops ?tab. */
export function tabHref(path: string, query: Query, key: string, first: string): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (name === "tab" || value === undefined) continue;
    for (const v of [value].flat()) params.append(name, v);
  }
  if (key !== first) params.set("tab", key);
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

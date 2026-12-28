"use client";

import { useCallback, useSyncExternalStore } from "react";

type Which = { field?: string; name?: string };

/** The field: by its id, or by its name in the page's forms (a field whose id is made up by React). */
function find({ field, name }: Which): Element | null {
  if (field) return document.getElementById(field);
  return name ? document.querySelector(`#content form [name="${CSS.escape(name)}"]`) : null;
}

/** Its value, or null where the page has no such field. */
function fieldValue(which: Which): string | null {
  const el = find(which);
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value.trim() : null;
}

/**
 * What a field of the form below says, in the page's title as it is typed (28 Dec 2026): the number of the invoice,
 * quote or journal being written, the supplier's number of a bill, the name of a new customer. The title stays at the
 * top of the window while the form scrolls (PageTitle on an entry page), so what is being worked on is always in
 * sight. `initial` is shown until the field is there (the next number in the sequence), so the first paint has it.
 * The field is found by its id (or its name), wherever the form draws it. Typing announces itself; a kept draft put back and the
 * assistant's filling come a moment after the form appears, so the field is read again then.
 */
export function FormValue({ field, name, initial = "", prefix = "", className = "num" }: {
  /** The id of the field to show. */
  field?: string;
  /** Or its name, where its id is not fixed. */
  name?: string;
  /** Shown until the field is there. */
  initial?: string;
  /** Words before it, such as "No. ". */
  prefix?: string;
  className?: string;
}) {
  const subscribe = useCallback((changed: () => void) => {
    const onEvent = (e: Event) => {
      const t = e.target;
      if (t instanceof Element && (field ? t.id === field : t.getAttribute("name") === name)) changed();
    };
    document.addEventListener("input", onEvent, true);
    document.addEventListener("change", onEvent, true);
    const later = [window.setTimeout(changed, 0), window.setTimeout(changed, 600), window.setTimeout(changed, 2000)];
    return () => {
      document.removeEventListener("input", onEvent, true);
      document.removeEventListener("change", onEvent, true);
      later.forEach((t) => window.clearTimeout(t));
    };
  }, [field, name]);
  const value = useSyncExternalStore(subscribe, () => fieldValue({ field, name }) ?? initial.trim(), () => initial.trim());
  if (!value) return null;
  return <span data-form-value={field ?? name} className={className}>{prefix}{value}</span>;
}

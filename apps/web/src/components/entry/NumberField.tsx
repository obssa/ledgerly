"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/Link";
import { checkDocumentNumber, checkTheirNumber } from "@/app/(app)/number-check-actions";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Our own number of a document (1 Jan 2027): the person takes the one the system gives, or types their own, and the
 * number shown is the number saved.
 *
 *  - Untouched, it is the next in the sequence for the document's date: the number carries the date's month and year,
 *    so it is asked again when the date moves. Left as shown it is not sent (lib/invoice.ts), and the API takes the
 *    next free one as it saves; the saved page says so if that is not the one shown (NumberSavedNote).
 *  - Typed, it is checked as it is typed: one already used is said at once, with the next free one to take instead.
 *    Saving checks again.
 *  - From a book (manual numbering) there is no next number: it is always typed.
 *  - Already in the books, or with the other party (a posted document being edited, a sent quote or a confirmed order
 *    being revised): it keeps its number unless another is typed, and the one it had stays in its history.
 *
 * An untouched number is not kept with an unfinished form (data-draft="off"): when the form opens again it shows the
 * next number as it is then, never one that has been taken since.
 */
export function NumberField({ type, label, date, saved = "", suggested, suggestedFor = "", manual, custom, exceptId, locked, invalid, what, history = false }: {
  /** The kind of document, as the API names it ("invoice", "expense", "vendor_credit"). */
  type: string;
  label: string;
  /** The document's date (YYYY-MM-DD). */
  date?: string;
  /** The number the document already has (a draft saved before): it keeps it unless another is typed. */
  saved?: string;
  /** The next number in the sequence as the page was drawn ("" from a book), and the date it was worked out for. */
  suggested: string;
  suggestedFor?: string;
  /** Numbers are typed from a pre-printed book. */
  manual: boolean;
  /** A person may type their own number instead of the next one. */
  custom: boolean;
  /** The document being changed, which may keep its own number. */
  exceptId?: string;
  /** Why the number cannot be changed here. */
  locked?: string;
  invalid?: boolean;
  /** What this number is, where the form has two (a bill's own number beside the supplier's). */
  what?: string;
  /** Posted, sent or confirmed already: a number typed here replaces it, and the one it had is kept in its history. */
  history?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [next, setNext] = useState(saved ? "" : suggested);
  const [value, setValue] = useState(saved || suggested);
  const [answer, setAnswer] = useState<{ key: string; free: boolean; message: string; next: string | null } | null>(null);
  const shown = useRef(saved ? "" : suggested);      // the next number the field last showed
  const askedFor = useRef(suggestedFor);             // the date that one was worked out for
  const told = useRef(false);                        // set when the form fills the field itself: the page's title reads it again
  const start = saved || next;                       // what the field says untouched
  const typed = value.trim();
  const own = typed !== "" && typed !== start;
  const readOnly = Boolean(locked) || (!manual && !custom);
  const day = date && DAY.test(date) ? date : null;

  const put = (n: string) => { told.current = true; setValue(n); };
  useEffect(() => {
    if (!told.current) return;
    told.current = false;
    input.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [value]);

  // The next number for the document's date, asked again when the date moves; a number typed stays as typed.
  useEffect(() => {
    if (saved || manual || locked || !day || day === askedFor.current) return;
    let gone = false;
    const timer = setTimeout(async () => {
      const check = await checkDocumentNumber(type, day, "");
      if (gone || !check?.next_number) return;
      const before = shown.current;
      const n = check.next_number;
      askedFor.current = day;
      shown.current = n;
      setNext(n);
      told.current = true;
      setValue((v) => (v.trim() === "" || v.trim() === before ? n : v));
    }, 300);
    return () => { gone = true; clearTimeout(timer); };
  }, [type, day, saved, manual, locked]);

  // A number typed: whether it is free, asked a moment after the typing stops.
  const key = `${day ?? ""}|${typed.toLowerCase()}`;
  useEffect(() => {
    if (!own || readOnly) return;
    let gone = false;
    const timer = setTimeout(async () => {
      const check = await checkDocumentNumber(type, day, typed, exceptId);
      if (gone) return;
      setAnswer(check && check.free !== null ? { key, free: check.free, message: check.message ?? "", next: check.next_number } : null);
    }, 400);
    return () => { gone = true; clearTimeout(timer); };
  }, [own, readOnly, type, day, typed, exceptId, key]);
  const found = own && !readOnly && answer?.key === key ? answer : null;
  const taken = found !== null && !found.free;
  // What to take instead: the number it had, or the next in the sequence (which then counts as untouched).
  const instead = saved || (taken ? found.next : null);
  const use = (n: string) => {
    if (!saved) { shown.current = n; setNext(n); }
    put(n);
    input.current?.focus();
  };
  const flagged = invalid || taken;

  const hint = locked ? locked
    : saved && history ? (readOnly ? "It keeps its number." : "It keeps this number unless you type another: each number once, and the one it had stays in its history.")
    : saved ? (readOnly ? "Given when it was first saved." : "Given when it was first saved. Type another to change it: each number once.")
    : manual ? "From your book: each number once."
    : !custom ? "Next in the sequence."
    : typed === "" ? "Left empty, it takes the next in the sequence when saved."
    : "Next in the sequence; type your own if you like (each number once).";

  return (
    <div data-draft={own ? undefined : "off"}>
      <label className="field-label" htmlFor="number">{label}</label>
      <input ref={input} className={`field num ${flagged ? "!border-bad" : ""}`} id="number" name="number" value={value} maxLength={40}
        readOnly={readOnly} required={manual && !saved && !locked} aria-invalid={flagged || undefined} aria-describedby="number-hint"
        onChange={(e) => { if (!readOnly) setValue(e.target.value); }} />
      {!saved && next && <input type="hidden" name="number_suggested" value={next} />}
      {taken ? (
        <div id="number-hint" role="alert" className="mt-1.5 text-[12.5px] text-bad">
          <p>{found.message}</p>
          {instead && instead !== typed && <button type="button" className="btn mt-1.5" onClick={() => use(instead)}>Use {instead}</button>}
        </div>
      ) : (
        <p id="number-hint" className="mt-1.5 text-[12.5px] text-muted">
          {what ? `${what} ` : ""}{found?.free ? "Your own number: it is free, and it is saved as typed." : hint}
        </p>
      )}
    </div>
  );
}

/** Where the document that already carries their number opens. */
const THEIR_PAGE: Record<string, string> = { expense: "/expenses", sales_receipt: "/sales-receipts", vendor_credit: "/bills" };

/**
 * The other party's own number on a document of ours: the receipt of an expense, the till slip of a cash sale, a
 * supplier's credit note number. Checked as it is typed against their other documents of that kind. A warning, never a
 * refusal: two suppliers may use the same number, and the same receipt entered twice is what it is there to catch.
 * (A bill's number is stricter, once per supplier: BillNumberField.)
 */
export function TheirNumberField({ type, contactId, exceptId, label, hint, defaultValue = "", invalid, maxLength = 60 }: {
  type: "expense" | "sales_receipt" | "vendor_credit";
  /** Whose number it is; not asked until one is chosen. */
  contactId: string;
  exceptId?: string;
  label: string;
  hint?: string;
  defaultValue?: string;
  invalid?: boolean;
  maxLength?: number;
}) {
  const [typed, setTyped] = useState(defaultValue);
  const [answer, setAnswer] = useState<{ key: string; message: string; id: string } | null>(null);
  const key = `${contactId}|${typed.trim().toLowerCase()}`;
  useEffect(() => {
    const reference = typed.trim();
    if (!contactId || reference === "") return;
    let gone = false;
    const timer = setTimeout(async () => {
      const check = await checkTheirNumber(type, contactId, reference, exceptId);
      if (gone) return;
      setAnswer(check?.clash ? { key, message: check.message ?? "", id: check.clash.id } : null);
    }, 400);
    return () => { gone = true; clearTimeout(timer); };
  }, [type, contactId, typed, exceptId, key]);
  const clash = typed.trim() !== "" && answer?.key === key ? answer : null;

  return (
    <div>
      <label className="field-label" htmlFor="reference">{label}</label>
      <input className={`field ${invalid ? "!border-bad" : ""}`} id="reference" name="reference" defaultValue={defaultValue} maxLength={maxLength}
        aria-invalid={invalid || undefined} aria-describedby={clash || hint ? "reference-hint" : undefined}
        onInput={(e) => setTyped(e.currentTarget.value)} onBlur={(e) => setTyped(e.currentTarget.value)} />
      {clash ? (
        <p id="reference-hint" role="status" data-their-number="" className="mt-1.5 text-[13px] text-warn">
          {clash.message} <Link href={`${THEIR_PAGE[type]}/${encodeURIComponent(clash.id)}`} target="_blank" className="font-semibold underline">Open it ↗</Link>
        </p>
      ) : hint ? <p id="reference-hint" className="mt-1.5 text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}

/**
 * On a saved document's page, once, when it was saved under another number than its form showed (someone took that one
 * while the form was being filled in): the server gave the next free one, and this says so. `was` comes from the
 * address the form's action opened (lib/numbering.ts, numberShown).
 */
export function NumberSavedNote({ was, number }: { was?: string | string[]; number: string | null }) {
  const shown = typeof was === "string" ? was.trim().slice(0, 40) : "";
  if (!shown || !number || shown === number) return null;
  return (
    <p role="status" data-number-note="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">
      Saved as <span className="num">{number}</span>, the next free number for its date. The form showed <span className="num">{shown}</span>.
    </p>
  );
}

"use client";

import { useEffect, useState } from "react";
import { answerSuggestion, rememberSupplierAccount, suggestionsFor, type SuggestingForm } from "@/app/(app)/assist/actions";
import { useDates } from "@/components/DatePrefs";
import type { AssistAgreed, AssistSuggestions, SuggestionPart } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useAssist } from "./store";

/*
 * Suggestions from the company's own books, under a form's customer or supplier: the account and tax their documents
 * usually go to, their usual terms, class and location, the size of their documents, and their last one to fill this
 * one like it. Asked for once, when the person chooses who it is for, never on page load. Nothing is put on the form
 * until the person presses Use, and nothing is saved until they save the form. "Remember this" makes an account the
 * supplier's own, through the supplier's own route, and only when the person presses it.
 */

/** What the form does with each part when the person presses Use. A part the form has no use for is left out. */
export interface SuggestionUses {
  account?: (id: string) => void;
  tax?: (id: string | null) => void;
  terms?: (id: string) => void;
  class?: (id: string) => void;
  location?: (id: string) => void;
  last?: (last: NonNullable<AssistSuggestions["last"]>) => void;
}

/** What the form has now, so a suggestion it already follows is not offered. */
export interface SuggestionNow { account?: string; tax?: string | null; terms?: string; class?: string; location?: string; linesFilled: boolean }

const NOUN: Record<SuggestingForm, [string, string]> = {
  invoice: ["invoice", "invoices"], sales_receipt: ["sale", "sales"], quote: ["invoice", "invoices"], sales_order: ["invoice", "invoices"],
  bill: ["bill", "bills"], purchase_order: ["bill", "bills"], expense: ["purchase", "purchases"],
};
const LAST_NOUN: Record<string, string> = { invoice: "invoice", sales_receipt: "cash sale", bill: "bill", expense: "expense" };

const of = (a: AssistAgreed) => (a.uses === a.of ? `all ${a.of} of the last ${a.of}` : `${a.uses} of the last ${a.of}`);

export function FormSuggestions({ form, contactId, supplier, uses, now }: {
  form: SuggestingForm;
  /** The customer or supplier the person has just chosen; null until they choose one. */
  contactId: string | null;
  /** The party is a supplier, whose usual account can be remembered as theirs. */
  supplier: boolean;
  uses: SuggestionUses;
  now: SuggestionNow;
}) {
  const { offered, may } = useAssist();
  const { date: written } = useDates();
  const [got, setGot] = useState<{ for: string; s: AssistSuggestions } | null>(null);
  const [done, setDone] = useState<{ for: string; parts: Partial<Record<SuggestionPart, "used" | "dismissed">> }>({ for: "", parts: {} });
  const [remembered, setRemembered] = useState<{ for: string; text: string } | null>(null);

  useEffect(() => {
    if (!offered || !contactId) return;
    let gone = false;
    suggestionsFor(form, contactId).then((s) => {
      if (!gone && s) setGot({ for: contactId, s });
    }).catch(() => undefined);
    return () => { gone = true; };
  }, [offered, form, contactId]);

  const s = got && got.for === contactId ? got.s : null;
  if (!offered || !contactId || !s || s.documents === 0) return null;
  // What the person answered on this form, for this contact: an answered part is not offered again here.
  const answered = done.for === contactId ? done.parts : {};
  const gone = Object.keys(answered) as SuggestionPart[];
  const answer = (part: SuggestionPart, how: "used" | "dismissed") => {
    setDone({ for: contactId, parts: { ...answered, [part]: how } });
    void answerSuggestion(form, contactId, part, how).catch(() => undefined);
  };
  const [one, many] = NOUN[form];

  const rows: { part: SuggestionPart; text: string; use: () => void }[] = [];
  if (s.account && uses.account && now.account !== s.account.id && !gone.includes("account")) {
    const a = s.account;
    rows.push({ part: "account", text: `Usually ${a.code} ${a.name} · ${of(a)}`, use: () => uses.account!(a.id) });
  }
  if (s.tax && uses.tax && (now.tax ?? null) !== s.tax.id && !gone.includes("tax")) {
    const t = s.tax;
    rows.push({ part: "tax", text: `${t.id === null ? "Usually no tax" : `Usually ${t.name}`} · ${of(t)}`, use: () => uses.tax!(t.id) });
  }
  if (s.terms && uses.terms && now.terms !== s.terms.id && !gone.includes("terms")) {
    const t = s.terms;
    rows.push({ part: "terms", text: `Usually on ${t.name} · ${of(t)}`, use: () => uses.terms!(t.id) });
  }
  if (s.class && uses.class && now.class !== s.class.id && !gone.includes("class")) {
    const c = s.class;
    rows.push({ part: "class", text: `Usually class ${c.name} · ${of(c)}`, use: () => uses.class!(c.id) });
  }
  if (s.location && uses.location && now.location !== s.location.id && !gone.includes("location")) {
    const l = s.location;
    rows.push({ part: "location", text: `Usually ${l.name} · ${of(l)}`, use: () => uses.location!(l.id) });
  }
  const last = s.last && uses.last && !now.linesFilled && !gone.includes("last") ? s.last : null;
  // After their usual account was used: it can become the supplier's own, for every bill after this one.
  const remember = supplier && may.includes("contacts.edit") && answered.account === "used" && s.account && !s.saved.account
    && (!remembered || remembered.for !== contactId) ? s.account : null;
  if (rows.length === 0 && !last && !s.amounts && !remember && !(remembered && remembered.for === contactId)) return null;

  return (
    <section aria-label="Suggestions from your books" data-assist="suggestions" className="mt-2 rounded-lg border border-brand/30 bg-brand-tint/30 p-2.5 text-[13px]">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">From your books</p>
      {s.amounts && (
        <p className="mt-1 text-muted">
          {s.amounts.of === s.documents ? `Their ${s.amounts.of} ${many}` : `${s.amounts.of} of their ${many}`} in the last two years: usually{" "}
          <span className="num">{formatMoney(s.amounts.typical, s.amounts.currency)}</span>, from <span className="num">{formatMoney(s.amounts.low, s.amounts.currency)}</span>
          {" "}to <span className="num">{formatMoney(s.amounts.high, s.amounts.currency)}</span>.
        </p>
      )}
      {rows.length > 0 && (
        <ul className="mt-1.5 space-y-1.5">
          {rows.map((r) => (
            <li key={r.part} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{r.text}</span>
              <button type="button" className="btn min-h-8 px-2.5 text-[12.5px]" onClick={() => { r.use(); answer(r.part, "used"); }}>Use</button>
              <button type="button" className="text-[12.5px] font-semibold text-muted hover:underline" aria-label={`Not this: ${r.text}`}
                onClick={() => answer(r.part, "dismissed")}>Not this</button>
            </li>
          ))}
        </ul>
      )}
      {last && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" className="btn min-h-8 px-2.5 text-[12.5px]" onClick={() => { uses.last!(last); answer("last", "used"); }}>Fill like last time</button>
          <span className="text-muted">
            The lines of their last {LAST_NOUN[last.type] ?? one}, {last.number}{last.date ? ` of ${written(last.date)}` : ""}: <span className="num">{formatMoney(last.total, last.currency)}</span>
          </span>
        </p>
      )}
      {remember && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>Always start their {many} on {remember.code} {remember.name}?</span>
          <button type="button" className="btn min-h-8 px-2.5 text-[12.5px]" onClick={async () => {
            const done_ = await rememberSupplierAccount(contactId, remember.id);
            setRemembered({ for: contactId, text: done_.ok ? `Saved: ${remember.code} ${remember.name} is now this supplier's account.` : done_.message });
          }}>Remember this</button>
        </p>
      )}
      {remembered && remembered.for === contactId && <p role="status" className="mt-1.5 text-muted">{remembered.text}</p>}
    </section>
  );
}

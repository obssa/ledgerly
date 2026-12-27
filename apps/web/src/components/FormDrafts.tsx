"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { draftKey, forgetAll, forgetOld, keepable, keptAgo, readDraft, sameFields, type DraftEntry } from "@/lib/formDraft";
import { clearHandoff, fieldsFor, take, type Fill } from "@/lib/assist/handoff";
import type { FormId } from "@/lib/assist/intents";
import { PREPARED_FIELD } from "@/lib/assist/prepared";
import { shownAll } from "@/lib/shownPage";
import { phoneOrEmpty } from "@/lib/validate";

/**
 * Unfinished forms, kept in this browser until they are saved (lib/formDraft.ts says what is kept and for how long).
 * Whose they are: the company worked in and the person, set by the app's pages (DatePrefsBoundary). Outside them
 * (sign-in, company set-up, which keeps its own draft on the server) forms keep nothing here.
 */
const DraftScope = createContext<string | null>(null);

export function useDraftScope(): string | null {
  return useContext(DraftScope);
}

export function draftStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // private windows and blocked site data: forms simply keep nothing
  }
}

function read(key: string) {
  const s = draftStorage();
  try { return s ? readDraft(s.getItem(key)) : null; } catch { return null; }
}
function write(key: string, value: object | null) {
  const s = draftStorage();
  try {
    if (!s) return;
    if (value === null) s.removeItem(key);
    else s.setItem(key, JSON.stringify({ at: Date.now(), ...value }));
  } catch { /* storage full or blocked: the form still works */ }
}

export function DraftScopeProvider({ scope, children }: { scope: string | null; children: ReactNode }) {
  useEffect(() => {
    const s = draftStorage();
    if (s) try { forgetOld(s); } catch { /* blocked */ }
  }, []);
  return (
    <>
      <ForgetOnSignOut />
      <DraftScope.Provider value={scope}>{children}</DraftScope.Provider>
    </>
  );
}

/**
 * Signing out forgets every unfinished form in this browser (the sign-out forms are marked data-signout), and whatever
 * the assistant was handing to a form. On every page with a sign-out button: the app's pages and the company chooser.
 */
export function ForgetOnSignOut() {
  useEffect(() => {
    const onSubmit = (e: Event) => {
      if (e.target instanceof HTMLFormElement && e.target.hasAttribute("data-signout")) {
        const st = draftStorage();
        if (st) try { forgetAll(st); } catch { /* blocked */ }
        // And whatever the assistant was handing to a form that has not opened yet.
        const tab = handoffStorage();
        if (tab) try { clearHandoff(tab); } catch { /* blocked */ }
      }
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);
  return null;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const isControl = (e: Element): e is Control => e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement;

/** The form's fields as typed now (only those named in `only`, when given). */
export function collect(form: HTMLFormElement, only?: readonly string[]): DraftEntry[] {
  const out: DraftEntry[] = [];
  for (const el of Array.from(form.elements)) {
    if (!isControl(el) || el.disabled || el.closest('[data-draft="off"]') || (only && !only.includes(el.name))) continue;
    const type = el instanceof HTMLSelectElement ? "select" : el instanceof HTMLTextAreaElement ? "textarea" : el.type;
    if (!keepable(el.name, type, el.getAttribute("autocomplete") ?? "")) continue;
    if (el instanceof HTMLInputElement && (type === "checkbox" || type === "radio")) out.push([el.name, el.value, el.checked]);
    else if (el instanceof HTMLSelectElement && el.multiple) continue;
    else out.push([el.name, type === "tel" ? phoneOrEmpty(el.value) : el.value]); // only a calling code is no number
  }
  return out;
}

/** Puts kept values back, as typing and clicking would, so React state follows (as SearchableSelects does). */
export function apply(form: HTMLFormElement, fields: DraftEntry[]) {
  const seen = new Map<string, number>();
  const wanted = new Map<string, DraftEntry[]>();
  for (const f of fields) wanted.set(f[0], [...(wanted.get(f[0]) ?? []), f]);
  for (const el of Array.from(form.elements)) {
    if (!isControl(el) || el.disabled || !el.name || !wanted.has(el.name)) continue;
    if (el instanceof HTMLInputElement && el.type === "radio") {
      const want = wanted.get(el.name)?.find((w) => w[1] === el.value);
      if (want?.[2] && !el.checked) el.click();
      continue;
    }
    const n = seen.get(el.name) ?? 0;
    seen.set(el.name, n + 1);
    const want = wanted.get(el.name)?.[n];
    if (!want) continue;
    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      if (el.checked !== Boolean(want[2])) el.click();
      continue;
    }
    // A phone kept as only its calling code (a draft from before 27 Dec 2026) comes back as no number.
    const value = el instanceof HTMLInputElement && el.type === "tel" ? phoneOrEmpty(want[1]) : want[1];
    if (el.value === value) continue;
    if (el instanceof HTMLSelectElement && !Array.from(el.options).some((o) => o.value === value)) continue; // a choice gone since
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

export interface Draft {
  /** When what is shown was kept, if the form opened with a kept draft. */
  restoredAt: number | null;
  /** Back to what the form opened with, and the draft gone. */
  discard: () => void;
  /** Saved: the draft goes. */
  forget: () => void;
  /** The form was sent; if the page then moves on before an answer (a redirect), the draft goes. */
  sending: (on: boolean) => void;
  /** Kept from now on as if the person had typed: what the assistant fills in is theirs to finish later. */
  touch: () => void;
}

/**
 * Keeps a form's fields as typed in this browser until it is saved, and puts them back when it opens again.
 * `only` limits it to the named fields (a form whose other fields live in React state, which useStateDraft keeps).
 */
export function useFormDraft(form: RefObject<HTMLFormElement | null>, { id, enabled = true, only }: { id?: string; enabled?: boolean; only?: readonly string[] } = {}): Draft {
  const scope = useDraftScope();
  const path = usePathname();
  const key = useRef<string | null>(null);
  const base = useRef<DraftEntry[]>([]);
  const sent = useRef(false);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  useEffect(() => {
    const el = form.current;
    if (!enabled || !scope || !el || !draftStorage()) return;
    // A form with no name is told apart by its place among the page's forms: the forms of the pages the router keeps
    // hidden do not count, so the place, and the draft, are the same however the page was reached.
    const k = draftKey(scope, path, id ?? (el.id || el.getAttribute("name") || String(shownAll("form[data-action-form]").indexOf(el))));
    base.current = collect(el, only);
    if (base.current.length === 0) return;
    key.current = k;
    const kept = read(k);
    if (kept?.fields && !sameFields(kept.fields, base.current)) {
      apply(el, kept.fields);
      queueMicrotask(() => setRestoredAt(kept.at));
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      timer = null;
      if (!form.current) return;
      const now = collect(form.current, only);
      write(k, sameFields(now, base.current) ? null : { fields: now });
    };
    const changed = () => { if (timer) clearTimeout(timer); timer = setTimeout(save, 500); };
    const flush = () => { if (timer) { clearTimeout(timer); save(); } };
    el.addEventListener("input", changed);
    el.addEventListener("change", changed);
    window.addEventListener("pagehide", flush);
    return () => {
      el.removeEventListener("input", changed);
      el.removeEventListener("change", changed);
      window.removeEventListener("pagehide", flush);
      if (sent.current) { if (timer) clearTimeout(timer); write(k, null); } else flush();
    };
    // Once per form, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, scope, path, id]);

  return {
    restoredAt,
    discard: () => {
      if (form.current) apply(form.current, base.current);
      if (key.current) write(key.current, null);
      setRestoredAt(null);
    },
    forget: () => {
      if (key.current) write(key.current, null);
      if (form.current) base.current = collect(form.current, only);
      setRestoredAt(null);
    },
    sending: (on) => { sent.current = on; },
    touch: () => undefined,   // fields are kept as their input events come, the assistant's included
  };
}

/**
 * Keeps a form's React state (an invoice's lines, its customer and dates) in this browser until it is saved, and
 * gives it back through `restore` when the form opens again. `value` must be plain data (JSON).
 */
export function useStateDraft<T>(id: string, value: T, restore: (value: T) => void, enabled = true): Draft {
  const scope = useDraftScope();
  const path = usePathname();
  const key = enabled && scope ? draftKey(scope, path, id) : null;
  const json = JSON.stringify(value);
  const base = useRef<string | null>(null);
  const sent = useRef(false);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const restoreRef = useRef(restore);
  useEffect(() => { restoreRef.current = restore; });
  // Kept only once the person has typed or clicked: what the form fills in by itself as it opens (a due date from
  // the terms, a rate) is part of what it opened with.
  const touched = useRef(false);
  const restored = useRef(false);
  useEffect(() => {
    const on = () => { touched.current = true; };
    const kinds = ["input", "change", "pointerdown", "keydown"] as const;
    for (const k of kinds) document.addEventListener(k, on, true);
    return () => { for (const k of kinds) document.removeEventListener(k, on, true); };
  }, []);

  useEffect(() => {
    if (!key || !draftStorage()) return;
    base.current = json;
    const kept = read(key);
    if (kept && "value" in kept && JSON.stringify(kept.value) !== json) {
      restored.current = true;
      restoreRef.current(kept.value as T);
      queueMicrotask(() => setRestoredAt(kept.at));
    }
    return () => { if (sent.current) write(key, null); };
    // Once per form, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!key || base.current === null) return;
    if (!touched.current) {
      if (!restored.current) base.current = json;
      return;
    }
    const t = setTimeout(() => write(key, json === base.current ? null : { value: JSON.parse(json) }), 500);
    return () => clearTimeout(t);
  }, [key, json]);

  return {
    restoredAt,
    discard: () => {
      if (base.current !== null) restoreRef.current(JSON.parse(base.current) as T);
      if (key) write(key, null);
      setRestoredAt(null);
    },
    forget: () => {
      if (key) write(key, null);
      base.current = json;
      setRestoredAt(null);
    },
    sending: (on) => { sent.current = on; },
    touch: () => { touched.current = true; },
  };
}

/** "Not saved yet: we kept what you typed here 3 min ago. Discard it" */
export function DraftNotice({ at, onDiscard }: { at: number | null; onDiscard: () => void }) {
  if (at === null) return null;
  return (
    <p role="status" className="col-span-full mb-4 flex w-full basis-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[#cfe3dc] bg-[#f0faf7] px-3 py-2 text-[13px] text-ink">
      <span><b>Not saved yet:</b> we kept what you typed here {keptAgo(at)}.</span>
      <button type="button" className="font-semibold text-brand underline-offset-2 hover:underline" onClick={onDiscard}>Discard it</button>
    </p>
  );
}

// ---- Filled in by the assistant -----------------------------------------------------------------------------------

/** This tab's own storage, where the assistant leaves what it prepared for the form it opens (lib/assist/handoff.ts). */
export function handoffStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * What the assistant prepared for this form, taken once as the form opens (and gone from the tab whether it is for
 * this form or not). Null when there is none, or for a form that is not a new one (`enabled` false).
 */
export function useAssistFill(form: FormId, enabled = true): Fill | null {
  const scope = useDraftScope();
  const [fill, setFill] = useState<Fill | null>(null);
  const took = useRef(false);
  useEffect(() => {
    if (!enabled || took.current) return;
    took.current = true;
    const tab = handoffStorage();
    const found = tab ? take(tab, form, Date.now(), scope) : null;
    if (found) queueMicrotask(() => setFill(found));
  }, [enabled, form, scope]);
  return fill;
}

/**
 * Says the form was filled in by the assistant, and what it could not put in, until the form is saved. Carries the
 * field that has the save logged as prepared with the assistant (lib/assist/logged.ts).
 */
export function AssistNotice({ fill, notes = [] }: { fill: Fill | null; notes?: string[] }) {
  if (!fill) return null;
  return (
    <div role="status" data-assist="filled" className="col-span-full mb-4 w-full basis-full rounded-lg border border-[#cfe3dc] bg-[#f0faf7] px-3 py-2 text-[13px] text-ink">
      <input type="hidden" name={PREPARED_FIELD} value="1" />
      <p><b>Filled in by the assistant.</b> Check each field, then save.</p>
      {notes.length > 0 && <ul className="mt-1 list-disc pl-5 text-muted">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </div>
  );
}

/**
 * A new customer's, supplier's or product's form filled in from what was said: each field takes its value as typing
 * would, so the form's own checks and its kept draft follow. Put inside the form.
 */
export function AssistFields({ form }: { form: FormId }) {
  const fill = useAssistFill(form);
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = anchor.current?.closest("form");
    if (!fill || !el) return;
    // After the form's own first effects (its kept draft reads the fields as they open), as a person would type.
    const t = setTimeout(() => apply(el, fieldsFor(form, fill.said)), 0);
    return () => clearTimeout(t);
  }, [fill, form]);
  return <><span ref={anchor} hidden /><AssistNotice fill={fill} /></>;
}

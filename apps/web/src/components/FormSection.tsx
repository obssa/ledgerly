"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { isBarePrefix } from "@/lib/validate";

/** A titled group of fields on a long form; every group after the first is set off by a line. */
export function FormSection({ title, hint, first = false, children }: { title: string; hint?: ReactNode; first?: boolean; children: ReactNode }) {
  return (
    <section className={first ? undefined : "mt-7 border-t border-line pt-6"}>
      <h3 className="text-[15px] font-bold">{title}</h3>
      {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

type Typed = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** A field that holds something: not empty, and not only a phone's country code (PhoneInput fills that in by itself). */
function holdsSomething(field: EventTarget | null): boolean {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return false;
  const el = field as Typed;
  if (el instanceof HTMLInputElement && (el.type === "hidden" || el.type === "checkbox")) return false;
  return el instanceof HTMLInputElement && el.type === "tel" ? !isBarePrefix(el.value, el.dataset.dial) : el.value.trim() !== "";
}

/**
 * A group nobody has to fill in: closed until it is opened, with "Optional" beside its title. Its fields are sent
 * whether it is open or not. It opens by itself when it holds something: a saved value (`open`), a field the server
 * refused (`open`), or what was typed before and kept (FormDrafts puts it back as typing would).
 */
export function OptionalSection({ title, hint, open = false, children }: { title: string; hint?: ReactNode; open?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  // A refusal that arrives later (the save came back with a field of this group marked) opens it.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setShown(true);
  }
  const filledIn = (e: FormEvent<HTMLDetailsElement>) => { if (!shown && holdsSomething(e.target)) setShown(true); };
  return (
    <details open={shown} onToggle={(e) => setShown(e.currentTarget.open)} onInput={filledIn} className="group mt-7 rounded-xl border border-line">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-canvas [&::-webkit-details-marker]:hidden">
        <span>
          <span className="text-[15px] font-bold">{title}</span>
          <span className="ml-2 text-[13px] text-muted">Optional</span>
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </summary>
      <div className="border-t border-line px-4 pb-4 pt-3.5">
        {hint && <p className="mb-3.5 text-[13px] text-muted">{hint}</p>}
        {children}
      </div>
    </details>
  );
}

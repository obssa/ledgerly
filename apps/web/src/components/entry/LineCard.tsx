"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import { Icon } from "@/components/app-shell/Icon";
import { draftStorage, useDraftScope } from "@/components/FormDrafts";
import { Card } from "@/components/ui";
import { cardsKey, minimisedCards, withCard } from "@/lib/lineCards";

/** Told to every card on the page when one is minimised or opened (the browser's own event only reaches other tabs). */
const CHANGED = "eb-cards-changed";

/** Where it is kept when the browser gives no storage (a private window, blocked site data): for this visit only. */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    const s = draftStorage();
    if (s) return s.getItem(key);
  } catch { /* blocked: this visit's memory */ }
  return memory.get(key) ?? null;
}

function write(key: string, value: string | null) {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    const s = draftStorage();
    if (s) {
      if (value === null) s.removeItem(key);
      else s.setItem(key, value);
    }
  } catch { /* storage full or blocked: the card still minimises, for this visit */ }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(CHANGED, changed);
  };
}

/**
 * A card of lines on an entry form that can be minimised (1 Jan 2027): its title is a button, and minimised it shows
 * one line in place of its rows, such as "3 lines · ETB 12,500.00". The rows stay in the page, hidden, so nothing
 * typed is lost and the form saves them all the same. Which cards a person keeps minimised is remembered in this
 * browser for each kind of form (lib/lineCards.ts).
 *
 * A card with a line to put right (`problem`) is open whatever was chosen, so what is wrong is never out of sight.
 * It opens minimised only after the page has loaded: the server does not know what this browser remembers.
 */
export function LineCard({ form, name, title, summary, problem = false, children }: {
  /** The kind of form, which the choice is remembered for: "bill", "invoice". */
  form: string;
  /** The card among the form's cards: "category", "item", "lines". */
  name: string;
  /** Its title, and its name among the page's sections. */
  title: string;
  /** What it says when minimised. */
  summary: string;
  /** A line in it has to be put right: it stays open. */
  problem?: boolean;
  children: ReactNode;
}) {
  const scope = useDraftScope();
  const key = cardsKey(scope ?? "-", form);
  const minimised = minimisedCards(useSyncExternalStore(subscribe, () => read(key), () => null)).includes(name);
  const open = !minimised || problem;
  const body = useId();
  return (
    <Card className="!p-2" label={title}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 pb-1 pt-1.5">
        <h2 className="text-[15px] font-bold">
          <button type="button" data-line-card={name} aria-expanded={open} aria-controls={body} disabled={problem}
            title={problem ? "A line here has to be put right first" : open ? "Minimise these lines" : "Show these lines"}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-line-soft disabled:hover:bg-transparent"
            onClick={() => write(key, withCard(read(key), name, !minimised))}>
            <Icon name="chevron" className={`size-4 text-muted transition-transform ${open ? "rotate-90" : ""}`} />
            {title}
          </button>
        </h2>
        {!open && <p className="num text-[13px] text-muted" data-line-card-summary="">{summary}</p>}
      </div>
      <div id={body} hidden={!open}>{children}</div>
    </Card>
  );
}

/**
 * Getting started: the first things a new company does, in the order they are best done, on the Overview. Nothing is
 * kept about progress: each step is done when the books themselves say so (a money account was made the company's
 * own, the opening balances are in and locked, somebody else was invited, an invoice exists). Three steps a company may rightly
 * have nothing to do for can be marked as not needed by an owner or admin (the company setting assistant.skipped).
 *
 * A person sees only the steps their own role can do; the list is gone when none is left to do, when an owner or
 * admin hides it, and by itself once the company is no longer new (assistant.getting_started).
 */

export type StartKey = "banks" | "opening" | "tax" | "team" | "invoice";

/** The steps a company can mark as not needed (AssistantSetting::SKIPPABLE on the API). */
export const SKIPPABLE: readonly StartKey[] = ["banks", "opening", "team"];

/**
 * The money accounts every company's chart starts with, by code (database/country-packs/_chart_ifrs_sme.json on the
 * API; a test compares them). They are placeholders until somebody makes one their own.
 */
export const CHART_MONEY_ACCOUNTS: Readonly<Record<string, string>> = {
  "1000": "Cash on hand",
  "1010": "Petty cash",
  "1100": "Bank account",
  "1150": "Mobile money",
};

/**
 * Whether a money account is the company's own: added by somebody, renamed, or given its bank's details or a float.
 * One that is still exactly as the chart made it says nothing about where the business keeps its money, so it does
 * not tick "Add your bank accounts" for a company that has only just been created.
 */
export function madeOwn(account: { code: string; name: string; bank_details?: object | null; float_amount?: string | null }): boolean {
  if (CHART_MONEY_ACCOUNTS[account.code] !== account.name) return true;
  if (account.float_amount != null) return true;
  return Object.values(account.bank_details ?? {}).some((v) => typeof v === "string" && v.trim() !== "");
}

/**
 * A step begun but not finished: still to do, with what is left in its own words and where it is finished (168: the
 * opening balances are in, and still to be checked and locked).
 */
export interface StartBegun {
  note: string;
  href: string;
  /** The button's word in place of "Open". */
  action: string;
}

/**
 * What the books say about one step: true when it is done, false when it is still to do, a StartBegun when it is
 * begun, null when this person's role cannot do the step (it is then not listed for them).
 */
export type StartFacts = Record<StartKey, boolean | StartBegun | null>;

export interface StartStep {
  key: StartKey;
  title: string;
  /** One line under the title: what the step is, or what was found. */
  note: string;
  /** Where it is done. */
  href: string;
  /** The guided tour that shows how (src/content/assist/tours). */
  tour: string;
  state: "done" | "todo" | "skipped";
  /** An owner or admin can say this company has nothing to do here. */
  skippable: boolean;
  /** The button's word, when not "Open" (a begun step: "Finish"). */
  action?: string;
}

const STEPS: readonly Omit<StartStep, "state" | "skippable">[] = [
  { key: "banks", title: "Add your bank accounts", note: "Each bank, wallet and cash account the business really has. The chart starts you with one of each to rename or add to.", href: "/banking?tab=new", tour: "new-bank-account" },
  { key: "opening", title: "Enter your opening balances", note: "What the business owned and owed on the day its books start here.", href: "/opening-balances", tour: "opening-balances" },
  { key: "tax", title: "Check your tax set-up", note: "The tax number on your invoices, and the rates you charge and withhold.", href: "/tax/rates", tour: "tax-rates" },
  { key: "team", title: "Invite your team", note: "Your accountant and staff, each with their own role.", href: "/settings/team", tour: "invite-team" },
  { key: "invoice", title: "Create your first invoice", note: "The books begin with the first thing you sell.", href: "/invoices/new", tour: "new-invoice" },
];

const DONE: Record<StartKey, string> = {
  banks: "You have a bank, wallet or cash account of your own.",
  opening: "Your opening balances are in and locked.",
  tax: "Your tax number is on file. The rates are there to check whenever you like.",
  team: "Somebody else is in the company with you.",
  invoice: "Your first invoice is in the books.",
};

const SKIPPED: Partial<Record<StartKey, string>> = {
  banks: "Marked as not needed: the accounts the chart came with are enough.",
  opening: "Marked as not needed: the business starts fresh here.",
  team: "Marked as not needed: you work alone.",
};

/** The steps this person is shown, in order, each with where it stands. */
export function startSteps(facts: StartFacts, skipped: readonly string[]): StartStep[] {
  return STEPS.filter((s) => facts[s.key] !== null).map((s) => {
    const skippable = SKIPPABLE.includes(s.key);
    const fact = facts[s.key];
    // Begun in the books counts before "not needed" too: what was begun is still to finish.
    if (typeof fact === "object" && fact !== null) return { ...s, note: fact.note, href: fact.href, action: fact.action, state: "todo", skippable };
    // Done in the books counts before "not needed": a team that was invited after all is simply done.
    const state = fact === true ? "done" : skippable && skipped.includes(s.key) ? "skipped" : "todo";
    return { ...s, note: state === "done" ? DONE[s.key] : state === "skipped" ? SKIPPED[s.key] ?? s.note : s.note, state, skippable };
  });
}

/**
 * 168: the opening balances step is done only once they are locked. Entered and not locked, it asks for the last
 * check: an owner or admin finishes it in the lock pop-up, anyone else who enters them is told who does.
 */
export function openingFact(o: { entered: boolean; locked: boolean; canLock: boolean }): boolean | StartBegun {
  if (o.locked) return true;
  if (!o.entered) return false;
  return o.canLock
    ? { note: "Your opening balances are in. Check them and lock them to finish.", href: "/opening-balances?do=lock-opening", action: "Finish" }
    : { note: "Your opening balances are in. Check them: an owner or admin locks them to finish.", href: "/opening-balances#finish", action: "Check" };
}

/** How far along the list is: the steps settled (done or not needed), and the one to do next. */
export function startProgress(steps: readonly StartStep[]): { settled: number; of: number; next: StartStep | null } {
  return { settled: steps.filter((s) => s.state !== "todo").length, of: steps.length, next: steps.find((s) => s.state === "todo") ?? null };
}

/** The list as it is kept after a step is marked as not needed, or that is taken back: always in the steps' own order. */
export function skippedAfter(skipped: readonly string[], key: string, on: boolean): StartKey[] {
  return SKIPPABLE.filter((k) => (k === key ? on : skipped.includes(k)));
}

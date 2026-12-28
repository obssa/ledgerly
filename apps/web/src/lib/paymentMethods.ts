import type { PaymentMethod } from "./api";

/**
 * The company's payment methods on a form (173). Each works like one of six kinds, and every rule tied to a cheque or to
 * cash follows the kind; the method says which of the company's it was ("Telebirr business"). A form sends both: the
 * method's id and its kind, so the API and every older rule read what they always read.
 */

/** The six kinds a method works like, in the order the forms have always listed them. */
export const KINDS = ["bank_transfer", "cash", "cheque", "mobile_money", "card", "other"] as const;
export type PaymentKind = (typeof KINDS)[number];

/** Each kind's built-in method, by the name the company's list gives it (PaymentMethods::NAMES in the API). */
export const KIND_NAMES: Record<PaymentKind, string> = {
  bank_transfer: "Bank transfer", cash: "Cash", cheque: "Cheque", mobile_money: "Mobile money", card: "Card", other: "Other",
};

/** What a new method "works like", as the + Add new offers it. */
export const WORKS_LIKE: Record<PaymentKind, string> = {
  bank_transfer: "A bank transfer (goes in the bank file)", cash: "Cash", cheque: "A cheque (needs its number)",
  mobile_money: "Mobile money (telebirr, M-PESA …)", card: "A card", other: "Other",
};

export const isKind = (v: unknown): v is PaymentKind => typeof v === "string" && (KINDS as readonly string[]).includes(v);

/** The value a method has in a form's list: its id, or its kind when the company's list is not to hand. */
export const methodKey = (m: Pick<PaymentMethod, "id" | "works_like">): string => m.id || `kind:${m.works_like}`;

/**
 * The six kinds as methods of their own (no id), for a form when the company's list is not to hand: the demo, or a role
 * that cannot read it. The form then sends the kind alone, and the API takes the company's built-in of it.
 */
export function kindsOnly(kinds: readonly string[] = KINDS): PaymentMethod[] {
  return KINDS.filter((k) => kinds.includes(k)).map((k) => ({ id: "", name: KIND_NAMES[k], works_like: k, active: true, built_in: true }));
}

/**
 * The methods a form offers: those switched on, of the kinds it takes, and the one the row already has (`current`) even
 * when switched off since, so an edit never moves it. The built-in ones first, in the order of the kinds, then the
 * company's own by name. Without the company's list, the kinds alone.
 */
export function offeredMethods(methods: readonly PaymentMethod[], kinds: readonly string[] = KINDS, current?: string | null): PaymentMethod[] {
  if (methods.length === 0) return kindsOnly(kinds);
  const rank = (m: PaymentMethod) => (m.built_in ? KINDS.indexOf(m.works_like as PaymentKind) : KINDS.length);
  return methods
    .filter((m) => kinds.includes(m.works_like) && (m.active || (current !== undefined && current !== null && m.id === current)))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/**
 * Where a form starts: the method kept (a draft, an edit) when it is offered; else the one of the kind kept or asked for,
 * the built-in first; else the first offered.
 */
export function startingMethod(offered: readonly PaymentMethod[], keptId?: string | null, kind?: string | null): PaymentMethod | undefined {
  const kept = keptId ? offered.find((m) => m.id === keptId) : undefined;
  if (kept) return kept;
  const ofKind = offered.filter((m) => m.works_like === kind);
  return ofKind.find((m) => m.built_in) ?? ofKind[0] ?? offered[0];
}

/** A method added from + Add new, put in the list in its place (or in place of itself, renamed). */
export function withMethod(methods: readonly PaymentMethod[], added: PaymentMethod): PaymentMethod[] {
  return [...methods.filter((m) => m.id !== added.id), added];
}

/**
 * Unfinished forms, kept in this browser until they are saved (components/ActionForm.tsx): a form left half filled
 * (another page opened, the tab closed, the connection lost) opens again as it was left. Kept per company and person,
 * for 7 days, and forgotten when the person signs out, so a shared computer keeps nothing after sign-out.
 * Passwords, sign-in codes, files, hidden fields and fields marked data-draft="off" are never kept.
 */

import { isGrouped } from "./amountFormat";

export const DRAFT_PREFIX = "eb-draft:";
export const DRAFT_DAYS = 7;

/** One field as typed: its name and value; a tick box or option button also says whether it is ticked. */
export type DraftEntry = [name: string, value: string, checked?: boolean];

/** A kept form: its fields as typed (fields), or its state as plain data (value), and when it was kept. */
export interface StoredDraft {
  at: number;
  fields?: DraftEntry[];
  value?: unknown;
}

/** A short, stable stand-in for a person's name in a storage key (the name itself is not written there). */
export function scopeHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function draftKey(scope: string, path: string, form: string): string {
  return `${DRAFT_PREFIX}${scope}:${path}#${form}`;
}

/** "1,234.50" and "1234.50" are the same amount: the form shows amounts with thousands separators (AmountFormat). */
const asTyped = (v: string) => (isGrouped(v) ? v.replace(/,/g, "") : v);

export function sameFields(a: DraftEntry[], b: DraftEntry[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => x[0] === b[i][0] && asTyped(x[1]) === asTyped(b[i][1]) && Boolean(x[2]) === Boolean(b[i][2]));
}

/** A kept draft, unless it is too old or not one of ours. */
export function readDraft(raw: string | null, now = Date.now()): StoredDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as StoredDraft;
    if (typeof d?.at !== "number" || now - d.at > DRAFT_DAYS * 86_400_000) return null;
    if (d.fields !== undefined) {
      if (!Array.isArray(d.fields) || !d.fields.every((f) => Array.isArray(f) && typeof f[0] === "string" && typeof f[1] === "string")) return null;
    } else if (d.value === undefined) return null;
    return d;
  } catch {
    return null;
  }
}

/** "a moment ago", "3 min ago", "2 hours ago", "yesterday", "4 days ago". */
export function keptAgo(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "a moment ago";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** Field names that are never kept: React's own action fields, tokens and secrets. */
export function keepable(name: string, type: string, autocomplete = ""): boolean {
  if (name === "" || name.startsWith("$ACTION") || /(^|_)(token|password|secret)$/i.test(name)) return false;
  if (["hidden", "password", "file", "submit", "button", "reset", "image"].includes(type)) return false;
  if (autocomplete === "one-time-code" || autocomplete.endsWith("password")) return false;
  return true;
}

/** Every kept draft in this storage (sign-out forgets them all). */
export function forgetAll(storage: Pick<Storage, "length" | "key" | "removeItem">): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(DRAFT_PREFIX)) keys.push(k);
  }
  for (const k of keys) storage.removeItem(k);
}

/** Drafts past their 7 days, gone when any form opens. */
export function forgetOld(storage: Pick<Storage, "length" | "key" | "getItem" | "removeItem">, now = Date.now()): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(DRAFT_PREFIX) && !readDraft(storage.getItem(k), now)) keys.push(k);
  }
  for (const k of keys) storage.removeItem(k);
}

/**
 * A kept choice as the form may use it: the value when the company still has it (one of its currencies, customers,
 * accounts, products or tax rates), else the fallback. An unfinished form kept before 25 Dec 2026 could hold another
 * company's choices (a switch then left the open form as it was), and these must never reach a save.
 */
export function known(value: string | undefined, among: readonly string[], fallback = ""): string {
  return value !== undefined && value !== "" && among.includes(value) ? value : fallback;
}

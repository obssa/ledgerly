"use client";

import { useSyncExternalStore } from "react";

/*
 * The assistant's panel: whether it is open and what it shows, shared by the Help button in the top bar, the `?`
 * key, the search box (its "Answer" rows) and the panel itself. Kept here and not in a React context because those
 * four are drawn in different parts of the page.
 */

/** What the panel shows: help on the page open, the answers to a question, or one piece of the guide. */
export type AssistView =
  | { kind: "page" }
  | { kind: "answers"; question: string; /** The guide page of the app page it was asked on. */ here?: string | null }
  | { kind: "section"; id: string };

export interface AssistState {
  /** Whether this company and this person have the assistant (the server says so with the page). */
  offered: boolean;
  open: boolean;
  /** Opened at least once since the page was loaded: from then on the panel's code is in the browser. */
  loaded: boolean;
  /** Where the person has been in the panel; the last is what it shows. Never empty. */
  trail: AssistView[];
  /** What the person's role lets them do (permission names, from the server): a guided tour is offered only for those. */
  may: readonly string[];
}

const CLOSED: AssistState = { offered: false, open: false, loaded: false, trail: [{ kind: "page" }], may: [] };
let state: AssistState = CLOSED;
const listeners = new Set<() => void>();

function set(next: AssistState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAssist(): AssistState {
  return useSyncExternalStore(subscribe, () => state, () => CLOSED);
}

export function offerAssist(offered: boolean): void {
  if (state.offered !== offered) set(offered ? { ...state, offered } : { ...CLOSED, may: state.may });
}

/** What the person's role lets them do, as the server gave it with the page. */
export function allowAssist(may: readonly string[]): void {
  if (may.join(" ") !== state.may.join(" ")) set({ ...state, may });
}

/** Opens the panel: on help for the page open, or straight on a question's answers or a piece of the guide. */
export function openAssist(view: AssistView = { kind: "page" }): void {
  if (!state.offered) return;
  set({ ...state, open: true, loaded: true, trail: view.kind === "page" ? [view] : [{ kind: "page" }, view] });
}

export function closeAssist(): void {
  if (state.open) set({ ...state, open: false });
}

/** Goes on to another view, keeping the way back. */
export function showAssist(view: AssistView): void {
  set({ ...state, trail: view.kind === "page" ? [view] : [...state.trail, view] });
}

/** Back to the view before. */
export function backAssist(): void {
  if (state.trail.length > 1) set({ ...state, trail: state.trail.slice(0, -1) });
}

/** Whether a key press is typing into a field: a shortcut key must never fire there. */
export const typingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

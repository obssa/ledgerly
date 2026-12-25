"use client";

import { useSyncExternalStore } from "react";
import type { Day } from "@/lib/assist/when";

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
  /** The company's day and how it writes dates, to read "last month" its way; null until the page has said. */
  day: Day | null;
  /** Whose unfinished forms in this browser are this person's in this company (components/FormDrafts.tsx). */
  scope: string | null;
  /** The deployment lets the panel offer the AI built into the browser (it is used only once the person says yes). */
  onDevice: boolean;
  /** 166: a how-to question the guide has no good answer for is kept 90 days, so the answer can be added. */
  questions: boolean;
}

const CLOSED: AssistState = { offered: false, open: false, loaded: false, trail: [{ kind: "page" }], may: [], day: null, scope: null, onDevice: false, questions: false };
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
  if (state.offered !== offered) set(offered ? { ...state, offered } : { ...CLOSED, may: state.may, day: state.day, scope: state.scope, onDevice: state.onDevice, questions: state.questions });
}

/**
 * The company's day and the draft scope, as the server gave them with the page. Another company's: the panel starts
 * again on this page, so no answer or figure of the company before is left showing.
 */
export function placeAssist(day: Day, scope: string | null): void {
  const d = state.day;
  if (d && d.today === day.today && d.calendar === day.calendar && d.dateFormat === day.dateFormat && state.scope === scope) return;
  const other = state.scope !== null && state.scope !== scope;
  set({ ...state, day, scope, ...(other ? { trail: [{ kind: "page" as const }] } : {}) });
}

/** Whether the deployment lets the panel offer the AI built into the browser, as the server gave it with the page. */
export function permitOnDevice(onDevice: boolean): void {
  if (state.onDevice !== onDevice) set({ ...state, onDevice });
}

/** Whether the company keeps the questions the assistant could not answer, as the server gave it with the page. */
export function keepQuestions(questions: boolean): void {
  if (state.questions !== questions) set({ ...state, questions });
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

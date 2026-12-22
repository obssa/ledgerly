"use client";

import { useSyncExternalStore } from "react";

/*
 * Where the person is in a guided tour: which tour and which step. Kept for the browser tab (sessionStorage), because
 * some pages load afresh in the middle of a task (choosing a customer on Receive a payment, a report's period) and
 * the tour must go on from where it was. Nothing of it is sent anywhere.
 */

export interface TourAt {
  id: string;
  /** Which step, from 0. FROM_HERE while the tour has only just been asked for by a link: the player finds the step. */
  step: number;
}

/** In place of a step: "begin at the first step that is on the page the person is on". */
export const FROM_HERE = -1;

const KEY = "eb-tour";
/** A tour left standing is forgotten after this long, so it does not come back the next morning. */
const KEPT_MS = 30 * 60 * 1000;

let at: TourAt | null | undefined;
const listeners = new Set<() => void>();

function read(): TourAt | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as { id?: unknown; step?: unknown; at?: unknown } | null;
    if (!kept || typeof kept.id !== "string" || typeof kept.step !== "number" || typeof kept.at !== "number") return null;
    if (Date.now() - kept.at > KEPT_MS || kept.step < FROM_HERE) return null;
    return { id: kept.id, step: Math.floor(kept.step) };
  } catch {
    return null;   // storage switched off, or something else's value under the key
  }
}

function set(next: TourAt | null): void {
  at = next;
  try {
    if (next) window.sessionStorage.setItem(KEY, JSON.stringify({ ...next, at: Date.now() }));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage switched off: the tour still runs, it only cannot go on after the page loads afresh.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const now = (): TourAt | null => {
  if (at === undefined) at = read();
  return at;
};

/** The tour being shown and its step; null when none is. */
export function useTourAt(): TourAt | null {
  return useSyncExternalStore(subscribe, now, () => null);
}

/** Begins a tour: at its first step, at a step given, or (FROM_HERE) at the first one on the page the person is on. */
export function startTour(id: string, step = 0): void {
  set({ id, step });
}

export function moveTour(step: number): void {
  const current = now();
  if (current && current.step !== step) set({ id: current.id, step });
}

export function stopTour(): void {
  if (now()) set(null);
}

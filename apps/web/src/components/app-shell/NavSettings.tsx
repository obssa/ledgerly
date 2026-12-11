"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { NavSettings } from "@/lib/navigation";

/*
 * 153: the company's settings the menu follows (Delivery notes, Settings › Sales), shared by the sidebar, the section
 * tabs and the search. The menu is drawn in the browser before the company's settings are read, so the layout reads
 * them on the server (MenuSettings) and hands them over here; until then, a page that waits on a setting stays out.
 * A save in Settings refreshes the layout, and with it this.
 */

const NONE: NavSettings = {};
let current: NavSettings = NONE;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The settings the menu follows, as last read; none on the server and before the first reading. */
export function useNavSettings(): NavSettings {
  return useSyncExternalStore(subscribe, () => current, () => NONE);
}

/** Hands the server's reading to the menu. Draws nothing. */
export function NavSettingsFeed({ settings }: { settings: NavSettings }) {
  const key = JSON.stringify(settings);
  useEffect(() => {
    if (JSON.stringify(current) === key) return;
    current = JSON.parse(key) as NavSettings;
    for (const listener of listeners) listener();
  }, [key]);
  return null;
}

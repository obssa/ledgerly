"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";
import { cancelTarget } from "./EntryBar";
import { cameFrom, closeTarget, rememberPage, useEntryClose, useEntryMark, useTrail } from "./entryMode";

/** An entry page's loading screen says it is on the screen, as its save bar will once the form is there. */
export function EntryMark() {
  useEntryMark(false);
  return null;
}

/**
 * Close, at the top right of the header bar while an entry page is open (27 Dec 2026): the same as the save bar's
 * Cancel, back to where the form was opened from, and what was typed stays as a kept draft. It goes the moment the
 * form is left, with the menus back.
 */
export function EntryClose() {
  const close = useEntryClose();
  const pathname = usePathname();
  const trail = useTrail();
  if (close === null || close === false) return null;
  // "": the loading screen, before the form says where it goes.
  const href = close || closeTarget({ from: cameFrom(trail, pathname), pathname, above: cancelTarget }) || cancelTarget(pathname);
  return (
    <Link href={href} data-entry-close="" title="Close this form. What you typed is kept as a draft."
      className="btn min-h-10 gap-1.5 border-ink/25 px-3 font-semibold">
      <Icon name="close" className="size-4" />Close
    </Link>
  );
}

/**
 * Notes each page this tab goes to (entryMode's trail), so an entry page's Close and Cancel go back to the page it was
 * opened from (a bill opened from a supplier goes back to the supplier). It runs after the page's own marks are set: an
 * entry page marks <html> in a layout effect, which runs before this effect, so the trail knows it is one.
 */
export function PageMemory() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    rememberPage(`${pathname}${search ? `?${search}` : ""}`);
  }, [pathname, search]);
  return null;
}

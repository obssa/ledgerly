"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { cancelTarget, CloseLink } from "./EntryBar";
import { cameFrom, closeTarget, rememberPage, useEntryClose, useEntryMark, useTitleCloseMark, useTrail } from "./entryMode";

/** An entry page's loading screen says it is on the screen, as its save bar will once the form is there. */
export function EntryMark() {
  useEntryMark(false);
  return null;
}

/**
 * An entry page's Close in its title bar (PageTitle), from a tablet up: the last of the title's buttons, after
 * Customize this form, so it stays with the form it closes and in view while the form scrolls (29 Dec 2026, the
 * owner's choice; it was at the top right of the header bar from 27 Dec). Back to where the form was opened from, and
 * what was typed stays as a kept draft. On a phone the title scrolls away with the form, so Close is in the save bar
 * instead (EntryBar), which also shows it on an entry page with no title. It goes the moment the form is left.
 */
export function EntryClose() {
  const close = useEntryClose();
  const pathname = usePathname();
  const trail = useTrail();
  if (close === null || close === false) return null;
  // "": the loading screen, before the form says where it goes.
  const href = close || closeTarget({ from: cameFrom(trail, pathname), pathname, above: cancelTarget }) || cancelTarget(pathname);
  return <TitleClose href={href} />;
}

/** Shown from a tablet up, with room after the title's other buttons; it tells <html> while its page is on the screen. */
function TitleClose({ href }: { href: string }) {
  useTitleCloseMark();
  return <CloseLink href={href} where="title" className="hidden md:ml-3 md:inline-flex" />;
}

/**
 * Notes each page this tab goes to (entryMode's trail), so an entry page's Close goes back to the page it was opened
 * from (a bill opened from a supplier goes back to the supplier). It runs after the page's own marks are set: an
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

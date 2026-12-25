"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import type { Day } from "@/lib/assist/when";
import { allowAssist, keepQuestions, permitOnDevice, placeAssist } from "./store";
import { FROM_HERE, startTour, stopTour, useTourAt } from "./tour";

/** The player and the tours themselves: fetched from our own site only when a tour is started or goes on. */
const TourPlayer = dynamic(() => import("./TourPlayer").then((m) => m.TourPlayer), { ssr: false });

/**
 * Keeps a guided tour going from page to page. In the app's frame, so it is there on every page; it draws nothing and
 * fetches nothing until a tour is running. A link with ?tour=<name> starts that tour on the page it opens, at the first
 * step that is on that page (the guide and the browser tests use it). Signing out ends a tour, so the next person at this computer does not find it.
 */
export function TourHost({ may, day, scope, onDevice = false, questions = false }: { may: string[]; day: Day; scope: string | null; /** The deployment lets the panel offer the AI built into the browser. */ onDevice?: boolean; /** 166: unanswered questions are kept for the guide. */ questions?: boolean }) {
  const at = useTourAt();
  const pathname = usePathname();
  const search = useSearchParams();
  const asked = search.get("tour");
  const held = may.join(" ");

  useEffect(() => {
    allowAssist(held ? held.split(" ") : []);
  }, [held]);
  useEffect(() => {
    permitOnDevice(onDevice);
  }, [onDevice]);
  useEffect(() => {
    keepQuestions(questions);
  }, [questions]);

  const { today, calendar, dateFormat } = day;
  useEffect(() => {
    placeAssist({ today, calendar, dateFormat }, scope);
  }, [today, calendar, dateFormat, scope]);

  useEffect(() => {
    if (!asked) return;
    startTour(asked, FROM_HERE);
    const rest = new URLSearchParams(window.location.search);
    rest.delete("tour");
    window.history.replaceState(null, "", `${pathname}${rest.size ? `?${rest}` : ""}${window.location.hash}`);
  }, [asked, pathname]);

  useEffect(() => {
    const onSubmit = (e: Event) => {
      // Signing out, or switching company: a tour is about the books it began in.
      if (e.target instanceof HTMLFormElement && (e.target.hasAttribute("data-signout") || e.target.hasAttribute("data-switch-company"))) stopTour();
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);

  return at ? <TourPlayer at={at} may={may} /> : null;
}

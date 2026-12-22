"use client";

import { Icon } from "@/components/app-shell/Icon";
import { useAssist } from "./store";
import { startTour } from "./tour";

/**
 * "Guide me through it" on a page that has a guided tour: starts it here. Shown only while the assistant is offered
 * and the person's role can do what the tour shows (its permission, as the tour itself says).
 */
export function GuideMe({ tour, may, label = "Guide me through it" }: { tour: string; may: string; label?: string }) {
  const assist = useAssist();
  if (!assist.offered || !(assist.may.includes(may) || assist.may.includes("*"))) return null;
  return (
    <button type="button" className="btn" onClick={() => startTour(tour)}>
      <Icon name="help" className="size-4" />{label}
    </button>
  );
}

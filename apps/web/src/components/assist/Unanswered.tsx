"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { keepQuestion } from "@/app/(app)/assist/actions";
import { useAssist } from "./store";

/** The questions already sent from this tab: each is kept once, however often it is asked again. */
const sent = new Set<string>();

/**
 * Questions the assistant could not answer (166): a how-to question the guide has no good answer for is sent once, with
 * the page it was asked on, when the company keeps them. Nothing is sent for a request to do something (its names and
 * figures are the person's business), nor when the guide answered it.
 */
export function useKeepUnanswered(question: string, missed: boolean): void {
  const { questions } = useAssist();
  const pathname = usePathname();
  useEffect(() => {
    const said = question.trim().replace(/\s+/g, " ");
    const key = said.toLowerCase();
    if (!questions || !missed || said.length < 3 || sent.has(key)) return;
    sent.add(key);
    void keepQuestion(said.slice(0, 200), pathname);
  }, [questions, missed, question, pathname]);
}

/** What the person is told when their question is kept. */
export function KeptNote() {
  const { questions } = useAssist();
  if (!questions) return null;
  return (
    <p className="mt-3 text-[12px] leading-relaxed text-muted">
      Questions the guide can’t answer are kept for 90 days, without your name, so the answer can be added. Numbers and email addresses are left out.
    </p>
  );
}

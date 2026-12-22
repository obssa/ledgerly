"use client";

import { useState } from "react";
import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";
import { putAside } from "@/app/(app)/assist/actions";

/*
 * The list in Needs attention on the Overview. A notice the assistant read from the books carries its key and can be
 * put aside: it goes at once, and the API keeps it out of this person's list for 30 days. Nothing in the books changes.
 */

export interface AttentionItem {
  tone: "bad" | "warn" | "good";
  title: string;
  /** Why it is shown. */
  note: string;
  href: string;
  /** An assistant notice's key: it can be put aside. */
  aside?: string;
}

const DOT = { bad: "bg-bad", warn: "bg-[#d97706]", good: "bg-good" } as const;

export function AttentionList({ items, max }: { items: AttentionItem[]; max: number }) {
  const [gone, setGone] = useState<string[]>([]);
  const shown = items.filter((i) => !i.aside || !gone.includes(i.aside)).slice(0, max);
  return (
    <ul className="grid gap-1.5">
      {shown.map((i) => (
        <li key={i.aside ?? i.title} className="group relative">
          <Link href={i.href} className={`flex items-center gap-3 rounded-xl border border-line-soft px-3 py-2.5 text-ink no-underline hover:border-line hover:bg-[#fafcfb] ${i.aside ? "pr-10" : ""}`}>
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[i.tone]}`} />
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold">{i.title}</span>
              <span className={`block text-[12.5px] text-muted ${i.aside ? "line-clamp-2" : "truncate"}`}>{i.note}</span>
            </span>
            {!i.aside && <Icon name="chevron" className="size-4 text-faint group-hover:text-brand" />}
          </Link>
          {i.aside && (
            <button type="button" title="Put aside for 30 days" aria-label={`Put aside for 30 days: ${i.title}`}
              className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-faint hover:bg-line-soft hover:text-ink"
              onClick={() => { const key = i.aside!; setGone((g) => [...g, key]); void putAside(key).catch(() => undefined); }}>
              <Icon name="close" className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

import type { ReactNode } from "react";
import Link from "@/components/Link";
import { sourceHref, type EntrySource } from "@/lib/journal";

/**
 * A number that opens the transaction it came from: the page of the record behind the line (lib/journal sourceHref),
 * else its journal entry. Plain text when there is nothing to open; nothing at all when there is nothing to show.
 */
export function SourceLink({ source, entryId, children, className = "hover:underline" }: {
  source?: EntrySource | null; entryId?: string | null; children: ReactNode; className?: string;
}) {
  if (children === null || children === undefined || children === "") return null;
  const href = sourceHref(source, entryId);
  return href ? <Link href={href} className={className}>{children}</Link> : <>{children}</>;
}

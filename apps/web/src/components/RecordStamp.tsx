import { Dt } from "@/components/Dt";
import { actionLabel, type DocumentHistory } from "@/lib/history";

const who = (name: string | null | undefined, system = false) => name ?? (system ? "Evenbooks" : "A former member");

/** "Created by Selam · 29/11/2026 10:15:09 · Last modified by Abebe · 29/11/2026 11:02:44 (Edited) · History". */
export function StampLine({ history, className = "" }: { history: DocumentHistory | null; className?: string }) {
  const c = history?.created;
  const m = history?.modified;
  if (!c?.at && !m?.at) return null;
  const changed = m?.at && (m.at !== c?.at || m.by_id !== c?.by_id);
  return (
    <p className={`mb-3 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-muted print:hidden ${className}`} aria-label="Created and last modified">
      {c?.at && <span>Created by <strong className="font-semibold text-ink">{who(c.by)}</strong> · <time dateTime={c.at} className="num"><Dt v={c.at} seconds /></time></span>}
      {changed && m && (
        <span>Last modified by <strong className="font-semibold text-ink">{who(m.by, m.system)}</strong> · <time dateTime={m.at!} className="num"><Dt v={m.at} seconds /></time>
          {m.action && m.action !== "created" && <span className="text-faint"> ({actionLabel(m.action)})</span>}</span>
      )}
      <a href="#history" className="font-semibold text-brand no-underline hover:underline">History</a>
    </p>
  );
}

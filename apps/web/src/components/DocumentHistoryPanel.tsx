import Link from "@/components/Link";
import { Dt } from "@/components/Dt";
import { Card } from "@/components/ui";
import { actionLabel, changesOf, viaHref, viaLabel, type DocumentHistory } from "@/lib/history";
import { entryLabel } from "@/lib/journal";

/**
 * Who did what to a document, newest first: created, changed, posted, corrected (with the reason and every field and
 * line that changed), voided, emailed… Each correction can open the version it replaced. From the append-only audit
 * log and saved versions, so nothing here can be edited.
 *
 * `bare`: in a document's panel (components/document/DocumentRail), under a tab that already names it: no frame and
 * no heading of its own.
 */
export function DocumentHistoryPanel({ history, auditHref, bare = false }: { history: DocumentHistory | null; timeZone?: string; auditHref?: string; bare?: boolean }) {
  if (!history) return null;
  // In the company's date format and time zone (DatePrefsProvider has both), to the second.
  const when = (iso: string) => <Dt v={iso} seconds />;
  const versionFor = (after: unknown) => {
    try {
      const v = (typeof after === "string" ? JSON.parse(after) : after) as { version_saved?: number } | null;
      return v?.version_saved ? history.versions.find((x) => x.version === v.version_saved) : undefined;
    } catch {
      return undefined;
    }
  };

  const body = (
    <>
      {bare ? (
        <p id="history" className="text-[12.5px] text-muted">
          Who did what and when, to the second, in the company&rsquo;s time zone. Kept for good: nothing here can be changed or deleted.
          {auditHref && <> <Link href={auditHref} className="font-semibold text-brand no-underline hover:underline">In the audit log</Link></>}
        </p>
      ) : (
        <>
          <div id="history" className="flex scroll-mt-20 items-center justify-between gap-2">
            <h2 className="text-[17px] font-bold">History</h2>
            {auditHref && <Link href={auditHref} className="text-[12.5px] font-semibold text-brand no-underline hover:underline">In the audit log</Link>}
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted">Who did what and when, to the second, in the company&rsquo;s time zone. Kept for good: nothing here can be changed or deleted.</p>
        </>
      )}
      {history.created?.at && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12.5px]">
          <dt className="text-muted">Created by</dt>
          <dd>{history.created.by ?? "A former member"} · <span className="num">{when(history.created.at)}</span></dd>
          {history.modified?.at && (
            <>
              <dt className="text-muted">Last modified by</dt>
              <dd>{history.modified.by ?? (history.modified.system ? "Evenbooks" : "A former member")} · <span className="num">{when(history.modified.at)}</span></dd>
            </>
          )}
        </dl>
      )}
      {history.audit.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nothing recorded yet.</p>
      ) : (
        <ol className="relative mt-3 border-l border-line pl-4">
          {history.audit.map((row) => {
            const changes = changesOf(row);
            const edited = row.action === "edited_after_posting" || row.action === "journal_edited" || row.action === "transfer_edited";
            const version = edited ? versionFor(row.after) : undefined;
            const tone = row.action === "voided" || row.action === "transfer_voided" ? "bg-bad" : edited ? "bg-[#d97706]" : row.action === "posted" ? "bg-brand" : "bg-[#9fb0a9]";
            return (
              <li key={row.id} className="relative pb-4 last:pb-0">
                <span aria-hidden="true" className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full ring-2 ring-surface ${tone}`} />
                <div className="text-[13.5px] font-semibold">{actionLabel(row.action)}{version ? <span className="font-normal text-muted"> · version {version.version} kept</span> : null}</div>
                <div className="text-[12.5px] text-muted">
                  {row.user_name ?? (row.actor_type === "system" || !row.user_id ? "Evenbooks" : "A former member")} · <time dateTime={row.created_at}>{when(row.created_at)}</time>
                </div>
                {row.via && <a href={viaHref(row.via)} className="text-[12.5px] font-semibold text-brand no-underline hover:underline">{viaLabel(row.via)}</a>}
                {row.reason && <p className="mt-1 rounded-md bg-canvas px-2 py-1 text-[12.5px]"><span className="text-muted">Why: </span>{row.reason}</p>}
                {changes.length > 0 && (
                  <ul className="mt-1.5 grid gap-0.5 text-[12.5px]">
                    {changes.map((c, i) => c.kind === "field" ? (
                      <li key={i}><span className="text-muted">{c.label}:</span> <span className="num line-through decoration-faint">{c.from}</span> → <span className="num font-semibold">{c.to}</span></li>
                    ) : (
                      <li key={i} className={c.change === "added" ? "text-good" : "text-bad"}>
                        <span className="sr-only">{c.change === "added" ? "Line added: " : "Line removed: "}</span>
                        <span aria-hidden="true">{c.change === "added" ? "+ " : "− "}</span><span className="num">{c.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {version && (
                  <details className="mt-1.5 text-[12.5px]">
                    <summary className="cursor-pointer font-semibold text-brand">Show version {version.version} as it was</summary>
                    <VersionSnapshot snapshot={version.snapshot} />
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
  return bare ? <section aria-label="History">{body}</section> : <Card label="History">{body}</Card>;
}

function VersionSnapshot({ snapshot }: { snapshot: Record<string, unknown> }) {
  const lines = Array.isArray(snapshot.lines) ? (snapshot.lines as Record<string, unknown>[]) : [];
  const f = (k: string) => (snapshot[k] === null || snapshot[k] === undefined || snapshot[k] === "" ? "—" : String(snapshot[k]));
  if ("from_account" in snapshot) {
    // A transfer as it was (148): the two accounts, what was sent and what arrived, the fee and the memo.
    const across = snapshot.currency !== snapshot.received_currency;
    return (
      <div className="mt-1.5 rounded-lg border border-line-soft p-2">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
          <dt className="text-muted">Date</dt><dd className="num"><Dt v={f("date")} /></dd>
          <dt className="text-muted">From</dt><dd>{f("from_account")}</dd>
          <dt className="text-muted">To</dt><dd>{f("to_account")}</dd>
          <dt className="text-muted">Amount sent</dt><dd className="num font-semibold">{f("currency")} {f("amount")}</dd>
          {across && <><dt className="text-muted">Amount received</dt><dd className="num font-semibold">{f("received_currency")} {f("amount_received")}</dd></>}
          {snapshot.fx_rate ? <><dt className="text-muted">Exchange rate</dt><dd className="num">{f("fx_rate")}{snapshot.fx_rate_to ? ` and ${f("fx_rate_to")}` : ""}</dd></> : null}
          <dt className="text-muted">Fee</dt><dd className="num">{f("fee")}</dd>
          <dt className="text-muted">Memo</dt><dd className="whitespace-pre-line">{f("memo")}</dd>
        </dl>
      </div>
    );
  }
  if ("memo" in snapshot && !("issue_date" in snapshot)) {
    // A journal as it was: its number, date, currency, memo and every line with its side.
    const side = (l: Record<string, unknown>) => (l.debit && l.debit !== "0.00" ? ["Dr", String(l.debit)] : ["Cr", String(l.credit ?? "")]);
    return (
      <div className="mt-1.5 rounded-lg border border-line-soft p-2">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
          <dt className="text-muted">Journal no.</dt><dd className="num">{entryLabel({ number: f("number"), display_number: snapshot.reference ? f("reference") : null })}</dd>
          <dt className="text-muted">Date</dt><dd className="num"><Dt v={f("date")} /></dd>
          <dt className="text-muted">Currency</dt><dd className="num">{f("currency")}{snapshot.fx_rate && !String(snapshot.fx_rate).startsWith("1.000000") ? ` at ${f("fx_rate")}` : ""}</dd>
          <dt className="text-muted">Memo</dt><dd className="whitespace-pre-line">{f("memo")}</dd>
        </dl>
        {lines.length > 0 && (
          <ul className="mt-1.5 border-t border-line-soft pt-1.5">
            {lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{String(l.account ?? "")}{l.description ? ` · ${String(l.description)}` : ""}{l.contact ? ` · ${String(l.contact)}` : ""}</span>
                <span className="num whitespace-nowrap">{side(l)[0]} {side(l)[1]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if ("payment_date" in snapshot) {
    // A payment or refund as it was (147): its fields and what it settled.
    const settled = Array.isArray(snapshot.allocations) ? (snapshot.allocations as Record<string, unknown>[]) : [];
    return (
      <div className="mt-1.5 rounded-lg border border-line-soft p-2">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
          <dt className="text-muted">Date</dt><dd className="num"><Dt v={f("payment_date")} /></dd>
          <dt className="text-muted">Account</dt><dd>{f("account")}</dd>
          {/* 173: by the company's name for it, in a version saved since; before, by its kind. */}
          <dt className="text-muted">Method</dt><dd>{snapshot.method_name ? f("method_name") : f("method").replace(/_/g, " ")}</dd>
          <dt className="text-muted">Reference</dt><dd className="num">{f("reference")}</dd>
          <dt className="text-muted">Amount</dt><dd className="num font-semibold">{f("currency")} {f("amount")}</dd>
          {snapshot.withholding && snapshot.withholding !== "0.00" ? <><dt className="text-muted">Tax withheld</dt><dd className="num">{f("withholding")}</dd></> : null}
          {snapshot.fee && snapshot.fee !== "0.00" ? <><dt className="text-muted">Bank fee</dt><dd className="num">{f("fee")}</dd></> : null}
        </dl>
        {settled.length > 0 && (
          <ul className="mt-1.5 border-t border-line-soft pt-1.5">
            {settled.map((a, i) => (
              <li key={i} className="flex justify-between gap-2"><span className="num">{String(a.document ?? "")}</span><span className="num">{String(a.amount ?? "")}</span></li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return (
    <div className="mt-1.5 rounded-lg border border-line-soft p-2">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        <dt className="text-muted">Date</dt><dd className="num"><Dt v={f("issue_date")} /></dd>
        <dt className="text-muted">Due</dt><dd className="num"><Dt v={f("due_date")} /></dd>
        <dt className="text-muted">Total</dt><dd className="num font-semibold">{f("currency")} {f("total")}</dd>
      </dl>
      {lines.length > 0 && (
        <ul className="mt-1.5 border-t border-line-soft pt-1.5">
          {lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-2"><span>{String(l.description ?? "")}</span><span className="num">{String(l.quantity ?? "").replace(/\.?0+$/, "")} × {String(l.unit_price ?? "")}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}

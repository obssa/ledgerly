import { Dt } from "@/components/Dt";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import Link from "@/components/Link";
import { asOfLabel } from "@/lib/periods";
import { Card, PageTitle, Pill } from "@/components/ui";
import { AsOfFilter } from "@/components/DateRangeFilter";
import { getPayablesReceivablesCheck, getReportAsOf } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { typeLabel } from "@/lib/transactionColumns";
import { moveHref } from "@/lib/moveToControl";
import { DrillAmount } from "@/components/DrillAmount";
import { ledgerHref, NONE } from "@/lib/drill";
import { asOfQuery } from "@/lib/periodParams";
import { ExportLink, ReportsNav } from "../ReportsNav";
import { sourceHref } from "@/lib/journal";
import { PostDifference } from "./PostDifference";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Payables and receivables check" };

const SIDE = {
  receivable: { title: "Accounts receivable", party: "/customers", partyWord: "Customer", ageing: "/reports/ar-ageing", credit: "credit_note", target: "invoice", targetWord: "Invoice" },
  payable: { title: "Accounts payable", party: "/suppliers", partyWord: "Supplier", ageing: "/reports/ap-ageing", credit: "vendor_credit", target: "bill", targetWord: "Bill" },
} as const;

const money = (v: string) => (v === "0.00" ? "—" : formatAmount(v));
/** An exchange rate as kept (six decimals), without the zeros after the second. */
const rate = (v: string) => v.replace(/^(-?\d+\.\d\d\d*?)0+$/, "$1");

/**
 * Does each control account agree with its open items at a date? Accounts receivable against what customers owe less
 * credits not applied, accounts payable the same for suppliers. Lists each customer or supplier whose two figures
 * differ, the lines on the account with no customer or supplier, and sub-accounts under it that hold a balance (each
 * with the way to move it onto a name's account). A revaluation on the date is named apart, not as a difference; a
 * credit applied across two rates before 169 is listed with "Post the difference", the only thing here that posts.
 * Exported and printed (step 12).
 */
export default async function PayablesReceivablesCheckPage({ searchParams }: PageProps<"/reports/payables-receivables-check">) {
  const q = await searchParams;
  const at = await getReportAsOf(q);
  const r = await getPayablesReceivablesCheck(at.asOf);
  // A ledger figure opens the account's lines up to the date (for one name, or the lines with none): the balance there
  // is the figure, as a debit or a credit. The open items are worked out document by document: they stay plain figures.
  const back = `/reports/payables-receivables-check?${new URLSearchParams(asOfQuery(at.picked))}`;

  return (
    <>
      <PageTitle title="Payables and receivables check"
        actions={r ? <ExportLink nav="/reports/payables-receivables-check" report="payables-receivables-check" params={{ as_of: r.as_of, range: at.picked.preset }} /> : <ReportsNav current="/reports/payables-receivables-check" />} />
      <ReportBar>
        <AsOfFilter bar picked={at.picked} keep={q} />
      </ReportBar>
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
          <div className="min-w-0 flex-[4_1_560px] space-y-4">
            <ReportHeader title="Payables and receivables check" period={asOfLabel(r.as_of, at.ctx)} filters={[]} />
            <Card label="Result">
              {r.problems === 0
                ? <p className="text-sm"><Pill tone="good">Agree</Pill> Each account equals its open items.</p>
                : <p className="text-sm"><Pill tone="warn">{r.problems === 1 ? "1 thing to look at" : `${r.problems} things to look at`}</Pill> See below.</p>}
            </Card>
            {r.accounts.map((a) => {
              const s = SIDE[a.side];
              return (
                <Card key={a.account_id} className="!p-2" label={s.title}>
                  <div className="px-3 pt-2">
                    <h2 className="text-[15px] font-bold">{a.code} {a.name}</h2>
                    <table className="tbl mt-2 max-w-[520px]">
                      <tbody>
                        <tr><td>Balance in the ledger</td><td className="num text-right"><DrillAmount value={a.ledger} href={ledgerHref({ id: a.account_id, to: r.as_of, back })} /></td></tr>
                        <tr><td>Open items (owed less credits not applied)</td><td className="num text-right">{formatAmount(a.open_items)}</td></tr>
                        {a.unrealised && a.unrealised !== "0.00" && (
                          <tr><td>Unrealised exchange difference (a revaluation on the date)</td><td className="num text-right">{formatAmount(a.unrealised)}</td></tr>
                        )}
                        <tr className={`font-semibold ${a.difference !== "0.00" ? "text-bad" : ""}`}><td>Difference</td><td className="num text-right">{formatAmount(a.difference)}</td></tr>
                      </tbody>
                    </table>
                    <p className="mt-1 text-[13px] text-muted">
                      The open items are on the <Link href={`${s.ageing}?as_of=${r.as_of}&view=detail`} className="underline">ageing detail</Link>.
                    </p>
                  </div>

                  {a.contacts.length > 0 && (
                    <div className="mt-4 overflow-x-auto">
                      <h3 className="px-3 text-[13.5px] font-bold">{s.partyWord}s whose balance differs from their open items</h3>
                      <table className="tbl">
                        <thead><tr><th scope="col">{s.partyWord}</th><th scope="col" className="!text-right">Ledger</th>
                          <th scope="col" className="!text-right">Open items</th>
                          {a.contacts.some((c) => c.unrealised && c.unrealised !== "0.00") && <th scope="col" className="!text-right">Unrealised</th>}
                          <th scope="col" className="!text-right">Difference</th></tr></thead>
                        <tbody>
                          {a.contacts.map((c) => (
                            <tr key={c.contact_id}>
                              <td><Link href={`${s.party}/${encodeURIComponent(c.contact_id)}/statement`} className="font-semibold hover:underline">{c.name || "No name"}</Link></td>
                              <td className="num text-right">{c.ledger === "0.00" ? "—" : <DrillAmount value={c.ledger} href={ledgerHref({ id: a.account_id, contact: c.contact_id, to: r.as_of, back })} />}</td>
                              <td className="num text-right">{money(c.open_items)}</td>
                              {a.contacts.some((x) => x.unrealised && x.unrealised !== "0.00") && <td className="num text-right">{money(c.unrealised ?? "0.00")}</td>}
                              <td className="num text-right font-semibold">{formatAmount(c.difference)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {(a.credits_without_difference?.length ?? 0) > 0 && (
                    <div className="mt-4 overflow-x-auto">
                      <h3 className="px-3 text-[13.5px] font-bold">Credits applied with no exchange difference</h3>
                      <p className="px-3 text-[13px] text-muted">
                        Each was applied to {a.side === "payable" ? "a bill" : "an invoice"} at another exchange rate before the difference was booked with it,
                        so the {s.partyWord.toLowerCase()}&apos;s balance and their open items differ by that much. Posting it books the gain or loss on the
                        day it was applied, or the first open day when the books are closed. Nothing is posted until you press the button.
                      </p>
                      <table className="tbl">
                        <thead><tr><th scope="col">Applied</th><th scope="col">Credit</th><th scope="col">{s.targetWord}</th><th scope="col">{s.partyWord}</th>
                          <th scope="col" className="!text-right">Amount</th><th scope="col" className="!text-right">Rates (credit, {s.targetWord.toLowerCase()})</th>
                          <th scope="col" className="!text-right">Exchange</th><th scope="col">Posts on</th><th scope="col"><span className="sr-only">Post</span></th></tr></thead>
                        <tbody>
                          {a.credits_without_difference!.map((x) => (
                            <tr key={x.id}>
                              <td className="num"><Dt v={x.applied_on} /></td>
                              <td><Link href={sourceHref({ type: s.credit, id: x.credit_id }) ?? "#"} className="font-semibold hover:underline">{x.credit_number}</Link></td>
                              <td><Link href={sourceHref({ type: s.target, id: x.target_id }) ?? "#"} className="hover:underline">{x.target_number}</Link></td>
                              <td><Link href={`${s.party}/${encodeURIComponent(x.contact_id)}/statement`} className="hover:underline">{x.name || "No name"}</Link></td>
                              <td className="num text-right">{x.currency} {formatAmount(x.amount)}</td>
                              <td className="num text-right">{rate(x.credit_rate)}, {rate(x.owed_rate)}</td>
                              <td className="num text-right font-semibold">{x.exchange === "gain" ? "Gain" : "Loss"} {formatAmount(x.size)}</td>
                              <td className="num"><Dt v={x.posts_on} /></td>
                              <td className="text-right">{r.can?.post_difference
                                ? <PostDifference id={x.id} label={`Post the difference of ${x.credit_number} on ${x.target_number}`} />
                                : <span className="text-[12px] text-muted">An owner or accountant can post it</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {a.no_contact.count > 0 && (
                    <div className="mt-4 overflow-x-auto">
                      <h3 className="px-3 text-[13.5px] font-bold">
                        Lines with no {s.partyWord.toLowerCase()}: {a.no_contact.count}, balance <DrillAmount value={a.no_contact.total} href={ledgerHref({ id: a.account_id, contact: NONE, to: r.as_of, back })} />
                      </h3>
                      <table className="tbl">
                        <thead><tr><th scope="col">Date</th><th scope="col">Journal no.</th><th scope="col">Type</th><th scope="col">Memo</th>
                          <th scope="col" className="!text-right">Debit</th><th scope="col" className="!text-right">Credit</th></tr></thead>
                        <tbody>
                          {a.no_contact.lines.map((l, i) => (
                            <tr key={`${l.entry_id}-${i}`}>
                              <td className="num"><Dt v={l.date} /></td>
                              <td><Link href={`/journal/${encodeURIComponent(l.entry_id)}`} className="font-semibold hover:underline">{l.journal_no}</Link></td>
                              <td>{typeLabel(l.source_type)}</td>
                              <td>{l.memo ?? ""}</td>
                              <td className="num text-right">{l.debit === "0.00" ? "—" : <DrillAmount value={l.debit} what="the transaction of" href={`/journal/${encodeURIComponent(l.entry_id)}`} />}</td>
                              <td className="num text-right">{l.credit === "0.00" ? "—" : <DrillAmount value={l.credit} what="the transaction of" href={`/journal/${encodeURIComponent(l.entry_id)}`} />}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {a.no_contact.count > a.no_contact.lines.length && (
                        <p className="px-3 text-[13px] text-muted">The first {a.no_contact.lines.length} shown; the general ledger has them all.</p>
                      )}
                    </div>
                  )}

                  {a.sub_accounts.length > 0 && (
                    <div className="mt-4 overflow-x-auto">
                      <h3 className="px-3 text-[13.5px] font-bold">Sub-accounts with a balance</h3>
                      <p className="px-3 text-[13px] text-muted">
                        A balance kept here is not on any {s.partyWord.toLowerCase()}&apos;s account. Move it to the {s.partyWord.toLowerCase()} it belongs to; then apply it or archive the sub-account.
                      </p>
                      <table className="tbl">
                        <thead><tr><th scope="col">Account</th><th scope="col" className="!text-right">Balance</th><th scope="col"><span className="sr-only">Move</span></th></tr></thead>
                        <tbody>
                          {a.sub_accounts.map((x) => (
                            <tr key={x.account_id}>
                              <td><Link href={`/reports/general-ledger?account_id=${encodeURIComponent(x.account_id)}&to=${r.as_of}`} className="hover:underline">{x.code} {x.name}</Link></td>
                              <td className="num text-right"><DrillAmount value={x.balance} href={ledgerHref({ id: x.account_id, to: r.as_of, back })} /></td>
                              {/* The fix: its balance onto one name's account, by a journal entry the form explains. */}
                              <td className="text-right"><Link href={moveHref(x.account_id)} className="btn">Move to {s.title}</Link></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              );
            })}
            <ReportFooter basis={null} currency={r.currency} />
            <p className="text-[13px] text-muted">
              Amounts in the company&apos;s currency: receivables as what customers owe, payables as what we owe. A difference
              usually comes from a journal entry on the account with no name, or a credit applied at another rate before the
              exchange difference was booked with it. A revaluation of foreign balances is shown apart: it is not a difference.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

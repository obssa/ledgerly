import { notFound } from "next/navigation";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getBankDeposit } from "@/lib/data";
import { MONEY_KIND } from "@/lib/deposit";
import { methodLabel } from "@/lib/docStatus";
import { parse, toString } from "@/lib/decimal";
import { formatAmount } from "@/lib/format";
import { PrintDeposit, VoidDeposit } from "../DepositActions";
import { ConfirmLink } from "@/components/ConfirmEdit";

export const metadata = { title: "Bank deposit" };

/**
 * One bank deposit: where it went, what was on it, the entry it posted, and every version under its number (who made
 * each, when and why). An earlier version or a voided deposit is shown as it was, marked.
 */
export default async function BankDepositPage({ params }: PageProps<"/banking/deposits/[id]">) {
  const { id } = await params;
  const d = await getBankDeposit(id);
  if (!d) notFound();
  const account = (a: { code: string | null; name: string | null } | null) => (a ? `${a.code ?? ""} ${a.name ?? ""}`.trim() : "—");
  const linesTotal = toString(d.lines.reduce((t, l) => t + parse(l.amount), 0n));
  const dims = d.lines.some((l) => l.location || l.class || l.project);

  return (
    <>
      <PageTitle
        title={<>Deposit {d.number}{d.version > 1 && <span className="ml-2 align-middle text-[15px] font-semibold text-muted">version {d.version}</span>}</>}
        actions={<div className="flex flex-wrap items-center gap-2">
          {d.status === "voided" && <Pill tone="bad">Voided</Pill>}
          {d.status === "replaced" && <Pill tone="warn">Replaced by an edit</Pill>}
          {d.status === "posted" && <Pill tone="good">Posted</Pill>}
          <PrintDeposit />
          {d.can.edit && <ConfirmLink href={`/banking/deposits/${encodeURIComponent(d.id)}/edit`} warnings={d.edit_warnings} className="btn print:hidden">Edit</ConfirmLink>}
          {d.can.void && <VoidDeposit id={d.id} number={d.number} warnings={d.edit_warnings} />}
        </div>} />

      {d.replaced_by && (
        <p className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          This is deposit {d.number} as it was before an edit. <Link href={`/banking/deposits/${encodeURIComponent(d.replaced_by.id)}`} className="underline">Open version {d.replaced_by.version}</Link>, as it stands.
        </p>
      )}
      {d.voided && (
        <p className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">
          Voided{d.voided.by ? ` by ${d.voided.by}` : ""} on <Dt v={d.voided.at} time />: {d.voided.reason}. Its entry is reversed, and its payments are waiting to be deposited again.
        </p>
      )}

      <Card label="Deposit" className="mb-4">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4 text-sm">
          <div><dt className="text-[13px] text-muted">Deposited to</dt><dd className="font-semibold">{account(d.bank_account)}</dd></div>
          <div><dt className="text-[13px] text-muted">Date</dt><dd className="num"><Dt v={d.date} /></dd></div>
          <div><dt className="text-[13px] text-muted">Deposit slip no.</dt><dd className="num">{d.slip_number ?? "—"}</dd></div>
          <div><dt className="text-[13px] text-muted">Journal no.</dt><dd className="num">{d.journal_entry ? <Link href={`/journal/${encodeURIComponent(d.journal_entry.id)}${d.status === "replaced" ? "?as_was=1" : ""}`} className="hover:underline">DEP-{d.number}</Link> : "—"}</dd></div>
          <div className="text-right"><dt className="text-[13px] text-muted">Amount</dt><dd className="num text-[22px] font-bold">{formatAmount(d.total)} <span className="text-[13px] text-muted">{d.currency}</span></dd></div>
        </dl>
        {d.memo && <p className="mt-4 whitespace-pre-line text-sm"><span className="text-[13px] text-muted">Memo: </span>{d.memo}</p>}
      </Card>

      <Card label="Lines" className="mb-4 !p-2">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              <th scope="col">#</th><th scope="col">Received from</th><th scope="col">Account</th><th scope="col">Description</th><th scope="col">Method</th><th scope="col">Ref no.</th>
              {dims && <th scope="col">Class, location, project</th>}<th scope="col" className="!text-right">Amount</th>
            </tr></thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.line_no}>
                  <td className="num text-muted">{l.line_no}</td>
                  <td>{l.received_from ?? "—"}</td>
                  <td>{l.kind === "payment" ? <>Undeposited funds{l.payment_date && <span className="text-[13px] text-muted"> · payment of <Dt v={l.payment_date} /></span>}</>
                    // Money from another of the company's bank, wallet or cash accounts: it moved from there into this one.
                    : l.account?.kind ? <>From {account(l.account)} <span className="text-[13px] text-muted">({MONEY_KIND[l.account.kind]})</span></> : account(l.account)}</td>
                  <td>{l.description ?? "—"}</td>
                  <td>{l.method ? methodLabel(l.method) : "—"}</td>
                  <td className="num">{l.reference ?? "—"}</td>
                  {dims && <td className="text-[13px]">{[l.class, l.location, l.project].filter(Boolean).join(" · ") || "—"}</td>}
                  <td className="num text-right">{formatAmount(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {d.cash_back && (
                <>
                  <tr><td colSpan={dims ? 7 : 6} className="text-muted">Deposit subtotal</td><td className="num text-right">{formatAmount(linesTotal)}</td></tr>
                  <tr><td colSpan={dims ? 7 : 6}>Cash back to {account(d.cash_back.account)}{d.cash_back.memo && <span className="text-muted"> · {d.cash_back.memo}</span>}</td>
                    <td className="num text-right">−{formatAmount(d.cash_back.amount)}</td></tr>
                </>
              )}
              <tr className="border-t-2 border-ink font-bold"><td colSpan={dims ? 7 : 6}>Total</td><td className="num text-right">{formatAmount(d.total)}</td></tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Card label="History" className="print:hidden">
        <h2 className="mb-2 text-[15px] font-bold">History</h2>
        <ol className="grid gap-2 text-sm">
          {d.versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{v.id === d.id ? `Version ${v.version}` : <Link href={`/banking/deposits/${encodeURIComponent(v.id)}`} className="text-primary hover:underline">Version {v.version}</Link>}</span>
              <span className="text-muted">{v.version === 1 ? "made" : "edited"}{v.by ? ` by ${v.by}` : ""} on <Dt v={v.at} seconds /></span>
              {v.reason && <span>· {v.reason}</span>}
              {v.status === "voided" && <Pill tone="bad">Voided</Pill>}
            </li>
          ))}
        </ol>
        {d.created_by && d.versions.length === 0 && <p className="text-sm text-muted">Made by {d.created_by}.</p>}
      </Card>
    </>
  );
}

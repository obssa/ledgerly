import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getOpeningBalances } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { entryLabel } from "@/lib/journal";
import { LockOpeningForm } from "./LockOpening";
import { OpeningBalancesForm } from "./OpeningBalancesForm";
import { OpeningCreditForm } from "./OpeningCreditForm";
import { OpeningDocumentForm } from "./OpeningDocumentForm";

export const metadata = { title: "Opening balances" };

/**
 * Module 1, opening balances: the trial balance on the conversion date (the last bank statement date before
 * Evenbooks). Receivables, payables and stock come from the open invoices, bills and stock behind them.
 * 168: once everything is in, an owner or admin finishes and locks them. From then on the page only shows what was
 * brought in, and how a mistake is corrected now: with an entry dated after the conversion date.
 */
export default async function OpeningBalancesPage() {
  const data = await getOpeningBalances();

  if (data === null) {
    return (
      <>
        <PageTitle title="Opening balances" />
        <Card className="max-w-[820px]"><p className="text-sm text-muted">Not available in the demo.</p></Card>
      </>
    );
  }

  const { opening, accounts, customers, suppliers, currencies } = data;
  const documents = opening.documents ?? [];
  const credits = opening.credits ?? [];
  const unexplained = opening.unexplained ?? opening.difference;
  // Accounts kept in another currency are entered with their balance in that currency and the rate.
  const usable = accounts.filter((a) => a.is_active && !opening.from_detail.includes(a.system_key ?? ""));
  const locked = opening.locked ?? null;
  const asAt = opening.conversion_date;

  return (
    <>
      <PageTitle
       
        title="Opening balances"
        actions={opening.journal_entry || locked ? (
          <span className="flex flex-wrap items-center gap-2">
            {/* The lines and the open items entered at conversion together: balanced, or what is still to be found. */}
            {locked
              ? <Pill tone="good">Locked</Pill>
              : unexplained === "0.00"
                ? <Pill tone="good">Balanced</Pill>
                : <Pill tone="warn">Difference {formatAmount(unexplained.replace(/^-/, ""))} to check</Pill>}
            {opening.journal_entry && <Pill tone="neutral">Posted as journal {entryLabel(opening.journal_entry)}</Pill>}
          </span>
        ) : <Pill tone="warn">Not entered yet</Pill>}
      />
      {locked && (
        <Card className="mb-4 max-w-[1000px]" label="Locked">
          <p data-assist="opening-locked" className="text-sm">
            <strong>Locked on <span className="num"><Dt v={locked.at} /></span> by {locked.by.name ?? "an owner or admin"}, as at <span className="num"><Dt v={asAt} /></span>.</strong>{" "}
            The figures brought in from the old books stand as they are: nothing on or before <span className="num"><Dt v={asAt} /></span> can be posted, changed or
            voided, by anyone.
          </p>
          <h2 className="mt-3 text-[15px] font-bold">How to correct a mistake now</h2>
          <ul className="mt-1 grid list-disc gap-1 pl-5 text-sm text-muted">
            <li>A balance that was wrong: a <Link href="/journal/new" className="font-semibold text-brand hover:underline">journal</Link> dated after <Dt v={asAt} />, saying why.</li>
            <li>An invoice or bill missed: enter it as a new invoice or bill dated after <Dt v={asAt} />.</li>
            <li>An open invoice or bill brought in for the wrong amount: a credit note, or a supplier credit, against it.</li>
            <li>A customer credit or supplier advance missed: a journal on the customer or supplier, dated after <Dt v={asAt} />.</li>
            <li>Stock that was wrong: a <Link href="/inventory/count" className="font-semibold text-brand hover:underline">stock count</Link> dated after <Dt v={asAt} />.</li>
          </ul>
        </Card>
      )}
      <Card className="max-w-[1000px] scroll-mt-20" label="Opening trial balance" id="trial-balance">
        {opening.conversion_date === null ? (
          <p className="text-sm">
            Set the conversion date first: it is the date of your last bank statement before Evenbooks, and opening balances are as at that
            date. <Link href="/settings/accounting" className="font-bold text-brand">Settings, Accounting</Link>
          </p>
        ) : (
          <>
            <p className="max-w-[720px] text-sm text-muted">
              Copy each balance from your old system&apos;s trial balance as at <strong className="num text-ink"><Dt v={opening.conversion_date} /></strong>,
              in {opening.base_currency}. A bank, cash or wallet account kept in another currency is entered in that currency with the
              rate of the conversion date, and counts at its value in {opening.base_currency}. Customer and supplier balances and stock are
              entered from their open invoices, bills, credits and stock counts below; they show in this table as soon as they are entered,
              and count in its totals. Whatever is still different goes to Opening balance equity, so the books balance and the difference
              stays visible. {locked ? "They are locked now and stand as they are." : "Entering them again replaces the previous figures; the change is kept in the history."}
            </p>
            <OpeningBalancesForm opening={opening} accounts={usable} />
          </>
        )}
      </Card>

      {opening.conversion_date !== null && (
        <Card className="mt-4 max-w-[1000px] scroll-mt-20" label="Open invoices and bills" id="open-items">
          <h2 className="text-[17px] font-bold">Open invoices and bills from the old books</h2>
          <p className="mt-1 max-w-[720px] text-sm text-muted">
            Enter each invoice a customer still owed, and each bill still owed to a supplier, on <Dt v={opening.conversion_date} />: its number,
            dates and the amount still open. It posts on the conversion date against opening balance equity (no sale, cost or tax again),
            is never sent to the tax authority, and is paid, aged and stated like any other. Many at once:{" "}
            <Link href="/import?kind=open-invoices" className="font-bold text-brand">import invoices</Link> or{" "}
            <Link href="/import?kind=open-bills" className="font-bold text-brand">bills</Link> from a spreadsheet.
          </p>
          {documents.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Type</th><th scope="col">No.</th><th scope="col">Name</th><th scope="col">Date</th><th scope="col">Due date</th><th scope="col" className="!text-right">Open at conversion</th><th scope="col" className="!text-right">Open balance</th></tr></thead>
                <tbody>
                  {documents.map((d) => (
                    <tr key={d.id}>
                      <td>{d.type === "bill" ? "Bill" : "Invoice"}</td>
                      <td className="num font-semibold">
                        <Link href={`/${d.type === "bill" ? "bills" : "invoices"}/${encodeURIComponent(d.id)}`} className="hover:underline">{d.number}</Link>
                        {d.reference && <span className="text-[12px] text-muted"> ({d.reference})</span>}
                      </td>
                      <td>{d.contact?.name}</td>
                      <td className="num"><Dt v={d.issue_date} /></td>
                      <td className="num"><Dt v={d.due_date} /></td>
                      <td className="num text-right">{formatMoney(d.total, d.currency)}</td>
                      <td className="num text-right font-semibold">{formatMoney(d.amount_due, d.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {opening.can.enter && <OpeningDocumentForm conversionDate={opening.conversion_date} customers={customers} suppliers={suppliers} currencies={currencies} />}
        </Card>
      )}

      {opening.conversion_date !== null && (
        <Card className="mt-4 max-w-[1000px] scroll-mt-20" label="Opening credits" id="opening-credits">
          <h2 className="text-[17px] font-bold">Customer credits and supplier advances from the old books</h2>
          <p className="mt-1 max-w-[720px] text-sm text-muted">
            A customer who had paid or been credited more than their invoices, or a supplier holding an advance, on <Dt v={opening.conversion_date} />:
            enter who and how much. It posts one journal entry on the conversion date against opening balance equity and waits on their
            account as <strong>not applied</strong>, used on an invoice in Receive a payment or on a bill in Pay bills. A mistake is corrected on the journal entry.
          </p>
          {credits.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Type</th><th scope="col">Journal no.</th><th scope="col">Name</th><th scope="col" className="!text-right">At conversion</th><th scope="col" className="!text-right">Not applied</th></tr></thead>
                <tbody>
                  {credits.map((c) => (
                    <tr key={c.id}>
                      <td>{c.side === "payable" ? "Advance to a supplier" : "Customer credit"}</td>
                      <td className="num font-semibold"><Link href={`/journal/${encodeURIComponent(c.journal_entry_id)}`} className="hover:underline">{c.number ?? "Journal"}</Link></td>
                      <td><Link href={`/${c.side === "payable" ? "suppliers" : "customers"}/${encodeURIComponent(c.contact.id)}`} className="hover:underline">{c.contact.name}</Link></td>
                      <td className="num text-right">{formatMoney(c.amount, c.currency)}</td>
                      <td className="num text-right font-semibold">{formatMoney(c.amount_open, c.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {opening.can.enter && <OpeningCreditForm conversionDate={opening.conversion_date} customers={customers} suppliers={suppliers} currencies={currencies} />}
        </Card>
      )}

      {/* 168: the last step. An owner or admin locks them; the others see who does. */}
      {asAt !== null && !locked && (
        <Card className="mt-4 max-w-[1000px] scroll-mt-20" label="Finish and lock" id="finish">
          <h2 className="text-[17px] font-bold">Finish and lock</h2>
          <p className="mt-1 max-w-[720px] text-sm text-muted">
            When everything from the old books is in, and the trial balance as at <Dt v={asAt} /> reads as the old one did, lock them. Once locked
            they never change, and nothing on or before <Dt v={asAt} /> can be posted, changed or voided: the old books are closed at the date
            Evenbooks starts from. Opening balance equity can be moved to zero as they are locked.
          </p>
          {opening.can.lock
            ? <OpenAction name="lock-opening" className="btn btn-primary mt-3">Finish and lock…</OpenAction>
            : <p className="mt-3 text-sm font-semibold">An owner or admin locks them once they are complete.</p>}
        </Card>
      )}
      {/* In the same place before and after the lock, so the pop-up is still there to close and say it is done. */}
      {asAt !== null && (opening.can.lock || locked) && (
        <ActionDialog name="lock-opening" title={locked
          ? <>Opening balances locked as at <span className="num"><Dt v={asAt} /></span></>
          : <>Lock the opening balances as at <span className="num"><Dt v={asAt} /></span>?</>}>
          <LockOpeningForm opening={opening} />
        </ActionDialog>
      )}
    </>
  );
}

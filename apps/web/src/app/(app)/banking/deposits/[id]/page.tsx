import { notFound } from "next/navigation";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, Pill } from "@/components/ui";
import { getBankDeposit, getPaymentMethods } from "@/lib/data";
import { MONEY_KIND } from "@/lib/deposit";
import { methodLabel } from "@/lib/docStatus";
import { parse, toString } from "@/lib/decimal";
import { formatAmount, formatMoney } from "@/lib/format";
import { menu, menus } from "@/lib/documentActions";
import { ActionDialog } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { voidDeposit } from "../actions";
import { Cur } from "@/components/CompanyCurrency";

export const metadata = { title: "Bank deposit" };

/**
 * One bank deposit: where it went, what was on it and the entry it posted; beside it the amount and every version under
 * its number (who made each, when and why). An earlier version or a voided deposit is shown as it was, marked.
 * Other money with a tax code (171) shows its code and tax, each line's amount as it was typed (before tax, or including
 * it), and the totals as a document's: the subtotal before tax, the tax by rate, the cash back and the total banked. The
 * page is also what prints.
 */
export default async function BankDepositPage({ params }: PageProps<"/banking/deposits/[id]">) {
  const { id } = await params;
  const [d, methods] = await Promise.all([getBankDeposit(id), getPaymentMethods()]);
  if (!d) notFound();
  const account = (a: { code: string | null; name: string | null } | null) => (a ? `${a.code ?? ""} ${a.name ?? ""}`.trim() : "—");
  const linesTotal = toString(d.lines.reduce((t, l) => t + parse(l.amount), 0n));
  const dims = d.lines.some((l) => l.location || l.class || l.project);
  // 171: a line's amount as typed; the tax by rate, on what is at it.
  const taxes = d.taxes ?? [];
  const taxed = taxes.length > 0;
  const inclusive = taxed && d.amounts_are === "inclusive";
  const typed = (l: (typeof d.lines)[number]) => (inclusive ? toString(parse(l.amount) + parse(l.tax_amount ?? "0")) : l.amount);
  const span = 6 + (dims ? 1 : 0) + (taxed ? 1 : 0);
  const taxRows = taxes.map((t) => ({ label: `${t.name} on ${formatAmount(t.taxable)}`, amount: t.tax }));

  const groups = menus(
    menu("Print", { kind: "print", label: "Print", title: `Deposit ${d.number}` }),
    menu("More", d.can.void && { kind: "action", label: "Void", name: "void", danger: true }),
  );
  const history = (
    <ol className="grid gap-2 text-sm">
      {d.versions.map((v) => (
        <li key={v.id} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{v.id === d.id ? `Version ${v.version}` : <Link href={`/banking/deposits/${encodeURIComponent(v.id)}`} className="text-primary hover:underline">Version {v.version}</Link>}</span>
          <span className="text-muted">{v.version === 1 ? "made" : "edited"}{v.by ? ` by ${v.by}` : ""} on <Dt v={v.at} seconds /></span>
          {v.reason && <span>· {v.reason}</span>}
          {v.status === "voided" && <Pill tone="bad">Voided</Pill>}
        </li>
      ))}
      {d.created_by && d.versions.length === 0 && <li className="text-muted">Made by {d.created_by}.</li>}
    </ol>
  );

  return (
    <PageActions actions={{ void: voidDeposit }}>
      <DocumentHeader
        crumbs={<>Deposit</>}
        title={<>Deposit <span className="num">{d.number}</span>{d.version > 1 && <span className="ml-2 align-middle text-[15px] font-semibold text-muted">version {d.version}</span>}</>}
        status={d.status === "voided" ? <Pill tone="bad">Voided</Pill> : d.status === "replaced" ? <Pill tone="warn">Replaced by an edit</Pill> : <Pill tone="good">Posted</Pill>}
        edit={d.can.edit ? { href: `/banking/deposits/${encodeURIComponent(d.id)}/edit`, label: "Edit", warnings: d.edit_warnings } : null}
        menus={groups}
      />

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

      <DocumentColumns rail={
        <DocumentRail label="More about this deposit"
          tabs={[{ key: "activity", label: "Activity", content: <section aria-label="History">{history}</section> }]}
          summary={
            <DocumentSummary currency={d.currency}
              summary={{
                open: { label: "Amount deposited", amount: d.total },
                rows: taxed ? [{ label: "Subtotal", amount: d.subtotal ?? linesTotal }, ...taxRows, ...(d.cash_back ? [{ label: "Cash back", amount: d.cash_back.amount }] : [])]
                  : d.cash_back ? [{ label: "Deposit subtotal", amount: linesTotal }, { label: "Cash back", amount: d.cash_back.amount }] : [],
                idle: d.status === "voided" ? "void" : null,
                total: d.total,
              }}
              facts={<>Into {account(d.bank_account)}{d.total_base && <> · {d.base_currency} <span className="num">{formatAmount(d.total_base)}</span> at <span className="num">{d.fx_rate}</span></>}
                {taxed && <> · Amounts {inclusive ? "inclusive" : "exclusive"} of tax</>}
                {/* 182: no tax code on any line, and left off the VAT return. */}
                {d.amounts_are === "out_of_scope" && <> · <span data-amounts-are="out_of_scope">Out of scope of tax</span></>}</>} />
          } />
      }>
      <Card label="Deposit">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4 text-sm">
          <div><dt className="text-[13px] text-muted">Deposited to</dt><dd className="font-semibold">{account(d.bank_account)}</dd></div>
          <div><dt className="text-[13px] text-muted">Date</dt><dd className="num"><Dt v={d.date} /></dd></div>
          <div><dt className="text-[13px] text-muted">Deposit slip no.</dt><dd className="num">{d.slip_number ?? "—"}</dd></div>
          <div><dt className="text-[13px] text-muted">Journal no.</dt><dd className="num">{d.journal_entry ? <Link href={`/journal/${encodeURIComponent(d.journal_entry.id)}${d.status === "replaced" ? "?as_was=1" : ""}`} className="hover:underline">DEP-{d.number}</Link> : "—"}</dd></div>
          {/* 170: into an account in another currency, at its rate; what the account took in the company's currency. */}
          {d.total_base && <div><dt className="text-[13px] text-muted">Exchange rate</dt><dd className="num">1 {d.currency} = {d.fx_rate} {d.base_currency}</dd></div>}
          <div className="text-right"><dt className="text-[13px] text-muted">Amount</dt><dd className="num text-[22px] font-bold">{formatAmount(d.total)} <span className="text-[13px] text-muted">{d.currency}</span></dd>
            {d.total_base && <dd className="num text-[13px] text-muted">{d.base_currency} {formatAmount(d.total_base)}</dd>}</div>
        </dl>
        {d.memo && <p className="mt-4 whitespace-pre-line text-sm"><span className="text-[13px] text-muted">Memo: </span>{d.memo}</p>}
      </Card>

      <Card label="Lines" className="!p-2">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              <th scope="col">#</th><th scope="col">Received from</th><th scope="col">Account</th><th scope="col">Description</th><th scope="col">Method</th><th scope="col">Ref no.</th>
              {dims && <th scope="col">Class, location, project</th>}{taxed && <th scope="col">Tax</th>}<th scope="col" className="!text-right">Amount<Cur code={d.currency} /></th>
            </tr></thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.line_no}>
                  <td className="num text-muted">{l.line_no}</td>
                  <td>{l.received_from ?? "—"}</td>
                  <td>{l.kind === "payment" ? <>Undeposited funds{l.payment_date && <span className="text-[13px] text-muted"> · {l.payment ? `${l.payment.currency} ${formatAmount(l.payment.amount)} ` : ""}payment of <Dt v={l.payment_date} /></span>}</>
                    // Money from another of the company's bank, wallet or cash accounts: it moved from there into this one.
                    : l.account?.kind ? <>From {account(l.account)} <span className="text-[13px] text-muted">({MONEY_KIND[l.account.kind]})</span></> : account(l.account)}</td>
                  <td>{l.description ?? "—"}</td>
                  <td>{l.method ? methodLabel(l.method, l.payment_method_id, methods.data) : "—"}</td>
                  <td className="num">{l.reference ?? "—"}</td>
                  {dims && <td className="text-[13px]">{[l.class, l.location, l.project].filter(Boolean).join(" · ") || "—"}</td>}
                  {taxed && <td>{l.tax_code ? <>{l.tax_code} <span className="num text-[13px] text-muted">{formatAmount(l.tax_amount ?? "0")}</span></> : "—"}</td>}
                  <td className="num text-right">{formatAmount(typed(l))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {taxed ? (
                <>
                  <tr><td colSpan={span} className="text-muted">Subtotal</td><td className="num text-right">{formatAmount(d.subtotal ?? linesTotal)}</td></tr>
                  {taxRows.map((t) => <tr key={t.label}><td colSpan={span} className="text-muted">{t.label}</td><td className="num text-right">{formatAmount(t.amount)}</td></tr>)}
                </>
              ) : d.cash_back && <tr><td colSpan={span} className="text-muted">Deposit subtotal</td><td className="num text-right">{formatAmount(linesTotal)}</td></tr>}
              {d.cash_back && (
                <tr><td colSpan={span}>Cash back to {account(d.cash_back.account)}{d.cash_back.memo && <span className="text-muted"> · {d.cash_back.memo}</span>}</td>
                  <td className="num text-right">−{formatAmount(d.cash_back.amount)}</td></tr>
              )}
              <tr className="border-t-2 border-ink font-bold"><td colSpan={span}>Total banked</td><td className="num text-right">{formatMoney(d.total, d.currency)}</td></tr>
            </tfoot>
          </table>
        </div>
      </Card>

      </DocumentColumns>

      {d.can.void && (
        <ActionDialog name="void" title={`Void deposit ${d.number}`}>
          <ReasonForm name="void" id={d.id} verb="void" warnings={d.edit_warnings} button="Void deposit" busy="Voiding…" placeholder="Entered twice"
            intro="Its entry is reversed on its own date, and its payments wait to be deposited again. The number is kept, marked Voided." />
        </ActionDialog>
      )}
      <BarSpace />
    </PageActions>
  );
}

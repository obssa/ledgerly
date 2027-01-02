import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card } from "@/components/ui";
import type { TaxDocumentRow, TaxRateRow, TaxWithholdingCleared, TaxWithholdingLines, TaxWithholdingRegister, TaxWorksheet } from "@/lib/api";
import { ClearWithheld, UndoClearing } from "./TaxForms";
import { formatAmount } from "@/lib/format";
import { entryLabel, sourceHref } from "@/lib/journal";
import { parse, toString } from "@/lib/decimal";
import { DrillAmount } from "@/components/DrillAmount";
import { TAX_DOC_LABEL, chosenSide, documentsTotal, matchCleared, matchWithholding, matchWithholdingLines, rateDrillable, taxDocuments, withheldByTax, type TaxFilter, type TaxSide } from "@/lib/taxDrill";
import { percentOf } from "@/lib/documentWithholding";

/* A tax worksheet, live or as it was filed: the figures, rate by rate, document by document, and what no document explains. */

const DOC_LABEL = TAX_DOC_LABEL;

/** Where a document of the return opens: a journal with a tax code (step 12) on its journal page; a bank deposit (171) on its own. */
const docHref = (d: { type: string; id: string }) => (d.type === "journal" ? `/journal/${encodeURIComponent(d.id)}` : sourceHref({ type: d.type, id: d.id }));

/** `href`: where a rate's amounts open (the documents at that rate, further down the page); none when they cannot be listed. */
function Rates({ rows, caption, href }: { rows: TaxRateRow[]; caption: string; href?: (code: string) => string | null }) {
  return (
    <table className="tbl">
      <caption className="px-3 pt-2 text-left text-[14px] font-bold">{caption}</caption>
      <thead><tr><th scope="col">Rate</th><th scope="col" className="!text-right">Taxable</th><th scope="col" className="!text-right">Tax</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={3} className="text-muted">None in the period.</td></tr>}
        {rows.map((r) => (
          <tr key={r.code}>
            <td>{r.name}{r.rate !== null && !r.name.includes(`${(Number(r.rate) * 100).toLocaleString("en", { maximumFractionDigits: 4 })}%`) && <span className="ml-1 num text-muted">{(Number(r.rate) * 100).toLocaleString("en", { maximumFractionDigits: 4 })}%</span>}</td>
            <td className="num text-right"><DrillAmount value={r.taxable} href={href?.(r.code)} what="the documents behind" /></td><td className="num text-right"><DrillAmount value={r.tax} href={href?.(r.code)} what="the documents behind" /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A side's documents, as a tax register lists them: date, document, the customer's or supplier's own reference (the
 * invoice number input VAT is claimed on), name and TIN, due date, taxable, tax and gross; the currency and rate only
 * when a document is in another currency (amounts are in the company's currency at the document's own rate).
 */
function Documents({ rows, caption, base, id, only, total }: { rows: TaxDocumentRow[]; caption: string; base: string; id?: string;
  /** Narrowed to one rate (a rate's amount was clicked): its name, and the address that shows every document again. */
  only?: { name: string; clear: string };
  /** Narrowed (a rate, the Filter): what the total line under the documents says. */
  total?: string }) {
  const refs = rows.some((d) => d.reference);
  const due = rows.some((d) => d.due_date);
  const foreign = rows.some((d) => d.currency && d.currency !== base);
  const span = 7 + (refs ? 1 : 0) + (due ? 1 : 0) + (foreign ? 2 : 0);
  return (
    <table className="tbl" id={id}>
      <caption className="px-3 pt-2 text-left text-[14px] font-bold">{caption}
        {only && <Link href={only.clear} className="ml-2 inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[12px] font-semibold hover:bg-surface print:hidden" aria-label={`Rate: ${only.name}. Show every document`}>Rate: {only.name} <span aria-hidden="true">×</span></Link>}
      </caption>
      <thead><tr>
        <th scope="col">Date</th><th scope="col">Document</th>{refs && <th scope="col">Reference</th>}<th scope="col">Customer or supplier</th><th scope="col">TIN</th>
        {due && <th scope="col">Due date</th>}{foreign && <><th scope="col">Currency</th><th scope="col" className="!text-right">Rate</th></>}
        <th scope="col" className="!text-right">Taxable</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Gross</th>
      </tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={span} className="text-muted">{total ? "None in the period matches." : "None in the period."}</td></tr>}
        {rows.map((d) => (
          <tr key={d.id}>
            <td className="num"><Dt v={d.date} /></td>
            <td><Link href={docHref(d) ?? `/invoices/${encodeURIComponent(d.id)}`} className="hover:underline">{DOC_LABEL[d.type] ?? d.type} {d.number ?? ""}</Link></td>
            {refs && <td>{d.reference ?? ""}</td>}
            <td>{d.contact}</td><td className="num">{d.tax_id ?? "—"}</td>
            {due && <td className="num"><Dt v={d.due_date} empty="" /></td>}
            {foreign && <><td>{d.currency !== base ? d.currency : ""}</td><td className="num text-right">{d.currency !== base ? d.exchange_rate : ""}</td></>}
            <td className="num text-right">{formatAmount(d.taxable)}</td><td className="num text-right">{formatAmount(d.tax)}</td>
            <td className="num text-right"><DrillAmount value={toString(parse(d.taxable) + parse(d.tax))} what="the transaction of" href={docHref(d) ?? undefined} /></td>
          </tr>
        ))}
      </tbody>
      {total && rows.length > 0 && (() => {
        const t = documentsTotal(rows);
        return (
          <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={span - 3}>{total}</td>
            <td className="num text-right">{formatAmount(t.taxable)}</td><td className="num text-right">{formatAmount(t.tax)}</td><td className="num text-right">{formatAmount(t.gross)}</td></tr></tfoot>
        );
      })()}
    </table>
  );
}

/** 172: where a register row opens: a payment on its own page, an expense or a cash sale on the document's. 180: a bill, an invoice and their credits too. */
const ROW_PATH: Record<string, string> = { expense: "expenses", sales_receipt: "sales-receipts", bill: "bills", vendor_credit: "bills", invoice: "invoices", credit_note: "invoices" };

/**
 * The payments with tax withheld, and the expenses and cash sales with it (172): what was paid (gross, with VAT), what
 * the tax is on (before VAT) and the tax. A row of a return filed before expenses and cash sales were in it is a payment.
 * 180: bills and invoices that carry it are rows too, and a credit that gave tax back is a row below zero.
 */
function Register({ register, caption, path, who }: { register: TaxWithholdingRegister; caption: string; path: string; who: string }) {
  const base = register.base !== undefined;   // returns filed before the base was kept show the gross only
  const href = (p: TaxWithholdingRegister["payments"][number]) => `/${ROW_PATH[p.type ?? ""] ?? path}/${encodeURIComponent(p.id)}`;
  const what = (p: TaxWithholdingRegister["payments"][number]) => (p.type && p.type !== "payment" ? `${DOC_LABEL[p.type] ?? p.type} ${p.number ?? ""}`.trim() : "Payment");
  const byTax = withheldByTax(register);   // the total, tax by tax: what the return asks for at each rate
  return (
    <Card className="mb-4 !p-2" label={caption}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <caption className="px-3 pt-2 text-left text-[14px] font-bold">{caption}</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">{who}</th><th scope="col">TIN</th><th scope="col">Certificate</th><th scope="col" className="!text-right">Gross</th>
            {base && <th scope="col" className="!text-right">Before VAT</th>}<th scope="col" className="!text-right">Withheld</th></tr></thead>
          <tbody>
            {register.payments.length === 0 && <tr><td colSpan={base ? 7 : 6} className="text-muted">None in the period.</td></tr>}
            {register.payments.map((p) => (
              <tr key={p.id}>
                <td className="num"><Dt v={p.date} /></td><td><Link href={href(p)} className="hover:underline">{p.contact ?? "—"}</Link><span className="block text-[12px] text-muted">{what(p)}</span></td>
                <td className="num">{p.tax_id ?? "—"}</td><td>{p.certificate ?? "—"}</td>
                <td className="num text-right">{formatAmount(p.gross)}</td>{base && <td className="num text-right">{formatAmount(p.base ?? p.gross)}</td>}<td className="num text-right"><DrillAmount value={p.withheld} what="the transaction of" href={href(p)} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={4}>Total</td><td className="num text-right">{formatAmount(register.gross)}</td>
            {base && <td className="num text-right">{formatAmount(register.base ?? register.gross)}</td>}<td className="num text-right">{formatAmount(register.tax)}</td></tr></tfoot>
        </table>
      </div>
      {byTax.length > 0 && (
        <div className="mt-3 overflow-x-auto" data-withheld-by-tax="">
          <table className="tbl">
            <caption className="px-3 pt-2 text-left text-[14px] font-bold">By tax<span className="block text-[13px] font-normal text-muted">The total above, tax by tax, from the lines of each document.</span></caption>
            <thead><tr><th scope="col">Tax</th><th scope="col" className="!text-right">Rate</th><th scope="col" className="!text-right">Documents</th><th scope="col" className="!text-right">Withheld on</th><th scope="col" className="!text-right">Withheld</th></tr></thead>
            <tbody>
              {byTax.map((t) => (
                <tr key={t.key}>
                  <td>{t.name}</td><td className="num text-right">{percentOf(t.rate) || "—"}</td><td className="num text-right">{t.count}</td>
                  <td className="num text-right">{t.base === null ? "—" : formatAmount(t.base)}</td><td className="num text-right">{formatAmount(t.withheld)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={4}>Total</td><td className="num text-right">{formatAmount(register.tax)}</td></tr></tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

/** 172: bill and expense lines on a withholding account: tax paid to the authority, or tax paid in advance. */
function WithholdingLines({ lines, caption, note }: { lines: TaxWithholdingLines; caption: string; note: string }) {
  return (
    <Card className="mb-4 !p-2" label={caption}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <caption className="px-3 pt-2 text-left text-[14px] font-bold">{caption}<span className="block text-[13px] font-normal text-muted">{note}</span></caption>
          <thead><tr><th scope="col">Date</th><th scope="col">Document</th><th scope="col">Supplier</th><th scope="col">Reference</th><th scope="col" className="!text-right">Amount</th></tr></thead>
          <tbody>
            {lines.lines.map((l) => (
              <tr key={l.id}>
                <td className="num"><Dt v={l.date} /></td>
                <td><Link href={sourceHref({ type: l.type, id: l.id }) ?? `/bills/${encodeURIComponent(l.id)}`} className="hover:underline">{DOC_LABEL[l.type] ?? l.type} {l.number ?? ""}</Link></td>
                <td>{l.contact ?? "—"}</td><td>{l.reference ?? ""}</td><td className="num text-right">{formatAmount(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={4}>Total</td><td className="num text-right">{formatAmount(lines.total)}</td></tr></tfoot>
        </table>
      </div>
    </Card>
  );
}

/** 172: tax customers withheld that was cleared (used against profit tax, written off), and any clearing undone. */
function Cleared({ cleared, undo }: { cleared: TaxWithholdingCleared; undo: boolean }) {
  return (
    <Card className="mb-4 !p-2" label="Cleared">
      <div className="overflow-x-auto">
        <table className="tbl">
          <caption className="px-3 pt-2 text-left text-[14px] font-bold">Tax withheld by customers, cleared</caption>
          <thead><tr><th scope="col">Journal no.</th><th scope="col">Date</th><th scope="col">Memo</th><th scope="col" className="!text-right">Amount</th>{undo && <th scope="col"><span className="sr-only">Undo</span></th>}</tr></thead>
          <tbody>
            {cleared.rows.map((r) => (
              <tr key={r.id}>
                <td className="num"><Link href={`/journal/${encodeURIComponent(r.id)}`} className="hover:underline">{entryLabel(r)}</Link></td>
                <td className="num"><Dt v={r.date} /></td>
                <td>{r.undoing ? "Clearing undone" : r.memo ?? "Cleared"}{r.undone && <span className="ml-1 text-[12px] text-muted">(undone)</span>}</td>
                <td className="num text-right">{formatAmount(r.amount)}</td>
                {undo && <td>{!r.undoing && !r.undone && <UndoClearing id={r.id} from={r.date} />}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={3}>Total</td><td className="num text-right">{formatAmount(cleared.total)}</td>{undo && <td />}</tr></tfoot>
        </table>
      </div>
    </Card>
  );
}

/**
 * `drill`: the page's own address (with its period), and its Filter (step 12): a side, a rate, a name or TIN, a number.
 * A rate's taxable amount or tax opens the documents behind it: the same page, its list of documents narrowed to that
 * rate, each with its amount at the rate, ending in the amount that was clicked. The figures and the rates are the
 * return's, whole: the Filter narrows the lists of documents and payments, each then ending in its own total.
 */
export function Worksheet({ sheet, drill }: { sheet: TaxWorksheet; drill?: { here: string } & TaxFilter }) {
  const vat = sheet.kind === "vat";
  const tot = sheet.kind === "tot";
  const name = vat ? "VAT" : tot ? "turnover tax" : "withholding";
  const unexplained = sheet.other.output !== "0.00" || sheet.other.input !== "0.00";
  // A VAT credit of an earlier return set against this one; a return filed before credits carried forward has none.
  const credit = sheet.net.startsWith("-");
  const brought = sheet.credit_brought_forward ?? "0.00";
  const due = sheet.due ?? (credit ? "0.00" : sheet.net);
  const carried = sheet.credit_carried_forward ?? (vat && credit ? sheet.net.slice(1) : "0.00");
  const join = drill?.here.includes("?") ? "&" : "?";
  // The page with the Filter's name and number kept, and what else is given.
  const at = (more: Record<string, string>) => drill ? `${drill.here}${join}${new URLSearchParams({ ...(drill.party ? { party: drill.party } : {}), ...(drill.number ? { number: drill.number } : {}), ...more })}` : "";
  const rateHref = (side: TaxSide) => (drill && rateDrillable(sheet[side]) ? (code: string) => `${at({ side, rate: code })}#${side}-documents` : undefined);
  const words = Boolean(drill?.party || drill?.number);
  const chosen = chosenSide(drill ?? {});
  // The documents of a side: every one, or those at the rate chosen (a rate of that side, or of both when no side is
  // chosen), then those the name or number keeps. A side chosen shows its own documents only.
  const listed = (side: TaxSide, all?: (d: TaxDocumentRow) => boolean) => {
    const { rows, rate, shown } = taxDocuments(sheet, side, drill ?? {}, all);
    const only = rate && drill ? { name: rate.name, clear: `${at(chosen ? { side: chosen } : {})}#${side}-documents` } : undefined;
    return { rows, only, shown, total: rate ? `Total at ${rate.name}${words ? " of the documents shown" : ""}` : words ? "Total of the documents shown" : undefined };
  };
  const sold = listed("sales"), bought = listed("purchases");
  const withheld = sheet.withheld && drill ? matchWithholding(sheet.withheld, drill) : sheet.withheld;
  const byCustomers = sheet.withheld_by_customers && drill ? matchWithholding(sheet.withheld_by_customers, drill) : sheet.withheld_by_customers;
  // 172: the two withholding accounts, both sides: what moved them otherwise is listed with both columns. The Filter's
  // name and number keep their lines as they keep the payments.
  const withholding = sheet.kind === "withholding";
  const twoSided = vat || withholding;
  const paidToAuthority = sheet.withheld?.paid_to_authority, paidInAdvance = sheet.withheld_by_customers?.paid_in_advance;
  const toAuthority = paidToAuthority && drill ? matchWithholdingLines(paidToAuthority, drill) : paidToAuthority;
  const inAdvance = paidInAdvance && drill ? matchWithholdingLines(paidInAdvance, drill) : paidInAdvance;
  const clearedAll = sheet.withheld_by_customers?.cleared;
  const cleared = clearedAll && drill ? matchCleared(clearedAll, drill) : clearedAll;
  const canClear = withholding && Boolean(sheet.can?.clear) && sheet.clearing_accounts !== null && sheet.clearing_accounts !== undefined;
  return (
    <>
      <Card className="mb-4" label="Figures">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3 text-sm">
          <div><dt className="text-muted">{vat ? "Output VAT (sales)" : tot ? "Turnover tax (sales)" : "Withheld from suppliers"}</dt><dd className="num text-[18px] font-bold">{formatAmount(sheet.output_tax)}</dd></div>
          {vat && <div><dt className="text-muted">Input VAT (purchases)</dt><dd className="num text-[18px] font-bold">{formatAmount(sheet.input_tax)}</dd></div>}
          {vat && brought !== "0.00" && (
            <>
              <div><dt className="text-muted">Net for the period</dt><dd className="num text-[18px] font-bold">{formatAmount(sheet.net)}</dd></div>
              <div>
                <dt className="text-muted">Credit brought forward</dt>
                <dd className="num text-[18px] font-bold">{formatAmount(brought)}</dd>
                {sheet.brought_forward_from && (
                  <dd className="text-[12px] text-muted">
                    From the <Link href={`/tax/returns/${encodeURIComponent(sheet.brought_forward_from.id)}`} className="hover:underline">return for <Dt v={sheet.brought_forward_from.period_start} /> to <Dt v={sheet.brought_forward_from.period_end} /></Link>
                  </dd>
                )}
              </div>
            </>
          )}
          <div>
            <dt className="text-muted">{carried !== "0.00" ? "Credit carried forward" : "Due to the authority"}</dt>
            <dd className="num text-[18px] font-bold">{formatAmount(carried !== "0.00" ? carried : due)} <span className="text-[13px] font-normal text-muted">{sheet.currency}</span></dd>
          </div>
        </dl>
        <p className="mt-3 text-[13px] text-muted">
          What the {name} accounts moved from <span className="num"><Dt v={sheet.from} /></span> to <span className="num"><Dt v={sheet.to} /></span> (settlements of earlier returns left out).
          {vat && " A credit (more input VAT than output) is carried forward and set against the next returns until it is used."}
        </p>
      </Card>
      {vat && sheet.sales && sheet.purchases && (
        <>
          <Card className="mb-4 !p-2" label="By rate">
            <div className="grid gap-4 overflow-x-auto md:grid-cols-2"><Rates rows={sheet.sales.rates} caption="Sales" href={rateHref("sales")} /><Rates rows={sheet.purchases.rates} caption="Purchases" href={rateHref("purchases")} /></div>
          </Card>
          {sold.shown && <Card className="mb-4 !p-2" label="Sales documents"><div className="overflow-x-auto"><Documents id="sales-documents" base={sheet.currency} rows={sold.rows} only={sold.only} total={sold.total} caption="Sales documents" /></div></Card>}
          {bought.shown && <Card className="mb-4 !p-2" label="Purchase documents"><div className="overflow-x-auto"><Documents id="purchases-documents" base={sheet.currency} rows={bought.rows} only={bought.only} total={bought.total} caption="Purchase documents" /></div></Card>}
        </>
      )}
      {tot && sheet.sales && (() => {
        const taxed = listed("sales", (d) => d.tax !== "0.00");
        return (
        <>
          <Card className="mb-4 !p-2" label="By rate"><div className="overflow-x-auto"><Rates rows={sheet.sales.rates.filter((r) => r.kind === "tot" || r.tax !== "0.00")} caption="Sales at a turnover tax rate" href={rateHref("sales")} /></div></Card>
          <Card className="mb-4 !p-2" label="Sales documents"><div className="overflow-x-auto"><Documents id="sales-documents" base={sheet.currency} rows={taxed.rows} only={taxed.only} total={taxed.total} caption="Sales documents with turnover tax" /></div></Card>
        </>
        );
      })()}
      {withholding && withheld && <Register register={withheld} caption="Payments, bills and expenses with tax withheld from suppliers" path="payments-made" who="Supplier" />}
      {withholding && toAuthority && toAuthority.lines.length > 0 && (
        <WithholdingLines lines={toAuthority} caption="Paid to the tax authority on a bill or an expense"
          note="A payment of tax already withheld, as settling a return is: left out of this period's figure. Settling a return afterwards pays only what is left of it: the oldest owed is paid first." />
      )}
      {withholding && byCustomers && sheet.withheld_by_customers && sheet.withheld_by_customers.payments.length > 0 && (
        <Register register={byCustomers} caption="Tax customers withheld on payments, invoices and cash sales (a credit against profit tax, not part of this return)" path="payments" who="Customer" />
      )}
      {withholding && inAdvance && inAdvance.lines.length > 0 && (
        <WithholdingLines lines={inAdvance} caption="Tax paid in advance on a bill or an expense"
          note="Withholding paid ahead of the profit tax (at customs, say): a credit against profit tax, like tax customers withheld." />
      )}
      {withholding && cleared && cleared.rows.length > 0 && <Cleared cleared={cleared} undo={canClear} />}
      {withholding && sheet.balances && (
        <Card className="mb-4" label="Balances">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Withholding payable on <Dt v={sheet.to} /></dt><dd className="num text-[18px] font-bold">{formatAmount(sheet.balances.payable)}</dd><dd className="text-[12px] text-muted">Withheld and not yet paid to the authority</dd></div>
            <div><dt className="text-muted">Withholding receivable on <Dt v={sheet.to} /></dt><dd className="num text-[18px] font-bold">{formatAmount(sheet.balances.receivable)}</dd><dd className="text-[12px] text-muted">To claim against profit tax, or to clear below</dd></div>
          </dl>
        </Card>
      )}
      {canClear && sheet.clearing_accounts && sheet.balances && parse(sheet.balances.receivable) > 0n && (
        <Card className="mb-4 max-w-[900px]" label="Clear tax withheld by customers">
          <h2 className="mb-1 text-[15px] font-bold">Clear tax withheld by customers</h2>
          <p className="mb-3 text-[13px] text-muted">Once the profit tax return takes it as a credit, use it against the profit tax owed; one that will never be claimed (no certificate) is written off to an expense. One journal, kept in the history.</p>
          <ClearWithheld held={sheet.balances.receivable} at={sheet.to} accounts={sheet.clearing_accounts} />
        </Card>
      )}
      {unexplained && (
        <Card className="mb-4 !p-2" label="Not from a document">
          <h2 className="px-3 pt-2 text-[15px] font-bold">Not explained by a current document</h2>
          <p className="px-3 text-[13px] text-muted">Manual journals, voids and edits on the tax accounts. They are part of the figures above.</p>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th scope="col">Journal no.</th><th scope="col">Date</th><th scope="col">Memo</th><th scope="col" className="!text-right">{vat ? "Output" : withholding ? "Payable" : "Withheld"}</th>{twoSided && <th scope="col" className="!text-right">{vat ? "Input" : "Receivable"}</th>}</tr></thead>
              <tbody>
                {sheet.other.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="num"><Link href={`/journal/${encodeURIComponent(e.id)}`} className="hover:underline">{entryLabel(e)}</Link></td>
                    <td className="num"><Dt v={e.date} /></td><td>{e.memo ?? e.source_type.replace(/_/g, " ")}</td>
                    <td className="num text-right">{formatAmount(e.output)}</td>{twoSided && <td className="num text-right">{formatAmount(e.input)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

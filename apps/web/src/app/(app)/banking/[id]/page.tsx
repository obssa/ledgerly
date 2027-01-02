import { Dt } from "@/components/Dt";
import { typeLabel } from "@/lib/transactionColumns";
import { entryLabel } from "@/lib/journal";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { SourceLink } from "@/components/SourceLink";
import { AccountTabs, type AccountView } from "./AccountTabs";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getBankAccounts, getBankRegister, getCashCounts, getReportPeriod } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { sourceHref } from "@/lib/journal";
import { DrillAmount } from "@/components/DrillAmount";
import { ArchiveBankAccount, EditBankAccount } from "../BankingForms";
import { CashCountForm, FloatForm, TopUpForm } from "../PettyCashForms";
import { ancestorsOf } from "@/lib/accountTree";
import { MoneyPair } from "@/components/MoneyPair";
import { ClearRemainder } from "@/components/ClearRemainder";
import { leftOver } from "@/lib/moneyPair";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { periodQuery } from "@/lib/periodParams";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Bank account" };

/**
 * One money account: every entry on it in a period with the running balance, and its details. Filter (step 12): the
 * lines of a number, a type, words or an amount in or out; each keeps its running balance.
 */
export default async function BankAccountPage({ params, searchParams }: PageProps<"/banking/[id]">) {
  const { id } = await params;
  const q = await searchParams;
  const period = await getReportPeriod(q, "last_90_days");
  const pf = await readFilter("bank-register", q);
  const register = await getBankRegister(id, { from: period.from, to: period.to, ...pf.api });
  if (!register) notFound();
  const a = register.account;
  const isCash = a.kind === "cash";
  // An account kept in another currency: each line also at its rate in the company's currency.
  const fx = register.base_currency !== undefined;
  // None of its currency left, but value left in the company's (bought at one rate, spent at another): cleared to exchange gain or loss (137).
  const left = fx && leftOver("asset", a.kind, a.balance, a.balance_base);
  const [counts, accounts] = isCash ? await Promise.all([getCashCounts(id), getBankAccounts()]) : [null, null];
  const sources = (accounts?.data ?? []).filter((x) => x.id !== a.id && x.kind !== "undeposited_funds" && x.currency === a.currency && x.is_active);
  // The register, or one of the account's other views on this page (AccountTabs); anything else opens the register.
  const views: AccountView[] = a.kind === "undeposited_funds" ? ["register"] : ["register", "details", ...(isCash ? ["petty", "counts"] as const : [])];
  const view: AccountView = views.find((v) => v === q.tab) ?? "register";

  return (
    <>
      <PageTitle crumbs={<>Account</>}
        title={<><span className="num">{a.code}</span> {a.name} {!a.is_active && <Pill>Archived</Pill>}</>} />
      <AccountTabs id={a.id} current={view} kind={a.kind} />
      {view === "register" && (<>
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={filterFields("bank-register")}>
          <FilterFields report="bank-register" filters={pf.filters} choices={pf.choices} />
        </DateRangeFilter>
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters(`/banking/${encodeURIComponent(a.id)}`, periodQuery(period.picked), f)}
        clear={withFilters(`/banking/${encodeURIComponent(a.id)}`, periodQuery(period.picked), {})} />
      {register.filtered && <p className="mb-3 text-[13px] text-muted">Only the lines that match are listed; each keeps its running balance, and the balances brought forward and at the end are the account&apos;s own.</p>}
      <Card className="!p-2" label="Register">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">No.</th><th scope="col">What</th><th scope="col">Who</th><th scope="col" className="!text-right">In ({register.currency})</th><th scope="col" className="!text-right">Out ({register.currency})</th><th scope="col" className="!text-right">Balance ({register.currency})</th>{fx && <><th scope="col" className="!text-right">Rate</th><th scope="col" className="!text-right">Amount ({register.base_currency})</th></>}</tr></thead>
            <tbody>
              <tr><td className="num"><Dt v={register.from} /></td><td colSpan={6} className="font-semibold">Brought forward</td><td className="num text-right font-semibold">{formatAmount(register.opening)}</td>{fx && <><td /><td className="num text-right text-muted">{formatAmount(register.opening_base ?? "0.00")}</td></>}</tr>
              {register.lines.map((l, i) => (
                <tr key={`${l.entry}-${i}`}>
                  <td className="num"><Dt v={l.date} /></td>
                  {/* The number opens the transaction; a line with no number (a transfer, a manual journal) opens from its type. */}
                  <td className="whitespace-nowrap" title={`Journal ${entryLabel({ number: l.entry, display_number: l.number })}`}>
                    {l.number ? typeLabel(l.type ?? l.source_type) : <SourceLink source={l.source} entryId={l.entry_id}>{typeLabel(l.type ?? l.source_type)}</SourceLink>}</td>
                  <td className="num whitespace-nowrap"><SourceLink source={l.source} entryId={l.entry_id}>{l.number ?? ""}</SourceLink></td>
                  <td>{l.source_type === "revaluation" ? "Currency revaluation" : l.memo ?? l.description ?? l.source_type}</td>
                  <td>{l.contact ?? "—"}</td>
                  <td className="num text-right">{l.in === "0.00" ? "" : <DrillAmount value={l.in} href={sourceHref(l.source, l.entry_id)} what="the transaction of" />}</td>
                  <td className="num text-right">{l.out === "0.00" ? "" : <DrillAmount value={l.out} href={sourceHref(l.source, l.entry_id)} what="the transaction of" />}</td>
                  <td className="num text-right">{formatAmount(l.balance)}</td>
                  {fx && <><td className="num text-right text-muted">{l.rate ?? "—"}</td><td className="num text-right">{formatAmount(l.amount_base ?? "0.00")}</td></>}
                </tr>
              ))}
            </tbody>
            {/* Both at the end of the period (137): what it holds in its currency and that at the rates it was booked at. */}
            <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={7}>Balance at <Dt v={register.to} /></td>
              <td colSpan={fx ? 3 : 1} className="text-right"><MoneyPair amount={register.closing} currency={register.currency} baseAmount={fx ? (register.closing_base ?? null) : undefined} base={register.base_currency ?? register.currency} /></td></tr></tfoot>
          </table>
        </div>
      </Card>
      {left && register.base_currency && (register.can?.revalue
        ? <div className="mt-3 max-w-[1000px]"><ClearRemainder accountId={a.id} currency={a.currency} base={register.base_currency} left={a.balance_base} /></div>
        : <p className="mt-3 max-w-[1000px] rounded-lg bg-warn-tint px-3 py-2 text-[13px]">It holds no {a.currency}, but {formatMoney(a.balance_base, register.base_currency)} is left in its value. An owner or accountant can clear it to exchange gain or loss from this page.</p>)}
      </>)}
      {view === "petty" && (
        <Card className="max-w-[900px]" label="Petty cash">
          <h2 className="mb-1 text-[15px] font-bold">Petty cash</h2>
          <p className="mb-3 text-[14px] text-muted">
            {a.float_amount ? <>Kept at a float of <span className="num font-semibold text-ink">{formatMoney(a.float_amount, a.currency)}</span>; {a.top_up === "0.00" ? "it is full." : <>it takes <span className="num font-semibold text-ink">{formatMoney(a.top_up ?? "0", a.currency)}</span> to top it up.</>}</> : "No float set."}
            {" "}Spend from it with an <Link href="/expenses/new" className="font-semibold text-brand hover:underline">expense</Link> paid from this account (a voucher, with its receipt number).
          </p>
          {accounts?.can.manage && <div className="mb-4"><FloatForm account={a} /></div>}
          {accounts?.can.transfer && sources.length > 0 && <div className="mb-2"><h3 className="mb-1 text-[14px] font-bold">Top up</h3><TopUpForm account={a} sources={sources} above={ancestorsOf(sources, accounts?.data ?? [])} /></div>}
        </Card>
      )}
      {view === "counts" && counts && (
        <Card className="max-w-[900px]" label="Cash counts">
          <h2 className="mb-2 text-[15px] font-bold">Cash counts</h2>
          {counts.can.count && <div className="mb-4"><CashCountForm account={a} /></div>}
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th scope="col">Counted on</th><th scope="col">By</th><th scope="col" className="!text-right">Counted</th><th scope="col" className="!text-right">Books</th><th scope="col" className="!text-right">Difference</th><th scope="col">Note</th></tr></thead>
              <tbody>
                {counts.data.length === 0 && <tr><td colSpan={6} className="text-muted">Not counted yet.</td></tr>}
                {counts.data.map((k) => (
                  <tr key={k.id}>
                    <td className="num"><Dt v={k.counted_on} /></td><td>{k.counted_by}</td>
                    <td className="num text-right">{formatAmount(k.counted)}</td><td className="num text-right">{formatAmount(k.book_balance)}</td>
                    <td className={`num text-right font-semibold ${k.difference === "0.00" ? "" : k.difference.startsWith("-") ? "text-bad" : "text-good"}`}>{formatAmount(k.difference)}{k.entry ? <span className="ml-1 text-[12px] text-muted">{entryLabel({ number: k.entry })}</span> : null}</td>
                    <td className="text-[13px] text-muted">{k.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {view === "details" && (
        <Card className="max-w-[900px]" label="Details">
          <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-[15px] font-bold">Details</h2><ArchiveBankAccount account={a} /></div>
          <EditBankAccount account={a} />
        </Card>
      )}
    </>
  );
}

import Link from "@/components/Link";
import { Card, PageTabs, PageTitle } from "@/components/ui";
import { pickTab, type PageTab } from "@/lib/tabs";
import { getBankAccounts, getCurrencies, getTransactionDraft, getTransactionDrafts } from "@/lib/data";
import { TransactionDrafts } from "@/components/TransactionDrafts";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { parse, toString } from "@/lib/decimal";
import { inTreeOrder } from "@/lib/accountTree";
import { NewBankAccount, TransferMoney } from "./BankingForms";
import { Dt } from "@/components/Dt";
import { RECONCILIATIONS, reconcileHref, reconciliationHref } from "@/lib/reconciliations";

export const metadata = { title: "Banking and cash" };

const KIND: Record<string, string> = { bank: "Bank", mobile_money: "Mobile money", cash: "Cash", undeposited_funds: "Not yet banked" };

type Tab = "accounts" | "transfer" | "new";

/**
 * Module 5: every place the company keeps money, with its balance; then, each in its own tab, a transfer between
 * them and a new account. Deposits have their own pages (/banking/deposits).
 */
export default async function BankingPage({ searchParams }: PageProps<"/banking">) {
  const q = await searchParams;
  const [{ data, can, demo, next_codes: nextCodes, currency_codes: currencyCodes }, currencies, drafts, draft] = await Promise.all([getBankAccounts(), getCurrencies(),
    getTransactionDrafts("transfer"), typeof q.draft === "string" ? getTransactionDraft(q.draft) : null]);
  const money = data.filter((a) => a.kind !== "undeposited_funds");
  const sameCurrency = money.filter((a) => a.currency === currencies.base_currency);
  // Accounts in more than one currency: each also in the company's currency, and the total held (home-currency balance).
  const multi = data.some((a) => a.currency !== currencies.base_currency);
  const held = toString(data.reduce((t, a) => t + parse(a.balance_base), 0n));
  const canTransfer = !demo && can.transfer && money.filter((a) => a.is_active).length > 1;
  const canDeposit = !demo && can.deposit && sameCurrency.some((a) => a.kind !== "undeposited_funds");
  const tabs: PageTab<Tab>[] = [
    { key: "accounts", label: "Accounts", count: data.length || undefined },
    ...(canTransfer ? [{ key: "transfer" as const, label: "Transfer", count: drafts.length || undefined }] : []),
    ...(!demo && can.manage ? [{ key: "new" as const, label: "New account" }] : []),
  ];
  const tab = pickTab(tabs, q.tab);

  return (
    <>
      <PageTitle title="Banking and cash" actions={!demo ? <>
        <Link href={RECONCILIATIONS} className="btn">Reconciliations</Link>
        <Link href="/banking/deposits" className="btn">Bank deposits</Link>
        <Link href="/banking/transfers" className="btn">Transfers</Link>
        {canDeposit && <Link href="/banking/deposits/new" className="btn btn-primary">Make a deposit</Link>}
      </> : undefined} />
      <PageTabs label="Banking" path="/banking" query={q} tabs={tabs} open={tab} />
      {tab === "accounts" && (
      <Card className="!p-2" label="Accounts">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Code</th><th scope="col">Account</th><th scope="col">Kind</th><th scope="col">Where</th><th scope="col">Reconciled</th><th scope="col" className="!text-right">{multi ? "Balance" : `Balance (${currencies.base_currency})`}</th>{multi && <th scope="col" className="!text-right">In {currencies.base_currency}</th>}</tr></thead>
            <tbody>
              {data.length === 0 && (
                <tr><td colSpan={6} className="text-muted">
                  {demo ? "Not available in the demo." : <>No money accounts yet.{can.manage && <> <Link href="/banking?tab=new" className="btn btn-primary ml-2">Add account</Link></>}</>}
                </td></tr>
              )}
              {/* Each sub-account under its account, a step in: a savings account under its current account. */}
              {inTreeOrder(data).map((a) => (
                <tr key={a.id}>
                  <td className="num">{a.code}</td>
                  <td className="font-semibold" style={a.depth ? { paddingInlineStart: `${0.75 + a.depth * 1.25}rem` } : undefined}><Link href={`/banking/${encodeURIComponent(a.id)}`} className="hover:underline">{a.name}</Link></td>
                  <td>{KIND[a.kind] ?? a.kind}</td>
                  <td className="text-[13px] text-muted">{[a.bank_details?.bank_name ?? a.bank_details?.provider, a.bank_details?.account_number ?? a.bank_details?.wallet_number].filter(Boolean).join(" · ") || "—"}</td>
                  {/* Where its latest finished reconciliation ended, opening that report; else where the first one starts. */}
                  <td className="whitespace-nowrap text-[13px]">{a.kind === "undeposited_funds" ? <span className="text-muted">—</span>
                    : a.reconciled_through && a.last_reconciliation_id
                      ? <Link href={reconciliationHref(a.id, a.last_reconciliation_id)} className="text-brand hover:underline">Reconciled through <span className="num"><Dt v={a.reconciled_through} /></span></Link>
                      : <Link href={reconcileHref(a.id)} className="text-muted hover:underline">Not reconciled yet</Link>}</td>
                  <td className="text-right font-semibold">{/* Each in its own currency, named once the company keeps money in more than one (137). */}<MoneyPair amount={a.balance} currency={a.currency} base={currencies.base_currency} bare={!multi} /></td>
                  {multi && <td className="num text-right">{formatAmount(a.balance_base)}</td>}
                </tr>
              ))}
            </tbody>
            {multi && <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={6}>Cash and bank held, in {currencies.base_currency}</td><td className="num text-right">{formatAmount(held)}</td></tr></tfoot>}
          </table>
        </div>
        <p className="px-3 pb-2 pt-3 text-[13px] text-muted">
          {!demo && can.manage && data.length > 0 && <><Link href="/banking?tab=new" className="font-semibold text-brand hover:underline">Add account</Link>. </>}
          Each of these is an asset account in the <Link href="/accounts" className="font-semibold text-brand hover:underline">Chart of accounts</Link> too,
          with every other account. Open new bank, wallet and cash accounts here.
        </p>
      </Card>
      )}
      {tab === "transfer" && (<>
        <Card className="mb-4 max-w-[1000px]" label="Transfer">
          <h2 className="mb-2 text-[15px] font-bold">{draft?.kind === "transfer" ? "Finish the transfer draft" : "Move money between accounts"}</h2>
          <TransferMoney key={draft?.id ?? "new"} accounts={money.filter((a) => a.is_active)} base={currencies.base_currency} draft={draft?.kind === "transfer" ? draft : null} />
        </Card>
        {/* E2: transfer drafts are kept here, under the form; posted transfers have their own list (/banking/transfers). */}
        <h2 className="mb-2 text-[15px] font-bold">Transfer drafts</h2>
        <TransactionDrafts drafts={drafts} saved={q.saved === "draft"} empty="No transfer drafts. Save draft on the form keeps one to finish later." />
      </>)}
      {tab === "new" && (
        <Card className="max-w-[1000px]" label="New account">
          <h2 className="mb-2 text-[15px] font-bold">Open a bank, wallet or cash account</h2>
          <NewBankAccount base={currencies.base_currency} currencies={currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)}
            allCurrencies={currencyCodes ?? []} canTurnOn={can.turn_on_currencies ?? false}
            accounts={money.filter((a) => a.is_active)} nextCodes={nextCodes ?? {}}
            name={typeof q.name === "string" ? q.name.slice(0, 120) : undefined}
            kind={typeof q.kind === "string" ? q.kind : undefined}
            currency={typeof q.currency === "string" ? q.currency.slice(0, 3).toUpperCase() : undefined} fromChart={q.from === "chart"} />
        </Card>
      )}
    </>
  );
}

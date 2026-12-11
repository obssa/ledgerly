import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { byType, KIND_LABELS, naturalBalance } from "@/lib/chart";
import { getChart, getCurrencies } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { moveHref } from "@/lib/moveToControl";
import { AddAccount } from "./AccountForms";

export const metadata = { title: "Chart of accounts" };

/** Module 6: the chart of accounts, by type, each account under its parent, with its balance. */
export default async function ChartPage({ searchParams }: PageProps<"/accounts">) {
  const archived = (await searchParams).archived === "1";
  const [chart, currencies] = await Promise.all([getChart(archived), getCurrencies().catch(() => null)]);
  const base = currencies?.base_currency;
  const enabled = (currencies?.data ?? []).filter((c) => c.is_enabled).map((c) => c.currency);
  // The currency column, once the company works in another currency or keeps an account in one.
  const foreign = enabled.length > 0 || chart.data.some((a) => a.foreign_balance !== undefined);
  // Sub-accounts under an account read on its own, or out of line with their main account's kind (135).
  const attention = archived ? [] : (chart.needs_attention ?? []);
  const balances = new Map(chart.data.map((a) => [a.id, a.balance]));

  return (
    <>
      <PageTitle title="Chart of accounts"
        actions={<>
          {/* New, at the top: the form is under the chart, which runs long. */}
          {chart.can.manage && <a href="#new-account" className="btn btn-primary">+ New account</a>}
          {/* Bank, wallet and cash accounts are opened and kept there (they are in this chart too). */}
          {!chart.demo && <Link href="/banking" className="btn">Banking and cash</Link>}
          {!chart.demo && <Link href="/accounts/industry" className="btn">Industry accounts</Link>}
          {!chart.demo && <Link href="/accounts/standard" className="btn">Standard accounts</Link>}
          <Link href={archived ? "/accounts" : "/accounts?archived=1"} className="btn">{archived ? "Hide archived" : "Show archived"}</Link>
        </>} />
      {chart.demo && <p className="mb-4 text-[14px] text-muted">Not available in the demo.</p>}
      {chart.chart_start === "own" && (
        <div role="note" className="mb-4 rounded-xl border border-line bg-brand-tint/40 px-4 py-3 text-[14px]">
          <p className="font-semibold text-ink">Your own chart of accounts</p>
          <p className="mt-1 text-muted">
            The company began with only the accounts marked <strong>System</strong>: invoices, bills, tax, stock and the year end post to them.
            Rename and re-code them to your own numbering, then add the rest of your accounts.
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
            {chart.can.manage && <a href="#new-account" className="text-brand hover:underline">Add an account</a>}
            <Link href="/import?kind=accounts" className="text-brand hover:underline">Import your chart</Link>
            <Link href="/accounts/standard" className="text-brand hover:underline">Add standard accounts</Link>
          </p>
        </div>
      )}
      {attention.length > 0 && (
        <div role="note" className="mb-4 rounded-xl border border-line bg-warn-tint px-4 py-3 text-[14px]">
          <p className="font-semibold text-ink">Needs attention: {attention.length === 1 ? "1 account" : `${attention.length} accounts`}</p>
          <p className="mt-1 text-muted">
            Each sits where the books cannot count it as its main account, keeps a kind its main account does not have, or is kept in
            another currency though it is not money. Nothing is wrong with the entries; put the account right as shown.
          </p>
          <ul className="mt-2 grid gap-2">
            {attention.map((item) => (
              <li key={item.id}>
                <Link href={`/accounts/${encodeURIComponent(item.id)}`} className="font-semibold hover:underline"><span className="num">{item.code}</span> {item.name}</Link>
                <span className="text-muted">: {item.problem}</span>
                <span className="block">What to do: {item.fix}</span>
                {/* A balance under accounts receivable or payable is moved onto one name's account, when asked. */}
                {item.move_to && chart.can.journals && Number(balances.get(item.id) ?? "0") !== 0 && (
                  <Link href={moveHref(item.id)} className="mt-1 inline-block font-semibold text-brand hover:underline">
                    Move to {item.move_to === "payable" ? "Accounts payable" : "Accounts receivable"}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {byType(chart.data).map((group) => (
        <Card key={group.type} className="mb-4 !p-2" label={group.label}>
          <h2 className="px-3 pt-2 text-[15px] font-bold">{group.label}</h2>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th scope="col">Code</th><th scope="col">Account</th><th scope="col">Kind</th>{foreign && <th scope="col" className="!text-right">In its own currency</th>}<th scope="col" className="!text-right">{foreign && base ? `Balance (${base})` : "Balance"}</th></tr></thead>
              <tbody>
                {group.accounts.map((a) => (
                  <tr key={a.id} className={a.is_active ? "" : "text-muted"}>
                    <td className="num">{a.code}</td>
                    <td style={{ paddingInlineStart: `${0.75 + (a.depth ?? 0) * 1.25}rem` }}>
                      <Link href={a.is_money ? `/banking/${encodeURIComponent(a.id)}` : `/accounts/${encodeURIComponent(a.id)}`} className="font-semibold hover:underline">{a.name}</Link>
                      {a.is_system && <span className="ml-2"><Pill>System</Pill></span>}
                      {a.pays_bills && <span className="ml-2"><Pill>Can pay bills</Pill></span>}
                      {!a.is_active && <span className="ml-2"><Pill>Archived</Pill></span>}
                    </td>
                    <td className="text-[13px] text-muted">{a.kind ? (KIND_LABELS[a.kind] ?? a.kind) : "—"}</td>
                    {/* An account kept in another currency (137): its balance in that currency, named, beside its value in the company's. */}
                    {foreign && <td className="text-right">{a.currency && base && a.currency !== base
                      ? (a.has_entries ? <MoneyPair amount={naturalBalance(a.type, a.foreign_balance ?? "0.00")} currency={a.currency} base={base} /> : <span className="text-[13px] text-muted">{a.currency}</span>)
                      : ""}</td>}
                    <td className="num text-right">{a.has_entries ? formatAmount(naturalBalance(a.type, a.balance)) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
      {chart.can.manage && (
        <Card className="max-w-[1000px] scroll-mt-24" label="Add an account">
          <h2 id="new-account" className="mb-2 scroll-mt-24 text-[15px] font-bold">New account</h2>
          <AddAccount accounts={chart.data} kinds={chart.kinds} kindNotes={chart.kind_notes} refused={chart.no_sub_accounts} base={base} currencies={enabled}
            bankNames={chart.bank_names} canBanking={Boolean(chart.can.banking)} paysBillsKinds={chart.can.pays_bills ? chart.pays_bills_kinds : undefined} />
        </Card>
      )}
    </>
  );
}

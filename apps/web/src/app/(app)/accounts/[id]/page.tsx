import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { KIND_LABELS, naturalBalance, TYPE_LABELS } from "@/lib/chart";
import { getBankAccounts, getChart, getCurrencies } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { moveHref } from "@/lib/moveToControl";
import { ClearRemainder } from "@/components/ClearRemainder";
import { leftOver } from "@/lib/moneyPair";
import { EditAccount, MakeMoneyAccount } from "../AccountForms";
import { bankingFormLink, looksLikeBankAccount } from "@/lib/chart";

export const metadata = { title: "Account" };

/** One account of the chart: what it is, its balance, and (for accountants) its name, code, kind and place. */
export default async function AccountPage({ params }: PageProps<"/accounts/[id]">) {
  const { id } = await params;
  const [chart, currencies] = await Promise.all([getChart(true), getCurrencies().catch(() => null)]);
  const base = currencies?.base_currency;
  const enabled = (currencies?.data ?? []).filter((c) => c.is_enabled).map((c) => c.currency);
  const account = chart.data.find((a) => a.id === id);
  if (!account) notFound();
  const under = chart.data.find((a) => a.id === account.parent_id);
  const attention = (chart.needs_attention ?? []).find((a) => a.id === account.id);
  // A General asset can be made the bank, wallet or cash account it may really be (136), by those who manage Banking.
  const general = account.type === "asset" && !account.kind && !account.is_system && account.is_active;
  const canMakeMoney = general && Boolean(chart.can.banking);
  const banks = canMakeMoney ? (await getBankAccounts().catch(() => null))?.data ?? [] : [];
  const bankLike = general && looksLikeBankAccount(account.name, chart.bank_names);
  // Kept in another currency (137): its balance in that currency and its value in the company's, each labelled.
  const foreign = base && account.currency && account.currency !== base ? account.currency : null;
  const left = foreign ? leftOver(account.type, account.kind, account.foreign_balance, account.balance) : null;

  return (
    <>
      <PageTitle crumbs={<>{TYPE_LABELS[account.type]}</>}
        title={<><span className="num">{account.code}</span> {account.name} {account.is_system && <Pill>System</Pill>} {account.pays_bills && <Pill>Can pay bills</Pill>} {!account.is_active && <Pill>Archived</Pill>}</>} />
      <Card className="mb-4 max-w-[1000px]" label="Account">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3 text-sm">
          <div><dt className="text-muted">Type</dt><dd>{TYPE_LABELS[account.type]}</dd></div>
          <div><dt className="text-muted">Kind</dt><dd>{account.kind ? (KIND_LABELS[account.kind] ?? account.kind) : "General"}</dd></div>
          <div><dt className="text-muted">Under</dt><dd>{under ? <Link href={`/accounts/${encodeURIComponent(under.id)}`} className="hover:underline">{under.code} {under.name}</Link> : "Top level"}</dd></div>
          {base && <div><dt className="text-muted">Currency</dt><dd>{account.currency ?? base}</dd></div>}
          {foreign && base ? (
            <div className="col-span-2"><dt className="text-muted">Balance</dt>
              <dd className="font-semibold"><MoneyPair amount={naturalBalance(account.type, account.foreign_balance ?? "0.00")} currency={foreign}
                baseAmount={naturalBalance(account.type, account.balance)} base={base} /></dd></div>
          ) : (
            <div><dt className="text-muted">Balance{base ? ` (${base})` : ""}</dt><dd className="num font-semibold">{formatAmount(naturalBalance(account.type, account.balance))}</dd></div>
          )}
        </dl>
        {foreign && base && left && (chart.can.revalue
          ? <div className="mt-3"><ClearRemainder accountId={account.id} currency={foreign} base={base} left={naturalBalance(account.type, account.balance)} /></div>
          : <p className="mt-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px]">It holds no {foreign}, but {formatAmount(naturalBalance(account.type, account.balance))} {base} is left in its value. An owner or accountant can clear it to exchange gain or loss from this page.</p>)}
        {attention && (
          <div role="note" className="mt-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px]">
            <p><strong>Needs attention:</strong> {attention.problem}</p>
            <p className="mt-1">What to do: {attention.fix}</p>
            {attention.move_to && chart.can.journals && Number(account.balance) !== 0 && (
              <p className="mt-2"><Link href={moveHref(account.id)} className="btn">Move to {attention.move_to === "payable" ? "Accounts payable" : "Accounts receivable"}</Link></p>
            )}
          </div>
        )}
        {account.is_system && <p className="mt-3 text-[13px] text-muted">A system account: the books post to it on their own (invoices, bills, payments, tax). It can be renamed and re-coded, not archived.</p>}
        <p className="mt-3 text-[13px]"><Link href={`/reports/general-ledger?account_id=${encodeURIComponent(account.id)}`} className="font-semibold text-brand hover:underline">Transactions on this account</Link></p>
        {account.is_money && <p className="mt-3 text-[13px] text-muted">A bank, wallet or cash account: its details, register and statement are under <Link href={`/banking/${encodeURIComponent(account.id)}`} className="font-semibold text-brand hover:underline">Banking and cash</Link>.</p>}
      </Card>
      {canMakeMoney && (
        <Card className={`mb-4 max-w-[1000px] ${bankLike ? "border-warn" : ""}`} label="Bank, wallet or cash account">
          <h2 className="mb-1 text-[15px] font-bold">This is a bank, wallet or cash account</h2>
          <p className="mb-3 text-[13px] text-muted">
            {bankLike ? "Its name looks like a bank account. " : ""}Opened here as an ordinary asset, it is left out of Paid from, Received into
            and reconciliation. If it is money in a bank, a wallet or a cash box, make it one here. A new one is opened
            under <Link href={bankingFormLink()} className="font-semibold text-brand hover:underline">Banking and cash</Link>.
          </p>
          <MakeMoneyAccount account={account} banks={banks} base={base} />
        </Card>
      )}
      {general && !chart.can.banking && bankLike && (
        <p className="mb-4 max-w-[1000px] rounded-lg bg-warn-tint px-3 py-2 text-[13px]">
          Its name looks like a bank account. Someone who manages Banking and cash (an owner, accountant or bookkeeper) can make it one from this page.
        </p>
      )}
      {chart.can.manage && (
        <Card className="max-w-[1000px]" label="Change">
          <h2 className="mb-2 text-[15px] font-bold">Edit account</h2>
          <EditAccount account={account} accounts={chart.data} kinds={chart.kinds} kindNotes={chart.kind_notes} refused={chart.no_sub_accounts}
            base={base} currencies={enabled} paysBillsKinds={chart.can.pays_bills ? chart.pays_bills_kinds : undefined} />
        </Card>
      )}
    </>
  );
}

"use client";
import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { DateInput } from "@/components/DateInput";
import Link from "@/components/Link";
import { Dt } from "@/components/Dt";

import { useActionState, useMemo, useState } from "react";
import type { Bill, WithholdingAdvice } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { formatAmount, formatMoney } from "@/lib/format";
import { alreadyWithheld, otherCurrencyText, paymentAccountChoices, suggestedWithholding, withholdingBasis, withholdingHint } from "@/lib/payments";
import { payBatch } from "../actions";
import { PayingAccountOptions } from "@/components/PayingAccountOptions";
import { treeLabel, type NamedAccount } from "@/lib/accountTree";
import type { PaidElsewhere } from "@/lib/batchPayments";
import { NOTE_CLASS } from "@/components/OtherCurrencies";
import { PaymentMethodSelect } from "@/components/QuickAdd";
import type { PaymentMethodList } from "@/lib/api";
import { TransferFirst } from "@/components/TransferFirst";

/** A run pays no cheque: each carries its own number from the cheque book, so cheques are paid one supplier at a time. */
const BATCH_KINDS = ["bank_transfer", "mobile_money", "cash", "card", "other"];

/**
 * The pay run: open bills by supplier, ticked to pay, all or part; tax withheld per supplier with its receipt number.
 * The withholding is suggested per supplier as on a single payment (lib/payments.ts) until something else is typed.
 * The run pays in the company's currency only: bills open in another are named, each supplier with a link to Pay bills.
 * Its accounts are those in the company's currency, as on a single payment; one in another is listed greyed, with why.
 */
export function BatchPayForm({ bills, accounts: all, above, currency, advice = {}, notApplied = {}, elsewhere = [], paymentMethods }: {
  bills: Bill[]; accounts: (NamedAccount & { subtype?: string; bank: boolean; currency?: string | null })[]; currency: string;
  /** The main accounts above the listed ones that the list leaves out. */
  above?: NamedAccount[];
  /** The country's withholding rule for each supplier, by id. */
  advice?: Record<string, WithholdingAdvice | null>;
  /** What each supplier has that is not applied yet, by id: the run pays in full, so the row points at Pay bills. */
  notApplied?: Record<string, string>;
  /** What is open in each other currency, and with which suppliers. */
  elsewhere?: PaidElsewhere[];
  /** 173: the company's payment methods (none: the kinds) and whether one may be added. */
  paymentMethods?: PaymentMethodList;
}) {
  const [state, action, pending] = useActionState(payBatch, undefined);
  // The run is in the company's currency: `currency` is it.
  const { usable: accounts, listed, refused } = paymentAccountChoices(all, currency, currency);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  // Tax withheld as typed, per supplier; until then, the suggestion.
  const [withheld, setWithheld] = useState<Record<string, string>>({});
  const today = todayIn();
  const suppliers = useMemo(() => {
    const by = new Map<string, { id: string; name: string; bills: Bill[] }>();
    for (const b of bills) {
      const s = by.get(b.contact.id) ?? { id: b.contact.id, name: b.contact.name, bills: [] };
      s.bills.push(b);
      by.set(b.contact.id, s);
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [bills]);
  const total = bills.filter((b) => ticked.has(b.id)).reduce((s, b) => s + Number((amounts[b.id] ?? "").replace(/,/g, "") || b.amount_due), 0);
  const toggle = (id: string) => setTicked((t) => {
    const n = new Set(t);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <ActionForm action={action} state={state} pending={pending}>
      {state?.error && <p role="alert" className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="suppliers" value={JSON.stringify(Object.fromEntries(bills.map((b) => [b.id, b.contact.id])))} />
      <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-[18px]">
        <div>
          <label className="field-label" htmlFor="account_id">Pay from</label>
          {/* A bank account first, as the method starts at bank transfer (it started at cash on hand). */}
          <select className="field" id="account_id" name="account_id" required defaultValue={(accounts.find((a) => a.subtype === "bank") ?? accounts[0])?.id}>
            <PayingAccountOptions accounts={listed} refused={refused} above={above}
              label={(a) => `${treeLabel(a)}${a.currency && a.currency !== currency ? ` (${a.currency})` : ""}`} />
          </select>
          <TransferFirst accounts={listed} refused={refused} base={currency} />
        </div>
        <div><label className="field-label" htmlFor="payment_date">Date</label><DateInput className="field num" id="payment_date" name="payment_date" max={today} defaultValue={today} required /></div>
        <PaymentMethodSelect id="method" methods={paymentMethods?.data ?? []} kinds={BATCH_KINDS} defaultKind="bank_transfer" canAdd={Boolean(paymentMethods?.can.add)}
          invalid={Boolean(state?.fields?.method || state?.fields?.payment_method_id)} />
        <div><label className="field-label" htmlFor="reference">Reference</label><input className="field" id="reference" name="reference" maxLength={100} placeholder="RUN-11" /></div>
      </div>

      {suppliers.length > 0 && <Elsewhere items={elsewhere} currency={currency} also className="mb-4" />}
      {suppliers.length === 0 ? (
        <>
          <p className="text-sm text-muted">No bills are open for payment in {currency}.</p>
          <Elsewhere items={elsewhere} currency={currency} className="mt-3" />
        </>
      ) : suppliers.map((s) => (
        <fieldset key={s.id} className="mb-4 min-w-0 rounded-xl border border-line p-3">
          <legend className="px-1 text-[15px] font-bold">{s.name}</legend>
          {notApplied[s.id] && (
            <p className="mb-2 text-[13px] text-muted">
              Has {formatMoney(notApplied[s.id], currency)} not applied:{" "}
              <Link href={`/payments-made/new?supplier=${encodeURIComponent(s.id)}`} className="font-semibold text-brand hover:underline">use it in Pay bills</Link>
            </p>
          )}
          <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[12px] text-muted"><th className="w-8 py-1"><span className="sr-only">Pay</span></th><th className="py-1">Bill</th><th className="py-1">Due</th><th className="py-1 text-right">Owed ({currency})</th><th className="py-1 text-right">Pay ({currency})</th></tr></thead>
            <tbody>
              {s.bills.map((b) => (
                <tr key={b.id} className="border-t border-line">
                  <td className="py-1.5"><input type="checkbox" data-state="" name={`bill.${b.id}`} aria-label={`Pay ${b.number ?? "bill"}`} checked={ticked.has(b.id)} onChange={() => toggle(b.id)} /></td>
                  <td className="py-1.5">{b.number}{b.reference && <span className="ml-1 text-[12px] text-muted">{b.reference}</span>}</td>
                  <td className="num py-1.5"><Dt v={b.due_date} /></td>
                  <td className="num py-1.5 text-right">{formatAmount(b.amount_due)}</td>
                  <td className="py-1.5 text-right">
                    <label className="sr-only" htmlFor={`amount-${b.id}`}>Amount to pay on {b.number}</label>
                    <input className="field num ml-auto w-[120px] text-right" id={`amount-${b.id}`} name={`amount.${b.id}`} inputMode="decimal" placeholder={formatAmount(b.amount_due)}
                      value={amounts[b.id] ?? ""} onChange={(e) => setAmounts((a) => ({ ...a, [b.id]: e.target.value }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <SupplierWithholding supplierId={s.id} currency={currency} advice={advice[s.id] ?? null} typed={withheld[s.id]}
            onType={(v) => setWithheld((w) => ({ ...w, [s.id]: v }))}
            paid={s.bills.map((b) => (ticked.has(b.id) ? (amounts[b.id] ?? "").replace(/[,\s]/g, "") || b.amount_due : ""))} bills={s.bills} />
        </fieldset>
      ))}

      {suppliers.length > 0 && (
        <EntryBar cancel="/payments-made" info={<p>Selected: <span className="num font-bold">{formatMoney(total.toFixed(2), currency)}</span> before tax withheld. One payment per supplier; all are made, or none.</p>}>
          <button type="submit" data-entry-main="" className="btn btn-primary" disabled={pending || ticked.size === 0}>{pending ? "Paying…" : "Pay selected bills"}</button>
        </EntryBar>
      )}
    </ActionForm>
  );
}

/** Bills open in other currencies: how many and how much in each, and a link per supplier to pay them in Pay bills. */
function Elsewhere({ items, currency, also = false, className = "" }: { items: PaidElsewhere[]; currency: string; also?: boolean; className?: string }) {
  if (items.length === 0) return null;
  return (
    <div role="status" className={`${NOTE_CLASS} ${className}`}>
      <p>A run pays in {currency} only. A bill in another currency is paid in Pay bills, one supplier at a time.</p>
      <ul className="mt-1 flex flex-col gap-1">
        {items.map((o) => (
          <li key={o.currency} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span><b>{also ? "Also open" : "Open"} in {o.currency}:</b> <span className="num">{otherCurrencyText(o, "bill")}</span></span>
            {o.suppliers.map((s) => (
              <Link key={s.id} href={`/payments-made/new?supplier=${encodeURIComponent(s.id)}&currency=${encodeURIComponent(o.currency)}`} className="font-semibold text-brand hover:underline">
                Pay {s.name} in {o.currency}
              </Link>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * One supplier's tax withheld and receipt number. What is paid on their ticked bills, before VAT, as goods and services,
 * gives the suggestion (the same as on a single payment); it fills the field until something else is typed there.
 */
function SupplierWithholding({ supplierId, advice, typed, onType, paid, bills, currency }: {
  supplierId: string; advice: WithholdingAdvice | null; typed: string | undefined; onType: (v: string) => void; paid: string[]; bills: Bill[]; currency: string;
}) {
  const basis = withholdingBasis(paid, bills);
  const suggestion = advice?.applies ? suggestedWithholding(advice, basis) : "";
  const exempt = advice !== null && !advice.applies && advice.note.startsWith("Exempt");
  const anyPaid = paid.some((p) => p !== "");
  // 180: a ticked bill that carries its own tax withheld is left out of the suggestion, and the hint says so.
  const hint = [advice?.applies ? (anyPaid ? withholdingHint(advice, basis) : null) : advice?.note, alreadyWithheld(paid, bills)].filter(Boolean).join(" ") || null;
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="field-label" htmlFor={`wh-${supplierId}`}>Tax withheld ({currency})</label>
          <input className="field num w-[120px]" id={`wh-${supplierId}`} name={`wh.${supplierId}`} inputMode="decimal" disabled={exempt}
            value={exempt ? "" : typed ?? suggestion} onChange={(e) => onType(e.target.value)} aria-describedby={hint ? `wh-hint-${supplierId}` : undefined} />
        </div>
        <div><label className="field-label" htmlFor={`whcert-${supplierId}`}>Withholding receipt</label><input className="field w-[160px]" id={`whcert-${supplierId}`} name={`whcert.${supplierId}`} maxLength={60} /></div>
      </div>
      {hint && <p id={`wh-hint-${supplierId}`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

"use client";
import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { LineTable } from "@/components/entry/LineTable";
import { DateInput } from "@/components/DateInput";
import { LineText } from "@/components/LineText";

import { useActionState, useState } from "react";
import { todayIn } from "@/lib/dates";
import { lineAmounts } from "@/lib/decimal";
import { formatAmount } from "@/lib/format";
import { createExpenseClaim, updateExpenseClaim } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";
import { Cur } from "@/components/CompanyCurrency";
import type { ClaimKind, ClaimKindOption, ExpenseClaim, ListedAccount } from "@/lib/api";

type Kind = "receipt" | ClaimKind;
type Row = { kind: Kind; description: string; amount: string; quantity: string; account: string; tax: string };

const UNIT_WORDS: Record<ClaimKind, { one: string; many: string; label: string }> = {
  mileage: { one: "km", many: "km", label: "Kilometres" },
  per_diem: { one: "day", many: "days", label: "Days" },
};

/** The claim's lines as the form's rows: a receipt's amount is what was paid (tax included), a rate line's count is its quantity. */
function rowsOf(claim: ExpenseClaim | undefined): Row[] {
  const lines = claim?.lines ?? [];
  if (lines.length === 0) return [blank(), blank()];
  return lines.map((l) => l.claim_kind
    ? { kind: l.claim_kind, description: l.description, amount: "", quantity: l.quantity, account: "", tax: "" }
    : { kind: "receipt", description: l.description, amount: l.unit_price, quantity: "", account: l.account_id ?? "", tax: l.tax_rate_id ?? "" });
}
function blank(): Row {
  return { kind: "receipt", description: "", amount: "", quantity: "", account: "", tax: "" };
}

/**
 * A claim, new or a draft being changed (163): one row per receipt, the amount paid (tax included) and what it was for;
 * or, once their rates are set in Settings, a row of mileage (kilometres) or daily allowance (days), worked out at the
 * company's rate with no tax. Under each amount, the tax in it and what is left before tax, worked out as the API does.
 */
export function ClaimForm({ accounts, above, taxRates, kinds = [], claim }: {
  accounts: ListedAccount[]; taxRates: { id: string; name: string; rate?: string }[];
  /** The main accounts above the expense accounts that are not offered themselves: headings. */
  above?: ListedAccount[];
  /** Mileage and daily allowance, offered once their rate is set. */
  kinds?: ClaimKindOption[];
  /** A draft claim to change; without it, a new claim. */
  claim?: ExpenseClaim;
}) {
  const [state, action, pending] = useActionState(claim ? updateExpenseClaim : createExpenseClaim, undefined);
  const [rows, setRows] = useState<Row[]>(() => rowsOf(claim));
  const set = (i: number, v: Partial<Row>) => setRows((r) => r.map((row, j) => (j === i ? { ...row, ...v } : row)));
  const clean = (v: string) => v.replace(/,/g, "").trim();
  const split = (row: Row) => {
    const amount = clean(row.amount);
    const rate = taxRates.find((t) => t.id === row.tax)?.rate;
    return /^\d+(\.\d+)?$/.test(amount) && rate ? lineAmounts({ quantity: "1", unitPrice: amount, taxRate: rate }, undefined, true) : null;
  };
  const priced = (row: Row) => {
    const option = kinds.find((k) => k.kind === row.kind);
    const count = clean(row.quantity);
    return option && /^\d+(\.\d+)?$/.test(count) ? lineAmounts({ quantity: count, unitPrice: option.rate }).subtotal : null;
  };
  const today = todayIn();
  const kindOf = (k: Kind) => kinds.find((o) => o.kind === k);
  // A draft line of a kind whose rate was since removed stays on the form, so it is not dropped without a word.
  const offered = (row: Row) => [...kinds.map((k) => k.kind), ...(row.kind !== "receipt" && !kindOf(row.kind) ? [row.kind] : [])];
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-4">
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {claim && <input type="hidden" name="id" value={claim.id} />}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-[18px]">
        <div><label className="field-label" htmlFor="issue_date">Date</label><DateInput className="field num" id="issue_date" name="issue_date" max={today} defaultValue={claim?.issue_date ?? today} required /></div>
        <div className="sm:col-span-2"><label className="field-label" htmlFor="notes">What it was for</label><LineText className="field" id="notes" name="notes" maxLength={2000} defaultValue={claim?.notes ?? ""} placeholder="Visit to Hawassa" /></div>
      </div>
      {kinds.length > 0 && (
        <p className="text-[13px] text-muted">
          {kinds.map((k, n) => <span key={k.kind}>{n > 0 && " · "}{k.label}: <span className="num">{formatAmount(k.rate)}</span> {k.currency} a {UNIT_WORDS[k.kind].one}</span>)}
          {" "}(set in Settings). Mileage and allowance are claimed in {kinds[0].currency}, without receipts or tax.
        </p>
      )}
      <div data-assist="claim-lines">
        <LineTable>
        <table className="line-cards w-full text-sm">
          <thead><tr className="text-left text-[12px] text-muted">
            {kinds.length > 0 && <th className="py-1 pr-2">Kind</th>}
            <th className="py-1 pr-2">What it was</th><th className="py-1 pr-2">Amount<Cur /></th><th className="py-1 pr-2">Expense</th><th className="py-1">Tax</th>
          </tr></thead>
          <tbody>
            {rows.map((row, i) => {
              const option = row.kind === "receipt" ? undefined : kindOf(row.kind);
              return (
                <tr key={i} className="align-top">
                  {kinds.length > 0 && (
                    <td className="py-1 pr-2" data-label="Kind">
                      <label className="sr-only" htmlFor={`kind-${i}`}>Kind of line {i + 1}</label>
                      <select className="field min-w-[150px]" id={`kind-${i}`} name={`kind.${i}`} value={row.kind} onChange={(e) => set(i, { kind: e.target.value as Kind })}>
                        <option value="receipt">Receipt</option>
                        {offered(row).map((k) => <option key={k} value={k}>{kindOf(k)?.label ?? (k === "mileage" ? "Mileage" : "Daily allowance")}</option>)}
                      </select>
                    </td>
                  )}
                  <td className="line-wide py-1 pr-2" data-label="What it was">{kinds.length === 0 && row.kind !== "receipt" && <input type="hidden" name={`kind.${i}`} value={row.kind} />}
                    <label className="sr-only" htmlFor={`desc-${i}`}>What line {i + 1} was</label>
                    <LineText id={`desc-${i}`} name={`desc.${i}`} maxLength={500} defaultValue={row.description} onChange={(e) => set(i, { description: e.target.value })}
                      placeholder={i === 0 ? (row.kind === "mileage" ? "Addis Ababa to Adama and back" : row.kind === "per_diem" ? "Two days in Hawassa" : "Taxi to the airport") : ""} /></td>
                  {row.kind === "receipt" ? (
                    <>
                      <td className="py-1 pr-2" data-label="Amount"><label className="sr-only" htmlFor={`amount-${i}`}>Amount of receipt {i + 1}</label>
                        <input className="field num w-[120px]" id={`amount-${i}`} name={`amount.${i}`} inputMode="decimal" defaultValue={row.amount} onChange={(e) => set(i, { amount: e.target.value })} />
                        {(() => { const a = split(row); return a && a.tax !== 0n ? <span className="mt-0.5 block text-[12px] text-muted sm:whitespace-nowrap">Includes tax {formatAmount(a.tax)} · Net {formatAmount(a.subtotal)}</span> : null; })()}</td>
                      <td className="py-1 pr-2" data-label="Expense">
                        <label className="sr-only" htmlFor={`account-${i}`}>Expense for receipt {i + 1}</label>
                        <select className="field min-w-[220px]" id={`account-${i}`} name={`account.${i}`} defaultValue={row.account} onChange={(e) => set(i, { account: e.target.value })}>
                          <option value="">Choose an expense</option><AccountOptions accounts={accounts} all={above} />
                        </select>
                      </td>
                      <td className="py-1" data-label="Tax">
                        <label className="sr-only" htmlFor={`tax-${i}`}>Tax on receipt {i + 1}</label>
                        <select className="field min-w-[136px]" id={`tax-${i}`} name={`tax.${i}`} defaultValue={row.tax} onChange={(e) => set(i, { tax: e.target.value })}><option value="">None</option>{taxRates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-1 pr-2" data-label={UNIT_WORDS[row.kind].label}>
                        <label className="sr-only" htmlFor={`quantity-${i}`}>{UNIT_WORDS[row.kind].label} on line {i + 1}</label>
                        <span className="flex items-center gap-1.5">
                          <input className="field num w-[96px]" id={`quantity-${i}`} name={`quantity.${i}`} inputMode="decimal" defaultValue={row.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
                          <span className="text-[13px] text-muted">{UNIT_WORDS[row.kind].many}</span>
                        </span>
                        {option
                          ? <span className="mt-0.5 block text-[12px] text-muted sm:whitespace-nowrap">× {formatAmount(option.rate)}{(() => { const p = priced(row); return p ? <> = <span className="num font-semibold text-ink">{formatAmount(p)}</span></> : null; })()}</span>
                          : <span className="mt-0.5 block text-[12px] font-semibold text-bad">No rate is set for this any more: change it to a receipt or remove it.</span>}
                      </td>
                      <td className="line-wide py-1 pr-2 text-[13px] text-muted" colSpan={2}>The account set with the rate · no tax</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        </LineTable>
      </div>
      <div className="flex flex-wrap gap-2">
        {rows.length < 20 && <button type="button" data-assist="claim-add-line" className="btn" onClick={() => setRows((r) => [...r, blank()])}>+ Another line</button>}
      </div>
      <EntryBar><button type="submit" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : claim ? "Save changes" : "Save claim"}</button></EntryBar>
      <p className="text-[13px] text-muted">
        {claim ? "Still a draft: send it for approval from the claim when it is right." : "Saved as a draft: add photos of the receipts on the next page, then send it for approval."}
      </p>
    </ActionForm>
  );
}

/** A new claim (kept for the page that makes one). */
export const NewClaimForm = ClaimForm;

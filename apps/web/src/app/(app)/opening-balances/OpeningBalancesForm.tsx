"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState, useState } from "react";
import Link from "@/components/Link";
import type { Account, OpeningBalances, OpeningDetailBalance } from "@/lib/api";
import { formatAmount, formatMoney } from "@/lib/format";
import { groupAmount } from "@/lib/amountFormat";
import { inBase, isBlank, openingTotals, type OpeningValue } from "@/lib/opening";
import { saveOpeningBalances } from "./actions";
import { Cur } from "@/components/CompanyCurrency";

const GROUPS: { type: Account["type"]; label: string }[] = [
  { type: "asset", label: "Assets" },
  { type: "liability", label: "Liabilities" },
  { type: "equity", label: "Equity" },
  { type: "income", label: "Income (year to date)" },
  { type: "expense", label: "Expenses (year to date)" },
];

type Values = Record<string, OpeningValue>;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Where a control account's balance comes from, as the open items below show it: "from 2 open bills". */
function detailSource(d: OpeningDetailBalance, opening: OpeningBalances): string {
  const documents = opening.documents ?? [];
  const credits = opening.credits ?? [];
  const parts: string[] = [];
  if (d.system_key === "accounts_payable") {
    const bills = documents.filter((x) => x.type === "bill").length;
    const advances = credits.filter((c) => c.side === "payable").length;
    if (bills > 0) parts.push(plural(bills, "open bill"));
    if (advances > 0) parts.push(plural(advances, "supplier advance"));
  } else if (d.system_key === "accounts_receivable") {
    const invoices = documents.filter((x) => x.type === "invoice").length;
    const owed = credits.filter((c) => c.side === "receivable").length;
    if (invoices > 0) parts.push(plural(invoices, "open invoice"));
    if (owed > 0) parts.push(plural(owed, "customer credit"));
  } else if (d.system_key === "inventory") {
    parts.push("the opening stock");
  }
  return parts.length > 0 ? `from ${parts.join(" and ")}` : "from the entries made at conversion";
}

/** The group a control account sits in: payables under liabilities, receivables and stock under assets. */
const detailGroup = (d: OpeningDetailBalance): Account["type"] => (d.system_key === "accounts_payable" ? "liability" : "asset");
const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, undefined, { numeric: true });

/** A stored balance as the field opens with it: grouped as typed amounts are ("12,500.00"); none when zero. */
const shown = (v: string | undefined) => (v === undefined || v === "0.00" ? "" : groupAmount(v));
/** A rate as typed, without the trailing zeros the API stores (128.450000 shows as 128.45). */
const rateShown = (v: string | null | undefined) => (v ? v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") : "");

/**
 * One row per account with a debit and a credit field; totals and the difference update while typing. An account kept
 * in another currency takes its balance in that currency and the rate (the company's rate for the conversion date to
 * start with); its value in the company's currency shows under it and counts in the totals.
 */
export function OpeningBalancesForm({ opening, accounts }: { opening: OpeningBalances; accounts: Account[] }) {
  const [state, action, pending] = useActionState(saveOpeningBalances, undefined);
  const base = opening.base_currency;
  const foreignOf = (a: Account) => (a.currency !== null && a.currency !== base ? a.currency : null);
  const [values, setValues] = useState<Values>(() => {
    const out: Values = {};
    const entered = new Map(opening.lines.map((l) => [l.account_id, l]));
    for (const a of accounts) {
      const l = entered.get(a.id);
      const currency = foreignOf(a);
      if (currency) {
        out[a.id] = { debit: "", credit: "", foreignDebit: shown(l?.foreign_debit), foreignCredit: shown(l?.foreign_credit),
          rate: rateShown(l?.fx_rate ?? opening.rates?.[currency]?.rate) };
      } else if (l) {
        out[a.id] = { debit: shown(l.debit), credit: shown(l.credit) };
      }
    }
    return out;
  });
  // Receivables, payables and stock come from the open invoices, bills and stock entered below: they count here too.
  const detail = opening.detail_balances ?? [];
  const totals = openingTotals(Object.values(values), detail);
  const openItems = (opening.documents?.length ?? 0) + (opening.credits?.length ?? 0) + detail.length;
  const readOnly = !opening.can.enter;
  const set = (id: string, field: keyof OpeningValue, value: string) =>
    setValues((v) => ({ ...v, [id]: { ...(v[id] ?? { debit: "", credit: "" }), [field]: value } }));
  // The API names errors by the position of the line sent; lines are sent in table order, without blank rows.
  const ordered = GROUPS.flatMap((g) => accounts.filter((a) => a.type === g.type));
  const filled = (v: OpeningValue | undefined) => v !== undefined && [v.debit, v.credit, v.foreignDebit ?? "", v.foreignCredit ?? ""].some((x) => !isBlank(x));
  const sent = ordered.filter((a) => filled(values[a.id])).map((a) => a.id);
  const invalid = (id: string) => {
    const index = sent.indexOf(id);
    return index >= 0 && Boolean(state?.fields && Object.keys(state.fields).some((k) => k.startsWith(`lines.${index}.`)));
  };

  return (
    <ActionForm action={action} state={state} pending={pending} className="mt-5">
      {state?.error && <p role="alert" className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}

      <div data-assist="opening-trial-balance" className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-[12px] uppercase tracking-wide text-muted">
              <th className="py-2 font-bold">Account</th>
              <th className="w-[160px] py-2 text-right font-bold">Debit<Cur /></th>
              <th className="w-[160px] py-2 text-right font-bold">Credit<Cur /></th>
            </tr>
          </thead>
          {GROUPS.map((group) => {
            const rows = accounts.filter((a) => a.type === group.type);
            const fromDetail = detail.filter((d) => detailGroup(d) === group.type);
            if (rows.length === 0 && fromDetail.length === 0) return null;
            // In code order with the accounts typed here, as the trial balance lists them.
            const entries = [...rows.map((a) => ({ code: a.code, a, d: null })), ...fromDetail.map((d) => ({ code: d.code, a: null, d }))].sort(byCode);
            return (
              <tbody key={group.type}>
                <tr><th colSpan={3} className="pb-1 pt-4 text-left text-[13px] font-bold">{group.label}</th></tr>
                {entries.map(({ a, d }) => {
                  if (d) {
                    return (
                      <tr key={d.account_id} className="border-t border-line bg-line-soft/50">
                        <td className="py-2">
                          <span className="num mr-2 text-muted">{d.code}</span>{d.name}
                          <span className="ml-2 text-[12px] text-muted">
                            {detailSource(d, opening)} ·{" "}
                            <Link href="#open-items" className="font-semibold text-brand hover:underline">see them below</Link>
                          </span>
                        </td>
                        {(["debit", "credit"] as const).map((side) => (
                          <td key={side} className="num py-2 pl-2 pr-3 text-right font-semibold">{d[side] === "0.00" ? "" : formatAmount(d[side])}</td>
                        ))}
                      </tr>
                    );
                  }
                  if (!a) return null;
                  const bad = invalid(a.id);
                  const currency = foreignOf(a);
                  if (currency) {
                    const v = values[a.id];
                    const known = opening.rates?.[currency];
                    return (
                      <tr key={a.id} className={`border-t border-line align-top ${bad ? "bg-bad-tint" : ""}`}>
                        <td className="py-1.5">
                          <span className="num mr-2 text-muted">{a.code}</span>{a.name}
                          <span className="ml-2 text-[12px] font-semibold text-muted">Kept in {currency}</span>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                            <label htmlFor={`fx_rate-${a.id}`}>Rate, {base} for 1 {currency}</label>
                            <input
                              id={`fx_rate-${a.id}`}
                              className="field num !min-h-0 !w-[120px] !py-1 text-right"
                              name={`fx_rate:${a.id}`}
                              inputMode="decimal"
                              data-format="off"
                              value={v?.rate ?? ""}
                              onChange={(e) => set(a.id, "rate", e.target.value)}
                              readOnly={readOnly}
                            />
                            {!known && !v?.rate && <span>No {currency} rate for the conversion date yet: type it here.</span>}
                          </div>
                        </td>
                        {(["foreignDebit", "foreignCredit"] as const).map((side) => {
                          const amount = v?.[side] ?? "";
                          const converted = isBlank(amount) ? null : inBase(amount, v?.rate ?? "");
                          return (
                            <td key={side} className="py-1.5 pl-2">
                              <input
                                className="field num text-right"
                                name={`${side === "foreignDebit" ? "foreign_debit" : "foreign_credit"}:${a.id}`}
                                inputMode="decimal"
                                placeholder={currency}
                                aria-label={`${a.name} ${side === "foreignDebit" ? "debit" : "credit"} in ${currency}`}
                                value={amount}
                                onChange={(e) => set(a.id, side, e.target.value)}
                                readOnly={readOnly}
                              />
                              {converted !== null && <div className="num mt-0.5 text-right text-[12px] text-muted">{formatMoney(converted, base)}</div>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  }
                  return (
                    <tr key={a.id} className={`border-t border-line ${bad ? "bg-bad-tint" : ""}`}>
                      <td className="py-1.5"><span className="num mr-2 text-muted">{a.code}</span>{a.name}</td>
                      {(["debit", "credit"] as const).map((side) => (
                        <td key={side} className="py-1.5 pl-2">
                          <input
                            className="field num text-right"
                            name={`${side}:${a.id}`}
                            inputMode="decimal"
                            aria-label={`${a.name} ${side}`}
                            value={values[a.id]?.[side] ?? ""}
                            onChange={(e) => set(a.id, side, e.target.value)}
                            readOnly={readOnly}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className="py-2">Total, in {base}</td>
              <td className="num py-2 text-right">{formatAmount(totals.debit)}</td>
              <td className="num py-2 text-right">{formatAmount(totals.credit)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p role="status" data-assist="opening-difference" className={`mt-3 text-sm font-semibold ${totals.difference === "0.00" ? "text-good" : "text-warn"}`}>
        {totals.difference === "0.00"
          ? detail.length > 0 ? "Debits equal credits, counting the open invoices, bills and stock below." : "Debits equal credits."
          : `Difference ${formatAmount(totals.difference.replace(/^-/, ""))}. It goes to Opening balance equity: find it before you close the first period.`}
      </p>
      {totals.difference !== "0.00" && openItems === 0 && (
        <p className="mt-1 text-sm text-muted">
          Did customers or suppliers still owe money on the conversion date? Enter their open invoices and bills below: they count here.
        </p>
      )}

      {readOnly ? (
        <p className="mt-4 text-sm text-muted">{opening.locked ? "Locked: these figures stand as they are." : "Only an accountant, owner or admin can enter opening balances."}</p>
      ) : (
        <button type="submit" className="btn btn-primary mt-4 min-w-[200px] justify-center" disabled={pending}>
          {pending ? "Posting…" : opening.journal_entry ? "Replace opening balances" : "Post opening balances"}
        </button>
      )}
    </ActionForm>
  );
}

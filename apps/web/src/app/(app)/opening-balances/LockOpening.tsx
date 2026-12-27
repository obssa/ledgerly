"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { DialogFooter, useDialogResult } from "@/components/document/ActionDialog";
import { DANGER_BUTTON } from "@/components/document/ReasonForm";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import type { OpeningBalances, OpeningSummary } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { lockOpeningBalances } from "./actions";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 invoices, ETB 11,500.00 and USD 300.00 open", or "none". */
function openPart(part: OpeningSummary["invoices"], one: string): string {
  if (part.count === 0) return "None";
  const amounts = part.open.map((o) => formatMoney(o.amount, o.currency)).join(" and ");
  return `${plural(part.count, one)}${amounts ? `, ${amounts} open` : ""}`;
}

/**
 * 168: Finish and lock. What was brought in, part by part, each with where it is entered; Opening balance equity, with
 * the choice to move it to zero (Retained earnings first) or leave it; the tick that everything is in; and what locking
 * means. The button is enabled only once ticked. An owner or admin only (the page shows it to no one else).
 */
export function LockOpeningForm({ opening }: { opening: OpeningBalances }) {
  const [state, action, pending] = useActionState(lockOpeningBalances, undefined);
  useDialogResult(state);
  const [ticked, setTicked] = useState(false);
  const accounts = opening.equity_accounts ?? [];
  const left = opening.equity_left ?? "0.00";
  const [equity, setEquity] = useState<"move" | "leave">(accounts.length > 0 ? "move" : "leave");
  const s = opening.summary;
  const date = opening.conversion_date ?? "";
  const base = opening.base_currency;
  const debit = left.startsWith("-");

  // Locked just now (the pop-up closes and says so), or opened by its address afterwards.
  if (opening.locked) {
    return (
      <>
        <p className="text-sm">They were locked on <span className="num"><Dt v={opening.locked.at} /></span>: they stand as they are.</p>
        <DialogFooter cancel="Close">{null}</DialogFooter>
      </>
    );
  }

  const parts: { label: string; value: string; href: string }[] = s ? [
    { label: "Account balances", value: s.lines === 0 ? "None" : plural(s.lines, "account"), href: "#trial-balance" },
    { label: "Open invoices", value: openPart(s.invoices, "invoice"), href: "#open-items" },
    { label: "Open bills", value: openPart(s.bills, "bill"), href: "#open-items" },
    { label: "Customer credits and supplier advances", value: openPart(s.credits, "credit"), href: "#opening-credits" },
    { label: "Stock on hand", value: s.stock.items === 0 ? "None" : `${plural(s.stock.items, "product")}, ${formatMoney(s.stock.value, base)}`, href: "/inventory" },
    { label: "Fixed assets in use", value: s.fixed_assets.count === 0 ? "None" : `${plural(s.fixed_assets.count, "asset")}, cost ${formatMoney(s.fixed_assets.cost, base)}`, href: "/fixed-assets" },
  ] : [];

  return (
    <ActionForm action={action} state={state} pending={pending}>
      {state?.error && <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {s?.nothing ? (
        <p className="text-sm">Nothing was brought in from old books: the books start on <strong className="num"><Dt v={date} /></strong>. Lock them if that is right.</p>
      ) : (
        <p className="text-sm">Check each part against the old books as at <strong className="num"><Dt v={date} /></strong>:</p>
      )}
      <ul data-assist="lock-checklist" className="mt-2 grid gap-1 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line-soft py-1.5 first:border-0">
            <Link href={p.href} className="font-semibold hover:underline">{p.label}</Link>
            <span className="num text-muted">{p.value}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[13px] text-muted">
        <Link href={`/reports/trial-balance?as_of=${encodeURIComponent(date)}`} className="font-semibold text-brand hover:underline">Compare with your old trial balance</Link>:
        the trial balance as at <Dt v={date} /> should read as the old one did.
      </p>

      {left !== "0.00" && (
        <fieldset data-assist="lock-equity" className="mt-4 rounded-xl border border-line-soft p-3">
          <legend className="px-1 text-[14px] font-bold">Opening balance equity: <span className="num">{formatMoney(left.replace(/^-/, ""), base)}</span>{debit ? " (debit)" : ""}</legend>
          <p className="text-[13px] text-muted">
            What the balances entered did not explain. Once everything is in, it is usually what the owners have in the business: move it to
            an equity account so it reads zero, or leave it to sort out later.
          </p>
          {accounts.length > 0 && (
            <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <input type="radio" data-state="" name="equity" value="move" checked={equity === "move"} onChange={() => setEquity("move")} className="size-4" />
              Move it to
              <select name="move_equity_to" className="field !w-auto" aria-label="Equity account to move it to" disabled={equity !== "move"}
                defaultValue={accounts[0]?.id}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
              </select>
              <span className="text-[12px] text-muted">(recommended)</span>
            </label>
          )}
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="radio" data-state="" name="equity" value="leave" checked={equity === "leave"} onChange={() => setEquity("leave")} className="size-4" />
            Leave it on Opening balance equity
          </label>
        </fieldset>
      )}

      <label className="mt-4 flex items-start gap-2.5 text-sm font-semibold">
        <input type="checkbox" data-state="" name="confirm" value="yes" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 size-4"
          aria-invalid={Boolean(state?.fields?.confirm) || undefined} />
        <span>I have entered everything from the old books as at <span className="num"><Dt v={date} /></span> and checked it against the old trial balance.</span>
      </label>
      <p role="note" className="mt-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px]">
        Once locked they can never be changed, by anyone, and nothing can be posted, edited or voided on or before <span className="num"><Dt v={date} /></span>.
        A mistake found later is corrected with an entry dated after it.
      </p>
      <DialogFooter cancelDisabled={pending}>
        <button type="submit" className={DANGER_BUTTON} disabled={!ticked || pending}>{pending ? "Locking…" : "Lock opening balances"}</button>
      </DialogFooter>
    </ActionForm>
  );
}

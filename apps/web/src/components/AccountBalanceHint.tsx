"use client";

import { useEffect, useState } from "react";
import { balanceHint, balanceNote, type Balanced } from "@/lib/accountBalance";

/** Under an account chosen on a line (journal, category lines): its balance, small, for a role that may see it. */
export function LineBalance({ account }: { account: Balanced | undefined }) {
  const note = account ? balanceNote(account) : undefined;
  return note ? <span className="num mt-0.5 block text-xs text-muted">Balance {note}</span> : null;
}

/**
 * Under a money picker (Paid from, Received into, transfer From and To): the chosen account's balance, and what it
 * will be after this payment, in red when a bank, wallet or cash account would go below zero (step 9). It follows the
 * picker and the amount field of the same form by their id and name, so the form itself needs no new state. Nothing
 * is shown to a role that may not see balances (the accounts then carry none).
 */
export function AccountBalanceHint({ accounts, selectId, amountName, amount, direction, currency, className = "" }: {
  accounts: ({ id: string } & Balanced)[];
  /** The id of the account <select>. */
  selectId: string;
  /** The name of the amount field in the same form; or give the amount itself. */
  amountName?: string;
  amount?: string;
  direction: "out" | "in";
  /** The currency the amount is in: the "after" figure is shown only when it is the account's. */
  currency?: string;
  className?: string;
}) {
  const [chosen, setChosen] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const select = document.getElementById(selectId);
    if (!(select instanceof HTMLSelectElement)) return;
    const form = select.form;
    const read = () => {
      setChosen(select.value);
      const field = amountName && form ? form.elements.namedItem(amountName) : null;
      setTyped(field instanceof HTMLInputElement ? field.value : "");
    };
    read();
    const target: EventTarget = form ?? select;
    target.addEventListener("input", read);
    target.addEventListener("change", read);
    return () => {
      target.removeEventListener("input", read);
      target.removeEventListener("change", read);
    };
  }, [selectId, amountName]);
  const account = accounts.find((a) => a.id === chosen);
  const hint = account ? balanceHint(account, amount ?? typed, direction, currency) : null;
  if (!hint) return null;
  return (
    <p id={`${selectId}-balance`} aria-live="polite" className={`mt-1.5 text-[13px] ${hint.short ? "font-semibold text-bad" : "text-muted"} ${className}`}>
      <span className="num">{hint.text}</span>{hint.short ? " · not enough in this account" : ""}
    </p>
  );
}

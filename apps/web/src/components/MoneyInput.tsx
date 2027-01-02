"use client";

import { useId, type InputHTMLAttributes } from "react";
import { useCompanyCurrency } from "./CompanyCurrency";

/**
 * An amount of money to type, with its currency inside the field, before the figure: "ETB | 1,250.00" (1 Jan 2027: a
 * currency with every amount, also in a company with one currency). `currency` is the document's or the account's
 * when it has its own; left out, the field is in the company's currency. The code is read with the field
 * (aria-describedby), so "Amount, ETB" is heard as well as seen.
 *
 * It is the plain amount field otherwise: a text box with inputmode="decimal", grouped as it is typed by AmountFormat,
 * and it takes whatever the <input> it replaces took (name, id, value, aria-label, a width in `className`). `wrap`
 * styles the box around it, for a field that does not fill its cell. `bare`: no code for now, where the same field
 * takes a percentage instead (a discount).
 */
export function MoneyInput({ currency, bare = false, className = "", wrap = "", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  currency?: string | null;
  bare?: boolean;
  wrap?: string;
}) {
  const base = useCompanyCurrency();
  const code = bare ? "" : currency || base;
  const id = useId();
  const described = [rest["aria-describedby"], code ? id : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <span className={`money-input ${wrap}`} data-currency={code || undefined}>
      {code && <span id={id} className="money-code">{code}</span>}
      <input type="text" inputMode="decimal" autoComplete="off" {...rest} aria-describedby={described} className={`field num ${className}`} />
    </span>
  );
}

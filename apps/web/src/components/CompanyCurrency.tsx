"use client";

import { createContext, useContext, type ReactNode } from "react";
import { formatAmount, formatMoney } from "@/lib/format";

/*
 * The company's own currency (Settings, Accounting) for client components: read once per page with the date
 * preferences (DatePrefsBoundary in the app layout), so an amount field can say which currency it is in without every
 * form being handed it (MoneyInput). Empty outside a company's pages.
 */
const Context = createContext<string>("");

export function CompanyCurrencyProvider({ currency, children }: { currency: string; children: ReactNode }) {
  return <Context.Provider value={currency}>{children}</Context.Provider>;
}

/** The company's currency code ("ETB"), or "" where it is not known. */
export function useCompanyCurrency(): string {
  return useContext(Context);
}

/** " (ETB)" after a column heading: the currency named, else the company's own. Nothing where neither is known. */
export function Cur({ code }: { code?: string | null }) {
  const base = useCompanyCurrency();
  const shown = code || base;
  return shown ? <> ({shown})</> : null;
}

/** A figure in the company's own currency with its code before it, "ETB 1,250.00": for a total nothing else names. */
export function BaseMoney({ v }: { v: string }) {
  const base = useCompanyCurrency();
  return <>{base ? formatMoney(v, base) : formatAmount(v)}</>;
}

/** "Amounts in ETB", under a page's title: for a page whose figures are all in one currency and too many to name each. */
export function AmountsIn({ code }: { code?: string | null }) {
  const base = useCompanyCurrency();
  const shown = code || base;
  return shown ? <p data-amounts-in={shown} className="mt-1 text-[13px] text-muted">Amounts in {shown}</p> : null;
}

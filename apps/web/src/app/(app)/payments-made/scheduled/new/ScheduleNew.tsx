"use client";

import { useState } from "react";
import { openAmounts, otherCurrencies, paymentAccountChoices } from "@/lib/payments";
import { ScheduleForm, type ScheduleBill } from "../ScheduleForm";
import type { PaymentMethodList } from "@/lib/api";

/**
 * A new plan for one supplier, in one of the currencies their bills are open in (`choices`; `opening` first): that
 * currency's bills, and the accounts that may pay in it (in that currency or the company's).
 */
export function ScheduleNew({ supplier, choices, opening, bills, accounts, baseCurrency, today, demo, paymentMethods }: {
  supplier: { id: string; name: string };
  choices: string[];
  opening: string;
  /** Every open bill of the supplier, in any currency. */
  bills: ScheduleBill[];
  accounts: { id: string; code: string; name: string; parent_id?: string | null; currency: string | null }[];
  baseCurrency: string;
  today: string;
  demo?: boolean;
  paymentMethods?: PaymentMethodList;
}) {
  const [currency, setCurrency] = useState(opening);
  // Those in another currency are listed greyed, with why.
  const { listed, refused } = paymentAccountChoices(accounts, currency, baseCurrency);
  return (
    <ScheduleForm supplier={supplier} currency={currency} today={today} demo={demo} paymentMethods={paymentMethods}
      bills={bills.filter((b) => b.currency === currency)} accounts={listed} refused={refused}
      choices={choices} others={otherCurrencies(openAmounts(bills), currency, choices)} onCurrency={setCurrency} />
  );
}

import { openAmounts, openingCurrency, paymentCurrencies } from "@/lib/payments";
import { EntryPage } from "@/components/entry/EntryPage";
import { Card, PageTitle } from "@/components/ui";
import { getPayOptions } from "@/lib/data";
import { todayIn } from "@/lib/dates";
import { ScheduleNew } from "./ScheduleNew";

export const metadata = { title: "Schedule a payment" };

/**
 * Step 1 picks the supplier (a plain GET form); step 2 plans which of their bills to pay, and when. A supplier with
 * bills open in more than one currency is planned in one of them: ?currency= when it is one, else as Pay bills opens.
 */
export default async function SchedulePaymentPage({ searchParams }: PageProps<"/payments-made/scheduled/new">) {
  const { supplier, currency: asked } = await searchParams;
  const options = await getPayOptions(typeof supplier === "string" ? supplier : null);
  const chosen = options.supplier;
  // Only bills are scheduled: the currencies they are open in, or the supplier's (or the company's) when there are none.
  const fallback = chosen?.currency && options.currencies.includes(chosen.currency) ? chosen.currency : options.baseCurrency;
  const withBills = paymentCurrencies(chosen?.currency, options.bills, options.baseCurrency, options.currencies).filter((c) => options.bills.some((b) => b.currency === c));
  const choices = withBills.length > 0 ? withBills : [fallback];
  const opening = openingCurrency(choices, openAmounts(options.bills), chosen?.currency, typeof asked === "string" ? asked : null) ?? fallback;

  return (
    <EntryPage>
      <PageTitle title="Schedule a payment"
        description="Plan a supplier payment for a later day. Nothing is recorded until you confirm the money went out." />
      <Card className="mb-4" label="Supplier">
        <form className="flex flex-wrap items-end gap-2.5">
          <div className="min-w-[240px] max-w-[36rem] flex-1">
            <label className="field-label" htmlFor="supplier">Supplier</label>
            <select className="field" id="supplier" name="supplier" defaultValue={chosen?.id ?? ""}>
              <option value="">Choose a supplier</option>
              {options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <button type="submit" className="btn">Show open bills</button>
        </form>
      </Card>
      {chosen && (
        <ScheduleNew key={`${chosen.id}-${opening}`} supplier={chosen} choices={choices} opening={opening} today={todayIn()} demo={options.demo} paymentMethods={options.paymentMethods}
          bills={options.bills.map((b) => ({ id: b.id, number: b.number, reference: b.reference, due_date: b.due_date, amount_due: b.amount_due, currency: b.currency }))}
          accounts={options.accounts.filter((a) => a.bank)} baseCurrency={options.baseCurrency} />
      )}
    </EntryPage>
  );
}

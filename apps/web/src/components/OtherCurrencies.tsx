import { howPaid, otherCurrencyText, type OtherCurrency } from "@/lib/payments";

/** A note's look: the same as the kept-draft note (components/FormDrafts.tsx). */
export const NOTE_CLASS = "rounded-lg border border-[#cfe3dc] bg-[#f0faf7] px-3 py-2 text-[13px] text-ink";

/**
 * What is open in other currencies, on a payment form that shows one currency at a time: "Also open in USD:
 * 2 invoices, USD 1,200.00" with a button to switch to it. `empty`: nothing is open in the form's own currency. Without
 * `onSwitch` they are only named (a bank deposit, whose currency is its account's). With `base` (the company's
 * currency) the note also says how they are paid: on a payment of their own, from an account in their currency or in
 * the company's, so nobody pays a dollar bill as a birr advance because the bill was out of sight.
 */
export function OtherCurrencies({ items, noun, onSwitch, base, empty = false, className = "" }: {
  items: readonly OtherCurrency[];
  noun: "invoice" | "bill";
  onSwitch?: (currency: string) => void;
  base?: string;
  empty?: boolean;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <div role="status" className={`${NOTE_CLASS} ${className}`}>
      <ul className="flex flex-col gap-1">
        {items.map((o) => (
          <li key={o.currency} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span><b>{empty ? "Open" : "Also open"} in {o.currency}:</b> <span className="num">{otherCurrencyText(o, noun)}</span>{base && onSwitch ? `. ${howPaid(o.currency, base, noun)}` : ""}</span>
            {onSwitch && <button type="button" className="font-semibold text-brand underline-offset-2 hover:underline" onClick={() => onSwitch(o.currency)}>Switch to {o.currency}</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

import type { OtherCurrencyGuess } from "@/lib/payments";

/**
 * Under a field of a payment in another currency, when the figure typed is too much in that currency and fits in the
 * company's (lib/payments otherCurrencyGuess): "If 150,000.00 is ETB, that is USD 1,000.00." with a button that puts
 * the amount in the field. Nothing when there is no such reading.
 */
export function CurrencyGuess({ guess, onUse, className = "" }: { guess: OtherCurrencyGuess | null; onUse: (amount: string) => void; className?: string }) {
  if (!guess) return null;
  return (
    <p role="status" data-currency-guess="" className={`mt-1 text-[12px] font-semibold text-warn ${className}`}>
      {guess.text}{" "}
      <button type="button" className="underline underline-offset-2 hover:no-underline" onClick={() => onUse(guess.use)}>{guess.label}</button>
    </p>
  );
}

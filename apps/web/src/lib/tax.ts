import type { TaxKind, TaxRate } from "./api";
import { parseRate } from "./decimal";

/** Module 7: each kind of return by its own name, in the returns list and on a return's page. */
export const RETURN_LABEL: Record<TaxKind, string> = { vat: "VAT", withholding: "Withholding", tot: "Turnover tax" };

/** "VAT return", "Withholding tax return", "Turnover tax return". */
export function returnTitle(kind: TaxKind): string {
  return kind === "withholding" ? "Withholding tax return" : `${RETURN_LABEL[kind] ?? kind} return`;
}

/** The kinds of tax rate a company can add (the API's list), as the Tax rates screen names them. */
export const RATE_KINDS: Record<TaxRate["kind"], string> = {
  vat: "VAT", sales_tax: "Sales tax", tot: "Turnover tax (TOT)", withholding: "Withholding", excise: "Excise", other: "Other",
};

/** A rate as a percentage, exact and without trailing zeros: "0.150000" is "15", "0.075" is "7.5". */
export function ratePercent(rate: string): string {
  let micro: bigint;   // the rate × 1,000,000, so the percentage × 10,000
  try {
    micro = parseRate(rate);
  } catch {
    return rate;
  }
  const frac = String(micro % 10_000n).padStart(4, "0").replace(/0+$/, "");
  return frac ? `${micro / 10_000n}.${frac}` : `${micro / 10_000n}`;
}

/** A percentage as typed ("15", "7.5", "2 %") as the API's rate ("0.150000"); null when it is not one from 0 to below 100. */
export function rateFromPercent(typed: string): string | null {
  const t = typed.replace(/[%,\s]/g, "");
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  const micro = BigInt(whole) * 10_000n + BigInt(frac.padEnd(4, "0"));
  return `${micro / 1_000_000n}.${String(micro % 1_000_000n).padStart(6, "0")}`;
}

/** A validation refusal's first reason and the field it is about (Laravel's { message, errors }). */
export function refusalOf(body: unknown): { refused: string; field: string | null } {
  const { message, errors } = (body ?? {}) as { message?: string; errors?: Record<string, string[]> };
  const [field, reasons] = Object.entries(errors ?? {})[0] ?? [null, [] as string[]];
  return { refused: reasons?.[0] ?? message ?? "This period cannot be shown.", field };
}

import { groupAmount } from "@/lib/amountFormat";

/*
 * The assistant's messages from the API write dates as ISO days ("2026-12-15") and amounts plainly ("45000.00"), so
 * they mean the same in every company. Shown, a date is written in the company's calendar and format and an amount is
 * grouped as the forms show it ("45,000.00").
 */

const ISO = /\b(\d{4}-\d{2}-\d{2})\b/g;
const AMOUNT = /(?<![\d.,])\d{4,}\.\d{2}(?!\d)/g;

export function readable(text: string, date: (iso: string) => string): string {
  return text.replace(ISO, (iso) => date(iso)).replace(AMOUNT, (n) => groupAmount(n));
}

import type { ReactNode } from "react";
import { parse, type Scaled } from "@/lib/decimal";
import { formatAmount, formatMoney } from "@/lib/format";
import type { WithheldFigures } from "@/lib/documentWithholding";

/** One tax code's part of a document: VAT 15% on 1,000.00 is 150.00. */
export interface TaxShare { id: string; name: string; base: Scaled; tax: Scaled }

/**
 * What a document's totals box shows. The form fills it in as the lines are typed (InvoiceForm), a saved document's page
 * from what was saved (savedTotals), so the two show the same rows in the same words: what the form says before Save is
 * what the saved page says after it.
 */
export interface TotalsFigures {
  currency: string;
  /** Amounts that include tax: the subtotal is before it, and a line says how much tax it holds. */
  inclusive?: boolean;
  outOfScope?: boolean;
  /** The lines added up before the document's discount, negative lines taken off. */
  subtotal: Scaled;
  discount: Scaled;
  /** On a saved document: "Discount (10%)". */
  discountLabel?: string;
  /** Each tax code's base and tax, after the discount; empty shows one Tax row. */
  taxes: TaxShare[];
  tax: Scaled;
  total: Scaled;
  /** "Total paid" on an expense, "Total received" on a cash sale. */
  totalLabel?: string;
  /** A document in another currency: the total (and the balance) in the company's. */
  inBase?: { currency: string; total: Scaled | null; balance?: Scaled | null };
  /** An invoice's deposit, taken off before the balance due. */
  deposit?: Scaled;
  balance?: { label: string; amount: Scaled } | null;
  /**
   * 172: an expense's or cash sale's tax withheld, taken off what was paid or received (lib/documentWithholding.ts).
   * 179: a row for each withholding line under the Subtotal (the tax, and what it is worked out on). The total stays
   * as it is; after it, the rest is what moved through the money account.
   * 180: on a bill or an invoice the rest is what is owed or due. With a balance of its own (an invoice's, after a
   * deposit) the tax withheld is taken off before the deposit, and the balance given is already after both.
   */
  withheld?: WithheldFigures | null;
}

const row = "flex justify-between gap-3 py-1.5";
const small = "flex justify-between gap-3 py-1 text-[13px] text-muted";

/**
 * The totals of an invoice, bill, expense, cash sale, quote or order. The form gives its discount and deposit fields as
 * `discountControl` and `depositControl`, and a word on the discount as `discountNote`. Rows after the balance (a quote's
 * deposits) come as `rows`; anything below the box (a refusal) as children. The form gives what the country's rule
 * says about the tax withheld as `withheldNote`, shown with the withholding rows (179).
 */
export function DocumentTotals({ figures: f, discountControl, discountNote, depositControl, withheldNote, rows, children, className = "text-sm" }: {
  figures: TotalsFigures;
  discountControl?: ReactNode;
  discountNote?: string;
  depositControl?: ReactNode;
  withheldNote?: ReactNode;
  rows?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const totalLabel = f.totalLabel ?? "Total";
  return (
    <>
    <dl className={className}>
      <div className={row}><dt>{f.inclusive ? "Subtotal before tax" : "Subtotal"}</dt><dd className="num">{formatAmount(f.subtotal, f.currency)}</dd></div>
      {discountControl ? (
        <div className="flex items-center justify-between gap-2 py-1.5">
          <dt className="flex items-center gap-2">{discountControl}</dt>
          <dd className="num">{f.discount > 0n ? `−${formatAmount(f.discount, f.currency)}` : "—"}</dd>
        </div>
      ) : f.discount > 0n && (
        <div className={row}><dt>{f.discountLabel ?? "Discount"}</dt><dd className="num">−{formatAmount(f.discount, f.currency)}</dd></div>
      )}
      {discountNote && <div className="pb-1 text-[12px] text-muted"><dt className="sr-only">About the discount</dt><dd>{discountNote}</dd></div>}
      {f.discount > 0n && <div className={row}><dt>Taxable subtotal</dt><dd className="num">{formatAmount(f.subtotal - f.discount, f.currency)}</dd></div>}
      {/* 179: each tax withheld, and what it is on (before tax): Withholding tax 3% on 10,000.00. Not part of the Total. */}
      {f.withheld?.rows.map((w) => (
        <div key={w.key} className={row} data-withheld-row="">
          <dt>{w.name}{w.base !== null && <> <span className="text-muted">on {formatAmount(w.base, f.currency)}</span></>}</dt>
          <dd className="num">−{formatAmount(w.amount, f.currency)}</dd>
        </div>
      ))}
      {withheldNote}
      {f.outOfScope
        ? <div className={`${row} text-muted`}><dt>Out of scope of tax</dt><dd>No tax</dd></div>
        : f.taxes.length > 0
          // Each rate's tax, and what it is on (before tax): VAT 15% on 1,000.00.
          ? f.taxes.map((g) => (
            <div key={g.id} className={row}>
              <dt>{g.name} <span className="text-muted">on {formatAmount(g.base, f.currency)}</span></dt><dd className="num">{formatAmount(g.tax, f.currency)}</dd>
            </div>
          ))
          : <div className={row}><dt>Tax</dt><dd className="num">{formatAmount(f.tax, f.currency)}</dd></div>}
      <div className="mt-1.5 flex justify-between border-t-2 border-ink pt-3 text-lg font-extrabold"><dt>{totalLabel}</dt><dd className="num">{formatMoney(f.total, f.currency)}</dd></div>
      {f.inclusive && f.tax !== 0n && <div className={small}><dt>Tax included in the amounts</dt><dd className="num">{formatAmount(f.tax, f.currency)}</dd></div>}
      {f.inBase && f.inBase.total !== null && (
        <div className={small}><dt>{totalLabel} in {f.inBase.currency}</dt><dd className="num">{formatMoney(f.inBase.total, f.inBase.currency)}</dd></div>
      )}
      {f.withheld && f.balance && <div className={row} data-withheld-less=""><dt>Less tax withheld</dt><dd className="num">−{formatAmount(f.withheld.amount, f.currency)}</dd></div>}
      {depositControl ?? (f.deposit !== undefined && f.deposit > 0n && (
        <div className={row}><dt>Deposit</dt><dd className="num">−{formatAmount(f.deposit, f.currency)}</dd></div>
      ))}
      {f.balance && <div className={`${row} font-semibold`}><dt>{f.balance.label}</dt><dd className="num">{formatMoney(f.balance.amount, f.currency)}</dd></div>}
      {f.balance && f.inBase && f.inBase.balance !== undefined && f.inBase.balance !== null && (
        <div className={small}><dt>{f.balance.label} in {f.inBase.currency}</dt><dd className="num">{formatMoney(f.inBase.balance, f.inBase.currency)}</dd></div>
      )}
      {f.withheld && !f.balance && <div className={small} data-withheld-less=""><dt>Less tax withheld</dt><dd className="num">−{formatAmount(f.withheld.amount, f.currency)}</dd></div>}
      {f.withheld && !f.balance && <div className={`${row} font-semibold`} data-withheld-rest=""><dt>{f.withheld.rest.label}</dt><dd className="num">{formatMoney(f.withheld.rest.amount, f.currency)}</dd></div>}
      {rows}
    </dl>
    {children}
    </>
  );
}

/** A saved line as the API gives it: after the document's discount, its tax worked out on what is left. */
interface SavedLine { tax_rate_id: string | null; line_subtotal: string; line_tax: string }

/**
 * Each tax code's base and tax, added up from the lines: from a saved document's lines, or from the form's while it is
 * typed. A code with no name to show (a rate this person may not list) gives none, and the box shows one Tax row.
 */
export function taxShares(lines: { taxRateId: string | null; subtotal: Scaled; tax: Scaled }[], nameOf: (id: string) => string | undefined): TaxShare[] {
  const out = new Map<string, TaxShare>();
  for (const l of lines) {
    if (!l.taxRateId) continue;
    const name = nameOf(l.taxRateId);
    if (!name) return [];
    const g = out.get(l.taxRateId) ?? { id: l.taxRateId, name, base: 0n, tax: 0n };
    g.base += l.subtotal;
    g.tax += l.tax;
    out.set(l.taxRateId, g);
  }
  return [...out.values()].filter((g) => g.tax !== 0n || g.base !== 0n);
}

/** The figures of a saved document, for DocumentTotals. `rates` names the tax codes; without it there is one Tax row. */
export function savedTotals(doc: {
  currency: string; subtotal: string; tax_total: string; total: string; lines?: SavedLine[];
  discount_total?: string | null; discount_type?: string | null; discount_value?: string | null;
  prices_include_tax?: boolean; tax_mode?: string | null; deposit_amount?: string | null;
}, rates?: { id: string; name: string }[] | null, more: Partial<Pick<TotalsFigures, "totalLabel" | "inBase" | "balance" | "withheld">> = {}): TotalsFigures {
  const discount = parse(doc.discount_total ?? "0");
  const names = new Map((rates ?? []).map((r) => [r.id, r.name]));
  return {
    currency: doc.currency,
    inclusive: doc.tax_mode ? doc.tax_mode === "inclusive" : Boolean(doc.prices_include_tax),
    outOfScope: doc.tax_mode === "out_of_scope",
    // The API keeps the subtotal after the discount (what tax is worked out on): before it, the discount is added back.
    subtotal: parse(doc.subtotal) + discount,
    discount,
    discountLabel: `Discount${doc.discount_type === "percent" && doc.discount_value ? ` (${Number(doc.discount_value)}%)` : ""}`,
    taxes: rates ? taxShares((doc.lines ?? []).map((l) => ({ taxRateId: l.tax_rate_id, subtotal: parse(l.line_subtotal), tax: parse(l.line_tax) })), (id) => names.get(id)) : [],
    tax: parse(doc.tax_total),
    total: parse(doc.total),
    deposit: doc.deposit_amount ? parse(doc.deposit_amount) : undefined,
    ...more,
  };
}

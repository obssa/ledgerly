import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { formatAmount } from "@/lib/format";
import { toString, type Scaled } from "@/lib/decimal";
import { withholdingRate } from "@/lib/payments";

/** One tax withheld on the certificate, when the document has more than one: its name, what it is on, the amount. */
export interface CertificateLine { key: string; name: string; rate: string | null; base: Scaled | null; amount: Scaled }

/**
 * The withholding certificate handed to a supplier: who withheld, from whom, on what, how much. Laid out to print. The
 * same for a payment made on bills (Pay bills), for an expense paid on the spot (172) and for a bill that carries its
 * withholding (180), where the tax is withheld when the bill is entered and the rest is still owed.
 */
export function WithholdingCertificate({ back, number, date, cancelled, company, supplier, currency, gross, base, withheld, reference, of = "payment", lines }: {
  /** Where the line above it leads back to: the payment, the expense or the bill. */
  back: { href: string; label: string };
  number: string | null | undefined;
  date: string;
  /** Said in large letters when the payment was reversed or the expense voided. */
  cancelled?: string | null;
  company: { legal_name: string; tin?: string | null; address_line1?: string | null; city?: string | null };
  supplier: { name: string; tax_id?: string | null } | null | undefined;
  currency: string;
  /** What was due before the tax was withheld; the supplier was paid this less the tax. */
  gross: Scaled;
  /** Before VAT: what the tax is on (the API's WithholdingBase). */
  base: Scaled;
  withheld: Scaled;
  reference?: string | null;
  /** What the tax was withheld from: a payment (an expense is paid on the spot), or a bill still to be paid. */
  of?: "payment" | "bill";
  /** Each tax withheld, when there is more than one: listed in place of the one Rate row. */
  lines?: CertificateLine[];
}) {
  const address = [company.address_line1, company.city].filter(Boolean).join(", ");
  const bill = of === "bill";
  const several = lines && lines.length > 1 ? lines : null;
  return (
    <>
      <p className="mb-4 mt-7 text-[13px] text-muted print:hidden">
        <Link href={back.href} className="hover:underline">{back.label}</Link> / Withholding certificate. Print it from the browser (Ctrl+P) and sign it.
      </p>
      <section aria-label="Withholding certificate" className="max-w-[760px] rounded-[14px] border-2 border-ink bg-surface p-6 print:border print:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-[20px] font-extrabold">Withholding tax certificate</h1>
          <div className="text-right text-[13px] text-muted">No. <span className="num font-semibold text-ink">{number ?? "—"}</span><br />Date <span className="num font-semibold text-ink"><Dt v={date} /></span></div>
        </div>
        {cancelled && <p className="mt-3 text-[15px] font-extrabold uppercase tracking-wide text-bad">{cancelled}</p>}
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <div className="text-[12px] font-bold uppercase tracking-wide text-muted">Withholding agent</div>
            <div className="mt-1 text-[15px] font-bold">{company.legal_name}</div>
            <div className="text-[14px]">TIN <span className="num">{company.tin ?? "—"}</span></div>
            {address && <div className="text-[13px] text-muted">{address}</div>}
          </div>
          <div>
            <div className="text-[12px] font-bold uppercase tracking-wide text-muted">Withheld from</div>
            <div className="mt-1 text-[15px] font-bold">{supplier?.name ?? "—"}</div>
            <div className="text-[14px]">TIN <span className="num">{supplier?.tax_id ?? "—"}</span></div>
          </div>
        </div>
        <table className="tbl mt-6">
          <tbody>
            <tr><th scope="row" className="text-left">{bill ? "Amount of the bill, before withholding" : "Amount of the payment, before withholding"}</th><td className="num text-right">{currency} {formatAmount(toString(gross))}</td></tr>
            {base !== gross && <tr><th scope="row" className="text-left">Of which before VAT: the amount the tax is on</th><td className="num text-right">{currency} {formatAmount(toString(base))}</td></tr>}
            {several
              ? several.map((l) => (
                <tr key={l.key} data-certificate-line="">
                  <th scope="row" className="text-left font-normal">{l.name}{l.base !== null && <> <span className="text-muted">on {currency} {formatAmount(toString(l.base))}</span></>}</th>
                  <td className="num text-right">{currency} {formatAmount(toString(l.amount))}</td>
                </tr>
              ))
              : <tr><th scope="row" className="text-left">Rate</th><td className="num text-right">{withholdingRate(withheld, base)}%</td></tr>}
            <tr className="border-t-2 border-ink font-bold"><th scope="row" className="text-left">Tax withheld</th><td className="num text-right">{currency} {formatAmount(toString(withheld))}</td></tr>
            <tr><th scope="row" className="text-left">{bill ? "Payable to the supplier" : "Paid to the supplier"}</th><td className="num text-right">{currency} {formatAmount(toString(gross - withheld))}</td></tr>
          </tbody>
        </table>
        {reference && <p className="mt-3 text-[13px] text-muted">For: {reference}</p>}
        <p className="mt-4 text-[13px]">The tax above was withheld from this {bill ? "bill" : "payment"} and is paid to the tax authority for the supplier&apos;s account.</p>
        <div className="mt-12 flex flex-wrap justify-between gap-6">
          <div className="w-[220px] border-t border-ink pt-1 text-center text-[13px] text-muted">For the withholding agent: name and signature</div>
          <div className="w-[160px] border-t border-ink pt-1 text-center text-[13px] text-muted">Stamp</div>
        </div>
      </section>
    </>
  );
}

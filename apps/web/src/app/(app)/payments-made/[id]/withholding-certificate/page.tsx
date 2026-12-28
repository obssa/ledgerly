import { notFound } from "next/navigation";
import { WithholdingCertificate } from "@/components/WithholdingCertificate";
import { getCompanySettings, getPaymentMade } from "@/lib/data";
import { parse } from "@/lib/decimal";

export const metadata = { title: "Withholding certificate" };

/** The withholding certificate handed to a supplier: who withheld, from whom, on what, how much. Laid out to print. */
export default async function WithholdingCertificatePage({ params }: PageProps<"/payments-made/[id]/withholding-certificate">) {
  const { id } = await params;
  const [payment, company] = await Promise.all([getPaymentMade(id), getCompanySettings()]);
  if (!payment || payment.withholding === "0.00") notFound();
  const withheld = parse(payment.withholding);
  const gross = parse(payment.amount) + withheld;
  // Withholding is on the price before VAT: the base is that of what was paid (the API's WithholdingBase), and the rate
  // is the tax over it. Without the base (an older API), the payment itself.
  const base = payment.withholding_base ? parse(payment.withholding_base.base) : gross;

  return (
    <WithholdingCertificate back={{ href: `/payments-made/${encodeURIComponent(payment.id)}`, label: "Payment made" }}
      number={payment.withholding_certificate} date={payment.payment_date} cancelled={payment.status === "reversed" ? "Cancelled: the payment was reversed" : null}
      company={company} supplier={payment.contact} currency={payment.currency} gross={gross} base={base} withheld={withheld} reference={payment.reference} />
  );
}

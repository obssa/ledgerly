import { notFound } from "next/navigation";
import { WithholdingCertificate } from "@/components/WithholdingCertificate";
import { getBill, getCompanySettings } from "@/lib/data";
import { parse } from "@/lib/decimal";
import { certificateLines } from "@/lib/documentWithholding";

export const metadata = { title: "Withholding certificate" };

/**
 * 180: the withholding certificate for the tax withheld from a supplier on a bill that carries it, as for an expense
 * and for a payment on bills: the bill's total before the tax, what the tax is on (before VAT), the tax withheld and
 * what is payable to the supplier. Not for a draft (nothing is withheld yet) nor for a supplier credit.
 */
export default async function BillWithholdingCertificatePage({ params }: PageProps<"/bills/[id]/withholding-certificate">) {
  const { id } = await params;
  const [bill, company] = await Promise.all([getBill(id), getCompanySettings()]);
  if (!bill || bill.type !== "bill" || !bill.withholding || parse(bill.withholding) <= 0n || ["draft", "awaiting_approval"].includes(bill.status)) notFound();
  const withheld = parse(bill.withholding);
  const gross = parse(bill.total);
  // What its one withholding line is worked out on, as it was entered. With several lines: the base the API gives
  // (WithholdingBase::ofDocuments); without it, the subtotal before VAT.
  const lines = bill.withholdings ?? [];
  const entered = lines.length === 1 && lines[0].base !== null ? parse(lines[0].base) : null;
  const base = entered ?? (bill.withholding_base ? parse(bill.withholding_base.base) : parse(bill.subtotal));

  return (
    <WithholdingCertificate back={{ href: `/bills/${encodeURIComponent(bill.id)}`, label: "Bill" }} of="bill"
      number={bill.withholding_certificate} date={bill.issue_date} cancelled={bill.status === "void" ? "Cancelled: the bill was voided" : null}
      company={company} supplier={bill.contact} currency={bill.currency} gross={gross} base={base} withheld={withheld} reference={bill.reference ?? bill.number}
      lines={certificateLines(lines)} />
  );
}

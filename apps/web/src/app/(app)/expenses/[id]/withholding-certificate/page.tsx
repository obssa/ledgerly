import { notFound } from "next/navigation";
import { WithholdingCertificate } from "@/components/WithholdingCertificate";
import { getCompanySettings, getExpense } from "@/lib/data";
import { parse } from "@/lib/decimal";
import { certificateLines } from "@/lib/documentWithholding";

export const metadata = { title: "Withholding certificate" };

/**
 * 172: the withholding certificate for the tax withheld from a supplier on an expense paid on the spot, as for a payment
 * on bills: the expense's total before the tax, what the tax is on (before VAT), the tax withheld and what was paid.
 */
export default async function ExpenseWithholdingCertificatePage({ params }: PageProps<"/expenses/[id]/withholding-certificate">) {
  const { id } = await params;
  const [expense, company] = await Promise.all([getExpense(id), getCompanySettings()]);
  if (!expense || !expense.withholding || parse(expense.withholding) <= 0n || expense.status === "draft") notFound();
  const withheld = parse(expense.withholding);
  const gross = parse(expense.total);
  // 179: what its one withholding line is worked out on, as it was entered. With several lines (or none, before lines
  // were kept): the base the API gives (WithholdingBase::ofDocuments); without it, the subtotal before VAT.
  const lines = expense.withholdings ?? [];
  const entered = lines.length === 1 && lines[0].base !== null ? parse(lines[0].base) : null;
  const base = entered ?? (expense.withholding_base ? parse(expense.withholding_base.base) : parse(expense.subtotal));

  return (
    <WithholdingCertificate back={{ href: `/expenses/${encodeURIComponent(expense.id)}`, label: "Expense" }}
      number={expense.withholding_certificate} date={expense.issue_date} cancelled={expense.status === "void" ? "Cancelled: the expense was voided" : null}
      company={company} supplier={expense.contact} currency={expense.currency} gross={gross} base={base} withheld={withheld} reference={expense.reference}
      lines={certificateLines(lines)} />
  );
}

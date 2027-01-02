import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getAttachments, getExpenseClaim, getRecordHistory } from "@/lib/data";
import { parse, toString } from "@/lib/decimal";
import { formatAmount, formatMoney } from "@/lib/format";
import { StampLine } from "@/components/RecordStamp";
import { menu, menus } from "@/lib/documentActions";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { PageActionButton, PageActions } from "@/components/document/PageActions";
import { activityTab, filesTab, railTabs } from "@/components/document/tabs";
import { submitExpenseClaim } from "../actions";
import { CLAIM_STATUS } from "../status";
import { Cur } from "@/components/CompanyCurrency";

export const metadata = { title: "Expense claim" };

/**
 * One expense claim (083): its receipts and, beside them, what is still to be paid, its history and the photos of the
 * receipts. A draft is sent for approval from the header; whoever approves bills reviews it as a bill.
 */
export default async function ExpenseClaimPage({ params, searchParams }: PageProps<"/expense-claims/[id]">) {
  const [{ id }, { attachment }] = await Promise.all([params, searchParams]);
  const [claim, history, files] = await Promise.all([getExpenseClaim(id), getRecordHistory("expense_claim", id), getAttachments("expense_claim", id)]);
  if (!claim) notFound();
  const status = CLAIM_STATUS[claim.status] ?? { label: claim.status, tone: "neutral" as const };
  const approved = ["posted", "part_paid", "paid"].includes(claim.status);
  const taxed = (claim.lines ?? []).some((l) => Number(l.line_tax) !== 0);
  const tax = toString((claim.lines ?? []).reduce((t, l) => t + parse(l.line_tax), 0n));

  // 163: mileage and allowance lines read as what they count times the rate, e.g. "120 km × 12.50".
  const counted = (l: NonNullable<typeof claim.lines>[number]) => l.claim_kind
    ? `${formatAmount(l.quantity).replace(/\.00$/, "")} ${l.claim_kind === "mileage" ? "km" : Number(l.quantity) === 1 ? "day" : "days"} × ${formatAmount(l.unit_price)}`
    : null;
  const primary = claim.can?.submit
    ? <PageActionButton name="submit" fields={{ id: claim.id }} label="Send for approval" busy="Sending…" />
    : claim.can?.approve ? <Link href={`/bills/${encodeURIComponent(claim.id)}`} className="btn btn-primary">Review and approve it as a bill</Link>
    : undefined;
  const tabs = railTabs(
    activityTab(claim.id, history),
    filesTab("expense_claim", claim.id, files, { canAdd: Boolean(claim.can?.attach), flag: attachment }),
  );

  return (
    <PageActions actions={{ submit: submitExpenseClaim }}>
      <DocumentHeader
        crumbs={<>{claim.contact.name}</>}
        title={<>Expense claim of <span className="num"><Dt v={claim.issue_date} /></span></>}
        status={<Pill tone={status.tone}>{status.label}</Pill>}
        primary={primary}
        menus={menus(
          menu("Change", Boolean(claim.can?.edit) && { kind: "link", label: "Change the claim", href: `/expense-claims/${encodeURIComponent(claim.id)}/edit` }),
          menu("Print", { kind: "print", label: "Print", title: `Expense claim ${claim.contact.name}` }),
        )}
      />
      <StampLine history={history} />
      {claim.status === "awaiting_approval" && !claim.can?.approve && (
        <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">Waiting for someone who approves bills.</p>
      )}

      <DocumentColumns rail={
        <DocumentRail tabs={tabs} open={typeof attachment === "string" ? "files" : undefined} label="More about this claim"
          summary={
            <DocumentSummary currency={claim.currency}
              summary={{
                open: approved ? { label: "Still to be paid", amount: claim.amount_due } : { label: "Claimed", amount: claim.total },
                rows: approved ? [{ label: "Claimed", amount: claim.total }] : taxed ? [{ label: "Tax included", amount: tax }] : [],
                idle: claim.status === "void" ? "void" : null,
                total: claim.total,
              }}
              facts={approved ? <>To {claim.contact.name}</> : claim.status === "draft" ? <>Not sent for approval yet</> : undefined} />
          } />
      }>
        <Card className="min-w-0" label="What is claimed">
          {claim.notes && <p className="mb-3 text-sm">{claim.notes}</p>}
          <div className="overflow-x-auto">
            <table className="tbl">
              {/* Each receipt's amount includes its tax: the tax taken out of it, and what is left before tax. */}
              <thead><tr><th scope="col">What it was</th><th scope="col" className="!text-right">Net<Cur code={claim.currency} /></th><th scope="col" className="!text-right">Tax included<Cur code={claim.currency} /></th><th scope="col" className="!text-right">Paid<Cur code={claim.currency} /></th></tr></thead>
              <tbody>
                {(claim.lines ?? []).map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}{counted(l) && <span className="num block text-[12px] text-muted">{l.claim_kind === "mileage" ? "Mileage" : "Daily allowance"}: {counted(l)}</span>}</td>
                    <td className="num text-right">{formatAmount(l.line_subtotal)}</td><td className="num text-right">{formatAmount(l.line_tax)}</td>
                    <td className="num text-right">{formatAmount(toString(parse(l.line_subtotal) + parse(l.line_tax)))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex justify-between border-t-2 border-ink pt-2 text-lg font-extrabold"><span>Claimed</span><span className="num">{formatMoney(claim.total, claim.currency)}</span></div>
          {taxed && <p className="mt-1 flex justify-between text-[13px] text-muted"><span>Tax included</span><span className="num">{formatAmount(tax)}</span></p>}
        </Card>
      </DocumentColumns>
      <BarSpace />
    </PageActions>
  );
}

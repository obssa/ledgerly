import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import type { PurchaseRequisition } from "@/lib/api";
import { getCompanyDay, getRequisition, getRequisitionOptions } from "@/lib/data";
import { InvoiceForm } from "../../../invoices/new/InvoiceForm";

export const metadata = { title: "Edit purchase requisition" };

/** The requisition as the purchase form edits it: its lines with their accounts, taxes and dimensions. */
function asDraft(r: PurchaseRequisition, today: string) {
  return {
    id: r.id, status: r.status, number: r.number, contact: { id: r.contact_id ?? "", name: r.supplier_name ?? "", tax_id: null },
    // A requisition has no date of its own: today's, for the exchange rate the form looks up.
    issue_date: today, due_date: null, currency: r.currency, fx_rate: r.fx_rate, tax_mode: r.tax_mode, class_id: r.class_id, location_id: r.location_id,
    notes: r.notes, purpose: r.reason, needed_by: r.needed_by,
    lines: r.lines.map((l) => ({ line_no: l.line_no, description: l.description, quantity: l.quantity, unit_price: l.unit_price, discount_rate: "0",
      tax_rate_id: l.tax_rate_id, account_id: l.account_id ?? "", item_id: l.item_id, project_id: l.project_id, class_id: l.class_id, location_id: l.location_id,
      line_subtotal: l.line_subtotal, line_tax: l.line_tax })),
  };
}

/** A draft changed by the person who wrote it (132); anything else opens its page. */
export default async function EditRequisitionPage({ params }: PageProps<"/purchase-requisitions/[id]/edit">) {
  const { id } = await params;
  const [r, options, day] = await Promise.all([getRequisition(id), getRequisitionOptions(), getCompanyDay()]);
  if (!r) notFound();
  if (!r.can.edit || !options) redirect(`/purchase-requisitions/${encodeURIComponent(id)}`);
  return (
    <>
      <PageTitle crumbs="Edit" title={<>Edit purchase requisition <span className="num">{r.number}</span> <Pill>Draft</Pill></>} />
      <InvoiceForm options={options} kind="purchase_requisition" draft={asDraft(r, day.today)} />
    </>
  );
}

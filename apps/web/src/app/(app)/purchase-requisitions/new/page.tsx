import { redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getRequisitionOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";

export const metadata = { title: "New purchase requisition" };

/** A new requisition (132): the purchase form, with what it is for and when it is needed; saved as a draft or submitted. */
export default async function NewRequisitionPage() {
  const options = await getRequisitionOptions();
  if (!options) redirect("/no-access");
  return (
    <>
      <PageTitle crumbs="New" title={<>New purchase requisition <FormValue field="number" initial={suggestedNumber(options, "purchase_requisition")} /> <Pill>Draft</Pill></>} />
      <InvoiceForm options={options} kind="purchase_requisition" />
    </>
  );
}

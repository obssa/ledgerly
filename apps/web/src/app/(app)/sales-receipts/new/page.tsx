import { PageTitle } from "@/components/ui";
import { getSalesReceiptOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";

export const metadata = { title: "New cash sale" };

export default async function NewSalesReceiptPage({ searchParams }: PageProps<"/sales-receipts/new">) {
  const q = await searchParams;
  const again = againKey(q);   // another after each Save and new: the form opens empty, with the next number
  const options = await getSalesReceiptOptions();

  return (
    <>
      <PageTitle title={<>Record a cash sale <FormValue key={again} field="number" initial={suggestedNumber(options, "sales_receipt")} /></>} actions={<CustomizeFormLink />} />
      <SavedNote kind="sales_receipt" query={q} />
      <InvoiceForm key={again} options={options} kind="sales_receipt" />
    </>
  );
}

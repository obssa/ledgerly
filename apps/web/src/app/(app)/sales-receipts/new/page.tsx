import { PageTitle } from "@/components/ui";
import { getSalesReceiptOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";

export const metadata = { title: "New cash sale" };

export default async function NewSalesReceiptPage() {
  const options = await getSalesReceiptOptions();

  return (
    <>
      <PageTitle title={<>Record a cash sale <FormValue field="number" initial={suggestedNumber(options, "sales_receipt")} /></>} actions={<CustomizeFormLink />} />
      <InvoiceForm options={options} kind="sales_receipt" />
    </>
  );
}

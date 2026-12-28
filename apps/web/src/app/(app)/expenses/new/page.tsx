import { PageTitle } from "@/components/ui";
import { getExpenseOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";

export const metadata = { title: "New expense" };

export default async function NewExpensePage() {
  const options = await getExpenseOptions();

  return (
    <>
      <PageTitle title={<>Record an expense <FormValue field="number" initial={suggestedNumber(options, "expense")} /></>} actions={<CustomizeFormLink />} />
      <InvoiceForm options={options} kind="expense" />
    </>
  );
}

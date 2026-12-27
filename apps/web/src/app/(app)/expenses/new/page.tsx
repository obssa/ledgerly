import { PageTitle } from "@/components/ui";
import { getExpenseOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";

export const metadata = { title: "New expense" };

export default async function NewExpensePage() {
  const options = await getExpenseOptions();

  return (
    <>
      <PageTitle title={<>Record an expense <FormValue field="number" initial={suggestedNumber(options, "expense")} /></>} />
      <InvoiceForm options={options} kind="expense" />
    </>
  );
}

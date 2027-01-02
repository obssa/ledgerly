import { PageTitle } from "@/components/ui";
import { getExpenseOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";

export const metadata = { title: "New expense" };

export default async function NewExpensePage({ searchParams }: PageProps<"/expenses/new">) {
  const q = await searchParams;
  const again = againKey(q);   // another after each Save and new: the form opens empty, with the next number
  const options = await getExpenseOptions();

  return (
    <>
      <PageTitle title={<>Record an expense <FormValue key={again} field="number" initial={suggestedNumber(options, "expense")} /></>} actions={<CustomizeFormLink />} />
      <SavedNote kind="expense" query={q} />
      <InvoiceForm key={again} options={options} kind="expense" />
    </>
  );
}

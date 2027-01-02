import { PageTitle, Pill } from "@/components/ui";
import { getInvoiceOptions } from "@/lib/data";
import { InvoiceForm } from "./InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  const q = await searchParams;
  const { customer } = q;
  const again = againKey(q);   // another after each Save and new: the form opens empty, with the next number
  const options = await getInvoiceOptions();

  return (
    <>
      <PageTitle title={<>New invoice <FormValue key={again} field="number" initial={suggestedNumber(options, "invoice")} /> <Pill>Draft</Pill></>} actions={<CustomizeFormLink />} />
      <SavedNote kind="invoice" query={q} />
      <InvoiceForm key={again} options={options} contactId={typeof customer === "string" && /^[0-9a-f-]{36}$/i.test(customer) ? customer : undefined} />
    </>
  );
}

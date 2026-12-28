import { PageTitle, Pill } from "@/components/ui";
import { getInvoiceOptions } from "@/lib/data";
import { InvoiceForm } from "./InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { suggestedNumber } from "@/lib/numbering";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  const { customer } = await searchParams;
  const options = await getInvoiceOptions();

  return (
    <>
      <PageTitle title={<>New invoice <FormValue field="number" initial={suggestedNumber(options, "invoice")} /> <Pill>Draft</Pill></>} actions={<CustomizeFormLink />} />
      <InvoiceForm options={options} contactId={typeof customer === "string" && /^[0-9a-f-]{36}$/i.test(customer) ? customer : undefined} />
    </>
  );
}

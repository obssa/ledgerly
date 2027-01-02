import { PageTitle, Pill } from "@/components/ui";
import { getBillOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { FormValue } from "@/components/entry/FormValue";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";

export const metadata = { title: "New bill" };

export default async function NewBillPage({ searchParams }: PageProps<"/bills/new">) {
  // Opened from a supplier's page (New bill there): the bill starts with that supplier chosen.
  const q = await searchParams;
  const { supplier } = q;
  const again = againKey(q);   // another after each Save and new: the form opens empty
  const options = await getBillOptions();

  return (
    <>
      <PageTitle title={<>New bill <FormValue key={again} field="reference" /> <Pill>Draft</Pill></>} actions={<CustomizeFormLink />} />
      <SavedNote kind="bill" query={q} />
      <InvoiceForm key={again} options={options} kind="bill" contactId={typeof supplier === "string" && /^[0-9a-f-]{36}$/i.test(supplier) ? supplier : undefined} />
    </>
  );
}

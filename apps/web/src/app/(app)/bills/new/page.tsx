import { PageTitle, Pill } from "@/components/ui";
import { getBillOptions } from "@/lib/data";
import { InvoiceForm } from "../../invoices/new/InvoiceForm";

export const metadata = { title: "New bill" };

export default async function NewBillPage({ searchParams }: PageProps<"/bills/new">) {
  // Opened from a supplier's page (New bill there): the bill starts with that supplier chosen.
  const { supplier } = await searchParams;
  const options = await getBillOptions();

  return (
    <>
      <PageTitle title={<>New bill <Pill>Draft</Pill></>} />
      <InvoiceForm options={options} kind="bill" contactId={typeof supplier === "string" && /^[0-9a-f-]{36}$/i.test(supplier) ? supplier : undefined} />
    </>
  );
}

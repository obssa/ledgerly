import { Card, PageTitle } from "@/components/ui";
import { FormValue } from "@/components/entry/FormValue";
import { getItemAccounts, getOpeningStockChoices, getSupplierChoices } from "@/lib/data";
import { ItemForm } from "../ItemForms";

export const metadata = { title: "New product or service" };

export default async function NewItemPage() {
  const [suppliers, accounts, stock] = await Promise.all([getSupplierChoices(), getItemAccounts(), getOpeningStockChoices()]);
  return (
    <>
      <PageTitle title={<>New product or service <FormValue name="name" className="font-semibold text-muted" prefix="· " /></>} />
      <Card label="New product or service"><ItemForm suppliers={suppliers} accounts={accounts} stock={stock} /></Card>
    </>
  );
}

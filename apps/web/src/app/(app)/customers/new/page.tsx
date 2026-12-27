import { Card, PageTitle } from "@/components/ui";
import { FormValue } from "@/components/entry/FormValue";
import { getCompanyCountry, getPaymentTerms, getPriceListChoices } from "@/lib/data";
import { CustomerForm } from "../CustomerForm";

export const metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  const [priceLists, terms, country] = await Promise.all([getPriceListChoices(), getPaymentTerms(true), getCompanyCountry()]);
  return (
    <>
      <PageTitle title={<>New customer <FormValue name="name" className="font-semibold text-muted" prefix="· " /></>} />
      <Card label="New customer">
        <CustomerForm priceLists={priceLists} terms={terms} companyCountry={country} />
      </Card>
    </>
  );
}

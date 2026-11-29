import { Card, PageTitle } from "@/components/ui";
import { getCompanyCountry, getPaymentTerms, getPriceListChoices } from "@/lib/data";
import { CustomerForm } from "../CustomerForm";

export const metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  const [priceLists, terms, country] = await Promise.all([getPriceListChoices(), getPaymentTerms(true), getCompanyCountry()]);
  return (
    <>
      <PageTitle title="New customer" />
      <Card className="max-w-[900px]" label="New customer">
        <CustomerForm priceLists={priceLists} terms={terms} companyCountry={country} />
      </Card>
    </>
  );
}

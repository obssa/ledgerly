import { Card, PageTitle } from "@/components/ui";
import { isDemoMode } from "@/lib/api";
import { getCompanyCountry, getCostAccounts, getPaymentTerms } from "@/lib/data";
import { SupplierForm } from "../SupplierForm";

export const metadata = { title: "New supplier" };

export default async function NewSupplierPage() {
  const [accounts, terms, country] = await Promise.all([getCostAccounts(), getPaymentTerms(true), getCompanyCountry()]);

  return (
    <>
      <PageTitle title="New supplier" />
      <Card className="max-w-[900px]" label="New supplier">
        <SupplierForm accounts={accounts.accounts} above={accounts.above} terms={terms} canAddAccount={!isDemoMode()} companyCountry={country} />
      </Card>
    </>
  );
}

import { Card, PageTitle } from "@/components/ui";
import { getCompanySettings } from "@/lib/data";
import { getSession } from "@/lib/session";
import { CompanyProfileForm } from "./SettingsForms";
import { LogoCard } from "./LogoCard";
import { DemoBooks } from "./DemoBooks";

export const metadata = { title: "Company settings" };

/**
 * Settings, Company tab (QuickBooks: Account and settings, Company): the company's name, registration, contact
 * details and logo. The other parts of the settings each have their own tab (lib/navigation.ts, ADMIN). Every member
 * can read them; an owner or admin changes them (the API refuses anyone else anyway).
 */
export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { logo } = await searchParams;
  const settings = await getCompanySettings();
  const { demo } = await getSession();   // the demo role's label: the demo's own buttons are its owner's
  // The same two buttons for the owners of a test company (104), which is real books, not the demo.
  const booksButtons = demo === "Owner" ? "demo" : settings.can.test_books ? "test" : null;

  return (
    <>
      <PageTitle title="Company" />
      {!settings.demo && (!settings.tin || !settings.phone) && (
        <p role="status" className="mb-4 max-w-[1100px] rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          Add the company&apos;s {settings.options.tax_id_label} and phone below: both are required and printed on every invoice.
        </p>
      )}

      <div className="flex max-w-[1100px] flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Company details">
          <h2 className="text-[19px] font-bold">Company details</h2>
          <p className="mb-5 mt-1.5 max-w-[640px] text-sm text-muted">
            The name, registration and contact details printed on your invoices, quotes and statements.
          </p>
          <CompanyProfileForm settings={settings} />
        </Card>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          {booksButtons && <DemoBooks kind={booksButtons} />}
          <LogoCard hasLogo={Boolean(settings.has_logo)} manage={settings.can.manage} flag={typeof logo === "string" ? logo : undefined} />

          {!settings.demo && (
            <Card label="Company data">
              <h2 className="text-[19px] font-bold">Company data</h2>
              <p className="mt-1.5 text-sm text-muted">
                Everything the company keeps in Evenbooks, as CSV files in one ZIP: to keep a copy or take your books
                elsewhere. Owners and admins.
              </p>
              {/* A plain link: the answer is a file, not a page. */}
              <a href="/settings/export" className="btn mt-4" download>Download all company data</a>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

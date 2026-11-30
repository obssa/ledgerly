import { Card, PageTitle } from "@/components/ui";
import { getCompanySettings, getPaymentTerms } from "@/lib/data";
import { SalesSettingsForm, TermsPanel } from "../SettingsForms";

export const metadata = { title: "Sales settings" };

/**
 * Settings, Sales tab (QuickBooks: Sales): how invoices look on paper and as PDF files, payment reminders, interest
 * on late payment, and the Terms list (used by bills too).
 */
export default async function SalesSettingsPage() {
  const [settings, terms] = await Promise.all([getCompanySettings(), getPaymentTerms(true)]);

  return (
    <>
      <PageTitle title="Sales" />

      <div className="flex max-w-[1100px] flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Invoices and reminders">
          <h2 className="text-[19px] font-bold">Invoices and reminders</h2>
          <p className="mb-5 mt-1.5 max-w-[640px] text-sm text-muted">
            What customers see on an invoice, and what happens when one is paid late.
          </p>
          <SalesSettingsForm settings={settings} />
        </Card>

        <div id="terms" className="min-w-0 flex-[1_1_300px] scroll-mt-20">
          <Card label="Terms">
            <h2 className="text-[19px] font-bold">Terms</h2>
            <p className="mt-1.5 text-sm text-muted">
              The terms customers and suppliers are on. A term sets the due date of an invoice or bill from its date; the due date can still be changed on the document.
            </p>
            <TermsPanel settings={settings} terms={terms} />
          </Card>
        </div>
      </div>
    </>
  );
}

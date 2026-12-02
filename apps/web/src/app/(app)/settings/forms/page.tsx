import { Card, PageTitle } from "@/components/ui";
import { getCompanySettings, getNumbering } from "@/lib/data";
import { todayIn } from "@/lib/dates";
import { numberStems } from "@/lib/numbering";
import { FormContentPanel, NumberingPanel } from "../SettingsForms";

export const metadata = { title: "Form settings" };

/**
 * Settings, Forms tab (QuickBooks: Sales and Expenses, form content and custom transaction numbers): the fields the
 * sales and purchase forms show, class and location tracking, custom fields, and how each document is numbered.
 */
export default async function FormSettingsPage() {
  const [settings, numbering] = await Promise.all([getCompanySettings(), getNumbering()]);
  // A document dated today, numbered each way: the examples beside each row.
  const stems = numberStems(todayIn(settings.timezone), settings.calendar, settings.fiscal_year_start_month);

  return (
    <>
      <PageTitle title="Forms" />

      <div className="flex max-w-[1100px] flex-col gap-4">
        <Card label="Customize forms">
          <h2 id="form-content" className="scroll-mt-20 text-[19px] font-bold">Customize forms</h2>
          <p className="mt-1.5 text-sm text-muted">
            The fields invoices, quotes and cash sales (sales forms) and bills, expenses and orders to suppliers (purchase forms) show, as in QuickBooks.
          </p>
          <FormContentPanel settings={settings} />
        </Card>

        <Card label="Numbering">
          <h2 id="numbering" className="scroll-mt-20 text-[19px] font-bold">Numbering</h2>
          <p className="mt-1.5 text-sm text-muted">
            A document is numbered when it is saved: the next in the sequence, or a number a person types (each number once).
            A draft deleted later leaves a gap.
          </p>
          <NumberingPanel settings={settings} numbering={numbering} stems={stems} />
        </Card>
      </div>
    </>
  );
}

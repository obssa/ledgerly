import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getCompanySettings, getDimensions } from "@/lib/data";
import { DimensionsPanel } from "../SettingsForms";

export const metadata = { title: "Tracking" };

/**
 * Settings, Tracking tab (Advanced, Categories, and Projects): the branches, departments and projects
 * transactions are tagged with, so reports can be cut by them.
 */
export default async function TrackingSettingsPage() {
  const [settings, dimensions] = await Promise.all([getCompanySettings(), getDimensions()]);

  return (
    <>
      <PageTitle title="Tracking" />

      <Card className="max-w-[760px]" label="Locations, classes and projects">
        <h2 className="text-[19px] font-bold">Locations, classes and projects</h2>
        <p className="mt-1.5 text-sm text-muted">
          Tag transactions with a branch, department or project to see reports for each. Classes and locations show on invoices, bills,
          credit notes and the other forms once tracking is on under{" "}
          <Link href="/settings/forms#form-content" className="font-semibold text-primary hover:underline">Forms</Link> (Track classes,
          Track locations); a new one can also be added there, from the form. Bank deposits and journal entries show them on their lines
          without it, and a column can be taken off either form on the same page.
        </p>
        <p className="mt-2 text-[13px] font-semibold text-muted">Each change here is saved as you make it: Add, and Turn on or off, need no other save.</p>
        <DimensionsPanel settings={settings} dimensions={dimensions} />
      </Card>
    </>
  );
}

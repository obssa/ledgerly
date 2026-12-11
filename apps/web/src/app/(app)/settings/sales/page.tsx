import { Card, PageTitle } from "@/components/ui";
import { getBankAccounts, getCompanySettings, getPaymentTerms } from "@/lib/data";
import type { BankAccount } from "@/lib/api";
import { SalesSettingsForm, TermsPanel, type PayWay } from "../SettingsForms";

export const metadata = { title: "Sales settings" };

/**
 * Settings, Sales tab (Sales): how invoices look on paper and as PDF files, delivery notes (153), payment reminders, interest
 * on late payment, and the Terms list (used by bills too).
 */
export default async function SalesSettingsPage() {
  const [settings, terms, accounts] = await Promise.all([
    getCompanySettings(), getPaymentTerms(true),
    // A role that cannot see Banking still sets the invoice up: it types the details instead.
    getBankAccounts().then((r) => r.data, () => [] as BankAccount[]),
  ]);
  const holder = settings.legal_name || settings.trading_name || "";
  const ways: PayWay[] = accounts.flatMap((a): PayWay[] => {
    const d = a.bank_details ?? {};
    if (!a.is_active) return [];
    if (a.kind === "bank" && d.bank_name && d.account_number) {
      return [{ id: a.id, label: `${d.bank_name} ··${d.account_number.slice(-4)}`,
        text: `${d.bank_name}${d.branch ? `, ${d.branch} branch` : ""}, account ${d.account_number}${holder ? `, ${holder}` : ""}. Quote the invoice number.` }];
    }
    if (a.kind === "mobile_money" && d.provider && d.wallet_number) {
      return [{ id: a.id, label: `${d.provider} ··${d.wallet_number.slice(-4)}`,
        text: `${d.provider} ${d.wallet_number}${holder ? `, ${holder}` : ""}. Quote the invoice number.` }];
    }
    return [];
  });

  return (
    <>
      <PageTitle title="Sales" />

      <div className="flex max-w-[1100px] flex-col gap-4">
        <Card label="Invoices and reminders">
          <h2 className="text-[19px] font-bold">Invoices and reminders</h2>
          <p className="mb-5 mt-1.5 max-w-[640px] text-sm text-muted">
            What customers see on an invoice, how goods go out, and what happens when one is paid late.
          </p>
          <SalesSettingsForm settings={settings} ways={ways} />
        </Card>

        <div id="terms" className="scroll-mt-20">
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

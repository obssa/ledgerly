import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getCompanyCountry } from "@/lib/data";

export const metadata = { title: "E-invoicing" };

/**
 * Tax › E-invoicing: what works today and what waits on the tax authority, without promising more. Posting an invoice or
 * a cash sale queues it for the authority (each one shows its status); in Ethiopia the queue waits for the Ministry of
 * Revenue to publish its specification and authorise software (the API's EthiopiaMorConnector). Nothing to set up yet.
 */
export default async function EInvoicingPage() {
  const country = await getCompanyCountry();

  return (
    <>
      <PageTitle title="E-invoicing" />
      <div className="grid max-w-[900px] gap-4">
        <Card label="What works today">
          <h2 className="text-[15px] font-bold">What works today</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
            <li>
              {country === "ET" ? "Posting" : "Where Evenbooks supports your country's e-invoicing, such as Ethiopia, posting"} an invoice, a credit note or a cash
              sale puts it in the queue for the tax authority. Posting works as before: the invoice is in your books at once.
            </li>
            <li>
              Each invoice shows where it stands: in the <strong>E-invoice</strong> column of <Link href="/invoices" className="underline">Invoices</Link> and
              on the invoice itself. <strong>Queued</strong> is waiting to go; <strong>Cleared</strong> is registered by the authority, with its number;
              <strong> Rejected</strong> gives the authority&apos;s reason.
            </li>
            <li>An invoice the authority has registered cannot be voided: it is corrected with a credit note.</li>
          </ul>
        </Card>
        <Card label="What is not running yet">
          <h2 className="text-[15px] font-bold">What is not running yet</h2>
          {country === "ET" ? (
            <p className="mt-2 text-sm">
              Ethiopia&apos;s Ministry of Revenue has not yet published the technical specification and schedule for its Electronic Invoice Registration
              System, and has not authorised Evenbooks to connect. Until it does, your invoices stay <strong>Queued</strong>: they are not registered
              and get no registration number. Keep issuing and printing invoices as you do now.
            </p>
          ) : (
            <p className="mt-2 text-sm">
              A connection to the tax authority is built country by country. Where there is none for your country yet, invoices post to your books
              as usual and show no e-invoice status.
            </p>
          )}
          <p className="mt-2 text-sm">There is no tax-authority account to set up here yet. Check that each customer&apos;s TIN is right: a wrong or missing buyer TIN is a common reason for a rejection.</p>
        </Card>
      </div>
    </>
  );
}

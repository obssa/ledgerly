import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getAttachments, getInvoice, getInvoiceOptions } from "@/lib/data";
import { InvoiceForm } from "../../new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { parseAcknowledged } from "@/lib/editWarnings";
import { creditWithheldOf } from "@/lib/documentWithholding";
import { CreditNoteForm } from "../credit-note/CreditNoteForm";

export const metadata = { title: "Edit invoice" };

/**
 * Module 2: a draft (or one awaiting approval) is changed in the same form it was made in, filled with what was saved.
 * A posted invoice is corrected here too, with a reason, when the API says it can be (nothing paid, not registered
 * with the tax authority…): it keeps its number and shows the new figures; the version before stays in its History. The save
 * names the version it was read at, so it is refused if someone else changed it in the meantime.
 *
 * A posted credit note is edited here as well, in the form it was made in, when the API says it can be (its credit not
 * applied or paid back, not registered with the tax authority…). Its customer, currency and invoice stay, and so does
 * whether the goods came back. When it cannot be edited, its own page says why and what to do first.
 */
export default async function EditInvoicePage({ params, searchParams }: PageProps<"/invoices/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [invoice, options] = await Promise.all([getInvoice(id), getInvoiceOptions()]);
  if (!invoice || !["invoice", "credit_note"].includes(invoice.type)) notFound();
  const back = `/invoices/${encodeURIComponent(id)}`;
  const draft = ["draft", "awaiting_approval"].includes(invoice.status);

  if (invoice.type === "credit_note") {
    // Only a posted one, and only when nothing is in the way: its page offers Edit then, and says why otherwise.
    if (invoice.demo || draft || !invoice.can.correct) redirect(back);
    // The document it corrects (an invoice, or a cash sale): the earliest date the credit note can have, and where its link goes.
    const original = invoice.original ? await getInvoice(invoice.original.id) : null;
    const originalHref = invoice.original
      ? `/${(original?.type as string | undefined) === "sales_receipt" ? "sales-receipts" : "invoices"}/${encodeURIComponent(invoice.original.id)}`
      : back;
    return (
      <>
        <PageTitle
          crumbs={[<Link key="up" href={back} className="hover:underline">Credit note <span className="num">{invoice.number}</span></Link>, "Edit"]}
          title={<>Edit credit note <span className="num">{invoice.number}</span> <Pill tone="brand">Posted</Pill></>}
        />
        <CreditNoteForm acknowledged={acknowledged} invoice={invoice} taxRates={options.taxRates} projects={options.projects ?? []}
          tracking={{ classes: options.formContent?.track_classes ?? "off", locations: options.formContent?.track_locations ?? "off" }}
          classes={options.classes ?? []} locations={options.locations ?? []} canAdd={!options.demo} numbers={options.numbers}
          // 180: an invoice's credit note gives back its part of the tax withheld; a cash sale's keeps what it was saved with.
          withheld={original && original.type === "invoice" ? creditWithheldOf(original, { withholding: invoice.withholding, total: invoice.total, posted: true }) : null}
          editing={{ id: invoice.id, billId: invoice.original?.id ?? invoice.id, lockVersion: invoice.lock_version, reference: null, issueDate: invoice.issue_date,
            notes: invoice.notes, restock: Boolean(invoice.restock), earliest: original?.issue_date ?? invoice.issue_date,
            posted: { number: invoice.number, customer: { id: invoice.contact.id, name: invoice.contact.name },
              original: { href: originalHref, number: invoice.original?.number ?? null } } }} />
      </>
    );
  }
  if (invoice.demo || (draft ? !invoice.can.edit : !invoice.can.correct)) redirect(back);
  // Its files, added to and taken off from the form as on its own page.
  const files = await getAttachments("invoice", id);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">{invoice.number ?? "Draft"}</Link>, "Edit"]}
        title={draft ? <>Edit invoice <Pill>Draft</Pill></> : <>Edit invoice <span className="num">{invoice.number}</span> <Pill tone="brand">Posted</Pill></>}
        actions={<CustomizeFormLink />}
      />
      <InvoiceForm options={options} draft={invoice} acknowledged={draft ? [] : acknowledged} attachments={files ? { files: files.data, canAdd: files.can.add } : null} />
    </>
  );
}

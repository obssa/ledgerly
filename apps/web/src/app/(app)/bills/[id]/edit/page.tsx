import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getAttachments, getBill, getBillOptions } from "@/lib/data";
import { parseAcknowledged } from "@/lib/editWarnings";
import { InvoiceForm } from "../../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { creditWithheldOf } from "@/lib/documentWithholding";
import { CreditNoteForm } from "../../../invoices/[id]/credit-note/CreditNoteForm";

export const metadata = { title: "Edit bill" };

/**
 * Module 3: a draft bill is changed in the form it was made in; a posted bill is corrected there with a reason when
 * the API says it can be (nothing paid, no goods received against it…): the bill keeps its number and shows the new figures, and
 * the version before stays in its History. A draft supplier credit is changed in the form it was recorded in; a posted one is voided instead.
 */
export default async function EditBillPage({ params, searchParams }: PageProps<"/bills/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [bill, options] = await Promise.all([getBill(id), getBillOptions()]);
  if (!bill) notFound();
  const back = `/bills/${encodeURIComponent(id)}`;
  const draft = ["draft", "awaiting_approval"].includes(bill.status);

  if (bill.type === "vendor_credit") {
    const original = draft && bill.can.edit && !bill.demo && bill.original ? await getBill(bill.original.id) : null;
    if (!original) redirect(back);
    return (
      <>
        <PageTitle
          crumbs={[<Link key="up" href={back} className="hover:underline">Supplier credit {bill.number ?? "(draft)"}</Link>, "Edit"]}
          title={<>Edit supplier credit for <span className="num">{original.reference ?? original.number}</span> <Pill>Draft</Pill></>}
        />
        <CreditNoteForm invoice={bill} taxRates={options.taxRates}
          tracking={{ classes: options.formContent?.track_classes ?? "off", locations: options.formContent?.track_locations ?? "off" }}
          classes={options.classes ?? []} locations={options.locations ?? []} canAdd={!options.demo} numbers={options.numbers} canApprove={options.canApprove}
          withheld={creditWithheldOf(original, { withholding: bill.withholding, total: bill.total, posted: false })}
          editing={{ id: bill.id, billId: original.id, lockVersion: bill.lock_version, number: bill.number, reference: bill.reference, issueDate: bill.issue_date, notes: bill.notes,
            restock: Boolean(bill.restock), earliest: original.issue_date }} />
      </>
    );
  }

  if (bill.demo || (draft ? !bill.can.edit : !bill.can.correct)) redirect(back);
  // Its files, added to and taken off from the form as on its own page.
  const files = await getAttachments("bill", id);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">{bill.reference ?? bill.number ?? "Draft"}</Link>, "Edit"]}
        title={draft ? <>Edit bill <Pill>Draft</Pill></> : <>Edit bill <span className="num">{bill.reference ?? bill.number}</span> <Pill tone="brand">Posted</Pill></>}
        actions={<CustomizeFormLink />}
      />
      <InvoiceForm options={options} kind="bill" draft={bill as unknown as Parameters<typeof InvoiceForm>[0]["draft"]} acknowledged={draft ? [] : acknowledged}
        attachments={files ? { files: files.data, canAdd: files.can.add } : null} />
    </>
  );
}

import type { ReactNode } from "react";
import Link from "@/components/Link";
import { Card } from "@/components/ui";
import { ConfirmLink } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import type { Application } from "@/lib/applications";
import { creditNoteFix } from "@/lib/creditNote";

type Doc = {
  id: string;
  status: string;
  can: { edit: boolean; void: boolean; credit?: boolean; correct?: boolean };
  correct_blocked?: string | null;
  void_blocked?: string | null;
  /** What an edit or a void touches that is confirmed first: reconciled, matched to a statement line, closed books. */
  edit_warnings?: EditWarning[];
  applications?: Application[];
};

function Option({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li className="rounded-xl border border-line-soft p-3">
      <div className="text-[13.5px] font-semibold">{title}</div>
      <p className="mt-0.5 text-[12.5px] text-muted">{children}</p>
      {action && <div className="mt-2">{action}</div>}
    </li>
  );
}

/**
 * A supplier credit's own ways (124): its draft is edited or voided; once posted it is not edited, and voiding it takes
 * it off the bills it was applied to and reverses its entry.
 */
function SupplierCreditFixes({ doc }: { doc: Doc }) {
  const base = `/bills/${encodeURIComponent(doc.id)}`;
  const draft = ["draft", "awaiting_approval"].includes(doc.status);
  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {draft && (
          <Option title="Edit the draft" action={doc.can.edit ? <Link href={`${base}/edit`} className="btn btn-primary">Edit the draft</Link> : undefined}>
            Nothing is in the books yet: change the lines, the date, the supplier&apos;s number or the reason.{doc.can.edit ? "" : " Your role cannot edit it; ask whoever made it."}
          </Option>
        )}
        {draft && doc.can.void && (
          <Option title="Void the draft">
            When it should never have been recorded: use Void with a reason. Nothing was in the books; its number is kept.
          </Option>
        )}
        {!draft && (
          <Option title="Change a posted supplier credit">
            A posted supplier credit is not edited. Void it, then record the supplier credit again from its bill with the right lines.
          </Option>
        )}
        {!draft && (doc.can.void ? (
          <Option title="Void the supplier credit">
            When it was entered by mistake: use Void with a reason. It comes off the bills it was applied to, so they are owed again,
            and its entry is reversed. Its number is kept.
          </Option>
        ) : doc.void_blocked ? (
          <Option title="This supplier credit cannot be voided as it is">{doc.void_blocked}</Option>
        ) : (
          <Option title="Void the supplier credit">
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can void a posted supplier credit. Ask your admin.
          </Option>
        ))}
      </ul>
    </Card>
  );
}

/**
 * A posted credit note's own ways: it is edited in place like an invoice, with what changed and why. While its credit
 * is applied to an invoice (approving it applies it to its own) or paid back, it is not edited: the credit is
 * un-applied first, on the Applied list of the same page. A draft has nothing here: it is approved or left as it is.
 */
function CreditNoteFixes({ doc }: { doc: Doc }) {
  const fix = creditNoteFix(doc);
  if (!fix) return null;
  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {fix.state === "edit" && (
          <Option title="Edit this credit note" action={<ConfirmLink href={`/invoices/${encodeURIComponent(doc.id)}/edit`} warnings={doc.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>}>
            Change the lines, the date or the reason, say what changed and why, and save. The credit note keeps its number and shows the
            new figures; the version before stays in its History. Its customer and the invoice it corrects stay as they are.
          </Option>
        )}
        {fix.state === "applied" && (
          <Option title="This credit note cannot be edited as it is"
            action={fix.unapply ? <a href="#applied" className="btn">Go to Applied</a> : undefined}>
            {fix.reason}{" "}
            {fix.unapply
              ? "The Applied list on this page shows where its credit went: click Un-apply beside each one, then come back to Edit. The credit can be applied again after the edit."
              : "The Applied list on this page shows where its credit went."}
          </Option>
        )}
        {fix.state === "blocked" && <Option title="This credit note cannot be edited as it is">{fix.reason}</Option>}
        {fix.state === "role" && (
          <Option title="Edit this credit note">
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can edit a posted credit note. Ask your admin.
          </Option>
        )}
      </ul>
    </Card>
  );
}

/**
 * "Fix a mistake": the ways to put an invoice or bill right, for the state it is in, so nobody has to guess between
 * editing, correcting, a credit note and voiding. Every one of them keeps the history. Edit asks first (a pop-up)
 * when the document is reconciled, matched to a bank statement line or dated in closed books.
 */
export function FixMistake({ kind, doc }: { kind: "invoice" | "bill" | "supplier_credit" | "credit_note"; doc: Doc }) {
  if (doc.status === "void") return null;
  if (kind === "supplier_credit") return <SupplierCreditFixes doc={doc} />;
  if (kind === "credit_note") return <CreditNoteFixes doc={doc} />;
  const base = `/${kind === "bill" ? "bills" : "invoices"}/${encodeURIComponent(doc.id)}`;
  const noun = kind === "bill" ? "bill" : "invoice";
  const creditWord = kind === "bill" ? "supplier credit" : "credit note";
  const creditHref = kind === "bill" ? `${base}/credit` : `${base}/credit-note`;
  const draft = ["draft", "awaiting_approval"].includes(doc.status);
  const booked = ["posted", "part_paid", "paid"].includes(doc.status);

  return (
    <Card label="Fix a mistake">
      <h2 className="text-[17px] font-bold">Fix a mistake</h2>
      <ul className="mt-2.5 grid gap-2">
        {draft && (
          <Option title="Edit the draft" action={doc.can.edit ? <Link href={`${base}/edit`} className="btn btn-primary">Edit the draft</Link> : undefined}>
            Nothing is in the books yet: change anything, as often as you need.{doc.can.edit ? "" : " Your role cannot edit it; ask whoever made it."}
          </Option>
        )}
        {doc.status === "posted" && (doc.can.correct ? (
          <Option title={`Edit this ${noun}`} action={<ConfirmLink href={`${base}/edit`} warnings={doc.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>}>
            Change the lines, dates or amounts, say why, and save. The {noun} keeps its number; the history shows who changed what, and the version before.
          </Option>
        ) : doc.correct_blocked ? (
          <Option title={`This ${noun} cannot be edited as it is`}>{doc.correct_blocked}</Option>
        ) : (
          <Option title={`Edit this ${noun}`}>
            Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with &quot;Edit posted invoices and bills&quot;, can edit a posted {noun}. Ask your admin.
          </Option>
        ))}
        {booked && doc.status !== "posted" && doc.correct_blocked && (
          <Option title={`This ${noun} cannot be edited as it is`}>{doc.correct_blocked}</Option>
        )}
        {booked && doc.can.credit && (
          <Option title={`Issue a ${creditWord}`} action={<Link href={creditHref} className="btn">{kind === "bill" ? "Record a supplier credit" : "Issue a credit note"}</Link>}>
            For part of it (goods returned, a discount agreed later), or when it has been paid. The {noun} stays as it was; the {creditWord} reduces what is owed.
          </Option>
        )}
        {(doc.status === "draft" || doc.status === "posted") && doc.can.void && (
          <Option title={`Void the whole ${noun}`}>
            When it should never have existed and nothing is paid on it: use Void with a reason. It no longer counts in the books; its number is kept.
          </Option>
        )}
        {doc.status === "awaiting_approval" && doc.can.void && (
          <Option title={`Void the whole ${noun}`}>
            It is waiting for approval: whoever approves rejects it back to draft first, then it can be voided with a reason.
          </Option>
        )}
        {kind === "invoice" && ["posted", "part_paid"].includes(doc.status) && (
          <Option title="The customer will never pay">Write it off as a bad debt in the panel below, with a reason. It can be reversed if they pay after all.</Option>
        )}
      </ul>
    </Card>
  );
}

import Link from "@/components/Link";
import { Card, PageTitle, Pill, Segmented } from "@/components/ui";
import { SendReminder, SendStatement } from "@/components/assist/ChaseActions";
import type { ChaseRow, Collections, ReminderStage } from "@/lib/api";
import { formatDate, type DatePrefs } from "@/lib/dates";
import { formatAmount } from "@/lib/format";
import { ReportsNav } from "./ReportsNav";

const STAGE: Record<ReminderStage, { label: string; tone: "brand" | "warn" | "bad" }> = {
  friendly: { label: "Friendly", tone: "brand" },
  firm: { label: "Firm", tone: "warn" },
  final: { label: "Final", tone: "bad" },
};

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/**
 * Who to chase first (the assistant, step 10), a view of receivables ageing: the overdue customers, the most pressing
 * first, each saying why it is placed there and proposing the next step from what Evenbooks already does. The words of
 * the reminder are shown before anything is sent; the person sends them, or opens WhatsApp and sends from there. Every
 * figure is the API's.
 */
export function WhoToChase({ c, prefs, views }: { c: Collections | null; prefs: DatePrefs; views: { summary: string; detail: string; chase: string } }) {
  const date = (iso: string | null) => formatDate(iso, prefs);
  return (
    <>
      <PageTitle title="Who to chase first" actions={<ReportsNav current="/reports/ar-ageing" />} />
      <Segmented label="View" items={[
        { key: "summary", href: views.summary, label: "Summary", active: false },
        { key: "detail", href: views.detail, label: "Detail", active: false },
        { key: "chase", href: views.chase, label: "Who to chase first", active: true },
      ]} />
      {c === null ? (
        <Card><p className="text-sm text-muted">Not available in the demo, for your role, or with the assistant switched off.</p></Card>
      ) : c.data.length === 0 ? (
        <Card><p className="text-[14px]">No customer has an overdue invoice on {date(c.as_of)}.</p></Card>
      ) : (
        <Card className="max-w-[980px]" label="Who to chase first">
          <p className="mb-3 text-[14px]">
            {c.customers === 1 ? "One customer has" : `${c.customers} customers have`} overdue invoices on {date(c.as_of)},{" "}
            <span className="num font-semibold">{c.currency} {formatAmount(c.total)}</span> in all. The most pressing first: the amount
            times how late it is, higher for someone paying later than they usually do, lower for someone contacted in the last week.
            {c.data.length < c.customers && ` The first ${c.data.length} are shown.`}
          </p>
          <ol className="grid gap-3">
            {c.data.map((r, i) => <Row key={r.contact_id} r={r} rank={i + 1} c={c} date={date} />)}
          </ol>
          {!c.can.remind && <p className="mt-3 text-[13px] text-muted">Your role does not send reminders or statements, so their words are not shown.</p>}
          <p className="mt-3 text-[12px] text-muted">Nothing is sent until you press a button. Reminders and statements go by email from Evenbooks, as they do from an invoice or from Statements; a WhatsApp message opens in WhatsApp for you to send.</p>
        </Card>
      )}
    </>
  );
}

function Row({ r, rank, c, date }: { r: ChaseRow; rank: number; c: Collections; date: (iso: string | null) => string }) {
  const stage = STAGE[r.stage];
  const habit = r.usual_days_late === null ? null
    : r.usual_days_late <= 0 ? "usually pays on time" : `usually pays ${days(r.usual_days_late)} after the due date`;
  const contacted = [r.last_reminder && `reminder sent ${date(r.last_reminder)}`, r.last_statement && `statement sent ${date(r.last_statement)}`].filter(Boolean).join(", ");
  const whatsappText = r.whatsapp_url ? new URL(r.whatsapp_url).searchParams.get("text") : null;
  const send = c.can.remind;
  const canRemind = send && r.has_email && r.email !== null;

  return (
    <li className="rounded-lg border border-line p-3" data-assist="chase-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-bold"><span className="num mr-1 text-muted">{rank}.</span><Link href={`/customers/${r.contact_id}`} className="hover:underline">{r.name}</Link></h3>
        <span className="flex items-center gap-2"><span className="num font-semibold">{c.currency} {formatAmount(r.overdue)}</span><Pill tone={stage.tone}>{stage.label}</Pill></span>
      </div>
      <p className="mt-1 text-[13px]">
        {r.invoices === 1 ? "One invoice" : `${r.invoices} invoices`} overdue; the oldest,{" "}
        <Link href={`/invoices/${r.oldest.id}`} className="font-semibold text-brand hover:underline">{r.oldest.number}</Link>, was due {date(r.oldest.due_date)} and is {days(r.days_late)} late.
        {habit && ` ${r.name} ${habit}${r.later_than_usual ? ", so this is later than usual" : ""}.`}
        {" "}{contacted ? `Last contact: ${contacted}.` : "No reminder or statement sent yet."}
      </p>
      <div className="mt-2 rounded-md bg-line-soft/60 px-3 py-2 text-[13px]">
        <p className="font-semibold">{nextStep(r, date)}</p>
        {r.email && canRemind && r.next !== "statement" && (
          <details className="mt-1" open={r.next === "remind"}>
            <summary className="cursor-pointer text-brand">The reminder ({stage.label.toLowerCase()}): {r.email.subject}</summary>
            <div className="mt-1 border-l-2 border-line pl-3">{r.email.lines.map((l, i) => <p key={i}>{l}</p>)}</div>
          </details>
        )}
        {whatsappText && (
          <details className="mt-1" open={r.next === "whatsapp"}>
            <summary className="cursor-pointer text-brand">The WhatsApp message</summary>
            <p className="mt-1 border-l-2 border-line pl-3">{whatsappText}</p>
          </details>
        )}
        {send && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {r.next === "apply" && <Link href={`/customers/${r.contact_id}`} className="btn btn-primary min-h-8 px-3 text-[13px]">Open the customer</Link>}
            {r.has_email && <SendStatement contactId={r.contact_id} asOf={c.as_of} primary={r.next === "statement"} />}
            {canRemind && <SendReminder invoiceId={r.oldest.id} stage={r.stage} primary={r.next === "remind"} />}
            {r.whatsapp_url && <a href={r.whatsapp_url} target="_blank" rel="noopener noreferrer" className={`btn min-h-8 px-3 text-[13px] ${r.next === "whatsapp" ? "btn-primary" : ""}`}>Open in WhatsApp</a>}
            {(r.next === "call" || r.next === "details") && <Link href={`/customers/${r.contact_id}`} className="btn btn-primary min-h-8 px-3 text-[13px]">Open the customer</Link>}
          </div>
        )}
      </div>
    </li>
  );
}

/** The step proposed, in words. */
function nextStep(r: ChaseRow, date: (iso: string | null) => string): string {
  switch (r.next) {
    case "apply": return `First apply their credit of ${formatAmount(r.credit ?? "0")}: it may settle part of what is overdue.`;
    case "wait": return `They were contacted on ${date(r.last_reminder && r.last_statement ? (r.last_reminder > r.last_statement ? r.last_reminder : r.last_statement) : r.last_reminder ?? r.last_statement)}. Give them until ${date(r.wait_until)} before the next step.`;
    case "statement": return `Email a statement: it lists all ${r.invoices} overdue invoices in one message.`;
    case "remind": return `Send a ${r.stage} reminder for ${r.oldest.number}.`;
    case "whatsapp": return "No email address on file: send the message by WhatsApp.";
    case "call": return "No email address or international mobile number on file: call them.";
    default: return "No email address or phone number on file: add one to the customer.";
  }
}

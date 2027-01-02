"use client";
import { ActionForm } from "@/components/ActionForm";
import { AcknowledgedFields } from "@/components/ConfirmEdit";
import type { AckKind } from "@/lib/editWarnings";
import { DateInput } from "@/components/DateInput";
import { useStateDraft } from "@/components/FormDrafts";

import { useActionState, useMemo, useState } from "react";
import { Card } from "@/components/ui";
import { EntryBar } from "@/components/entry/EntryBar";
import { SaveButtons } from "@/components/entry/SaveButtons";
import Link from "@/components/Link";
import { DimensionSelect, withDimension } from "@/components/QuickAdd";
import type { DimensionOption } from "@/lib/dimensions";
import type { BillDetail, InvoiceDetail, InvoiceLine, Numbering, SalesReceipt } from "@/lib/api";
import { NumberField, TheirNumberField } from "@/components/entry/NumberField";
import { documentAmounts, parse, taxByRate } from "@/lib/decimal";
import { CREDIT_LINE, isSignedDecimal } from "@/lib/lineSigns";
import { formatAmount, formatMoney } from "@/lib/format";
import { createSupplierCredit } from "../../../bills/actions";
import { createCreditNote, editCreditNote } from "../../actions";
import { todayIn } from "@/lib/dates";
import { LineText } from "@/components/LineText";
import { LineTable } from "@/components/entry/LineTable";
import { groupAmount } from "@/lib/amountFormat";
import { creditWithholding, withheldRows, WITHHELD, type CreditWithheld } from "@/lib/documentWithholding";

interface Line { key: number; itemId: string; description: string; quantity: string; unitPrice: string; taxRateId: string; accountId: string; projectId: string; batchNumber: string; classId: string; locationId: string }

const isDecimal = (v: string) => /^\d+(\.\d+)?$/.test(v.replace(/,/g, ""));

/**
 * A credit note starts as a copy of the invoice's lines: keep the items returned (or the price taken off), change the
 * quantities, remove the rest. The customer, currency and rate are the invoice's; the API never lets the credit notes
 * of an invoice add up to more than the invoice. Each line keeps the invoice line's project (while it is active), so
 * the credit comes off that project's income; it can be changed or cleared.
 *
 * A posted credit note is edited in this form too (`editing.posted`): it starts from its own lines, asks what changed
 * and why, and shows what an edit never changes: its customer, its currency, the invoice it corrects, and whether the
 * goods came back into stock.
 *
 * 180: when the invoice or bill carries tax withheld, the credit gives back its part of it (`withheld`): the same lines
 * in proportion to what is credited, shown here as the API works them out when it saves. A tick turns it off, for a
 * credit given after the tax was already paid over and its certificate stands.
 */
export function CreditNoteForm({ invoice, taxRates, projects = [], tracking, classes: classList = [], locations: locationList = [], canAdd = false, editing, acknowledged = [], numbers, canApprove, withheld = null }: {
  /** 180: the tax withheld on the document credited, what its other credits gave back, and whether this one does. */
  withheld?: CreditWithheld | null;
  /** False for a role that saves credits but does not post them: the main button then sends it for approval. */
  canApprove?: boolean;
  /** How credit notes and supplier credits are numbered (108): the next number shown, and whether a person may type their own. */
  numbers?: Numbering[];
  /** A posted credit note edited after the pop-up on its page: what was confirmed there, sent with the save. */
  acknowledged?: AckKind[];
  /** The invoice or bill credited; when a supplier credit's draft or a posted credit note is changed, that document itself (its lines are the start). */
  invoice: InvoiceDetail | BillDetail | (SalesReceipt & { lines: InvoiceLine[] });
  taxRates: { id: string; name: string; rate: string }[];
  projects?: { id: string; code: string; name: string }[];
  /** The class and location tracking (111): off, one to the credit, or one to each line; the invoice's own are kept. */
  tracking?: { classes: "off" | "transaction" | "line"; locations: "off" | "transaction" | "line" };
  classes?: DimensionOption[];
  locations?: DimensionOption[];
  canAdd?: boolean;
  /** A draft supplier credit being changed: what it says now, and the bill's date (the earliest it can have). */
  editing?: {
    id: string; billId: string; lockVersion?: number; reference: string | null; issueDate: string; notes: string | null; restock: boolean; earliest: string;
    /** The number the draft was given when it was first saved. */
    number?: string | null;
    /** A posted credit note edited in place: its number, its customer and the document it corrects, none of which an edit changes. */
    posted?: { number: string | null; customer: { id: string; name: string }; original: { href: string; number: string | null } };
  };
}) {
  const [classes, setClasses] = useState(classList);
  const [locations, setLocations] = useState(locationList);
  const classesBy = tracking?.classes ?? "off";
  const locationsBy = tracking?.locations ?? "off";
  // A supplier credit: what the supplier gives back on this bill (or the draft credit being changed).
  const bill = invoice.type === "bill" || invoice.type === "vendor_credit";
  const posted = bill ? undefined : editing?.posted;
  const [state, action, pending] = useActionState(bill ? createSupplierCredit : posted ? editCreditNote : createCreditNote, undefined);
  const today = todayIn();
  // Its own number (CN-…, or VC-… for a supplier credit): the next in the sequence for its date, or the person's own.
  const [issueDate, setIssueDate] = useState(editing?.issueDate ?? today);
  const numbering = numbers?.find((n) => n.doc_type === (bill ? "vendor_credit" : "credit_note"));
  const manualNumbers = numbering?.mode === "manual";
  const [lines, setLines] = useState<Line[]>(invoice.lines.map((l, i) => ({
    key: i + 1, itemId: l.item_id ?? "", description: l.description, quantity: groupAmount(l.quantity), unitPrice: groupAmount(l.unit_price), taxRateId: l.tax_rate_id ?? "", accountId: l.account_id,
    projectId: projects.some((p) => p.id === l.project_id) ? (l.project_id ?? "") : "",
    batchNumber: l.batch_number ?? "",   // 074: the batch it came in as (or left as), to change by hand
    classId: l.class_id ?? "", locationId: l.location_id ?? "",
  })));
  // Kept in this browser until saved, like the fields typed into the form: lines half changed open again as they were left.
  const keptLines = useStateDraft("lines", lines, setLines);
  const batches = lines.some((l) => l.batchNumber !== "");
  // The credit is worked out as the document it corrects was (the API sends its tax mode): amounts that include tax
  // have the tax taken out of them; out of scope of tax carries none.
  const source = invoice as { tax_mode?: string; prices_include_tax?: boolean };
  const mode = source.tax_mode ?? (source.prices_include_tax ? "inclusive" : "exclusive");
  const inclusive = mode === "inclusive";
  const rateOf = (id: string) => (mode === "out_of_scope" ? "0" : taxRates.find((t) => t.id === id)?.rate ?? "0");
  const valid = lines.filter((l) => isDecimal(l.quantity) && isDecimal(l.unitPrice));
  const inputs = valid.map((l) => ({ quantity: l.quantity.replace(/,/g, ""), unitPrice: l.unitPrice.replace(/,/g, ""), taxRate: rateOf(l.taxRateId), taxRateId: mode === "out_of_scope" ? "" : l.taxRateId }));
  const totals = useMemo(
    () => documentAmounts(inputs, invoice.currency, inclusive),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, inclusive],
  );
  const byRate = taxByRate(inputs, inclusive).filter((g) => g.tax !== 0n || g.base !== 0n);
  // 180: its part of the tax withheld on the invoice or bill, while the tick is on: taken off what the credit gives.
  const [giveBack, setGiveBack] = useState(withheld?.reverse ?? false);
  const backKind = bill ? "vendor_credit" : "credit_note";
  const back = withheld && giveBack ? withheldRows(backKind, creditWithholding(withheld.original, totals.total, withheld.so), totals.total) : null;
  const credit = back ? back.rest.amount : totals.total;
  // Its lines are above zero (the API's rules, LineSigns::CREDIT_LINE): a minus typed here is refused at once, not on Save.
  const negative = (l: Line) => [l.quantity, l.unitPrice].some((v) => isSignedDecimal(v) && parse(v.replace(/,/g, "")) < 0n);
  const anyNegative = lines.some(negative);
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const json = JSON.stringify(lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unitPrice, account_id: l.accountId, tax_rate_id: l.taxRateId || null, project_id: l.projectId || null, item_id: l.itemId || null, class_id: classesBy === "line" ? l.classId || null : null, location_id: locationsBy === "line" ? l.locationId || null : null, ...(l.batchNumber.trim() ? { batch_number: l.batchNumber.trim() } : {}) })));
  // Lines that name an item: those goods may have come back into stock (058), or gone back to the supplier (059).
  const withItems = lines.some((l) => l.itemId !== "");

  return (
    <ActionForm action={action} state={state} pending={pending} drafts={[keptLines]} className="flex flex-col gap-4">
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      <input type="hidden" name="invoice_id" value={editing ? editing.billId : invoice.id} />
      {editing && <input type="hidden" name="credit_id" value={editing.id} />}
      <AcknowledgedFields kinds={acknowledged} />
      {editing?.lockVersion && <input type="hidden" name="lock_version" value={editing.lockVersion} />}
      {invoice.type === "sales_receipt" && <input type="hidden" name="from" value="sales_receipt" />}
      <input type="hidden" name="lines" value={json} />
      {posted && (
        <>
          {/* Sent as the credit note has them; the API keeps its own whatever arrives. */}
          <input type="hidden" name="contact_id" value={posted.customer.id} />
          <input type="hidden" name="currency" value={invoice.currency} />
          <Card label="Editing a posted credit note" className="border-brand/40 bg-brand-tint/40">
            <h2 className="text-[17px] font-bold">Editing a posted credit note</h2>
            <p className="mt-1.5 max-w-[760px] text-[13px] text-muted">
              Change what is wrong and save: the books and every report show the new figures. The credit note keeps its number unless
              you type another; the version before stays in its History, with your name, the time and the reason.
            </p>
            <div className="mt-3 max-w-[640px]">
              <label className="field-label" htmlFor="reason">What changed and why</label>
              <textarea className={`field min-h-[64px] ${state?.fields?.reason ? "!border-bad" : ""}`} id="reason" name="reason" required minLength={3} maxLength={500}
                placeholder="Three bags came back, not two" aria-invalid={state?.fields?.reason ? true : undefined} />
            </div>
          </Card>
        </>
      )}
      <Card label={bill ? "Supplier credit" : "Credit note"}>
        {posted && (
          <>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4 text-sm">
            {!numbering && (
              <div>
                <dt className="text-[13px] text-muted">Credit note</dt>
                <dd className="num font-semibold">{posted.number ?? "—"}</dd>
              </div>
            )}
            <div>
              <dt className="text-[13px] text-muted">Customer</dt>
              <dd><Link href={`/customers/${encodeURIComponent(posted.customer.id)}`} className="font-semibold hover:underline">{posted.customer.name}</Link></dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">Original invoice</dt>
              <dd><Link href={posted.original.href} className="num font-semibold hover:underline">{posted.original.number ?? "Open it"}</Link></dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">Currency</dt>
              <dd className="num font-semibold">{invoice.currency}</dd>
            </div>
          </dl>
          <p className="mb-4 mt-2 text-[13px] text-muted">
            The customer, the currency and the invoice it corrects stay as they are. With the other credit notes of that invoice, it
            cannot add up to more than the invoice.
          </p>
          </>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          {/* The supplier's own number: said while it is typed when another of their credits already carries it. */}
          {bill && (
            <TheirNumberField type="vendor_credit" contactId={invoice.contact?.id ?? ""} exceptId={editing?.id} label="Supplier's credit note number"
              hint="As printed on their credit note" defaultValue={editing?.reference ?? ""} invalid={Boolean(state?.fields?.reference)} />
          )}
          {/* Ours. A posted credit note keeps its number unless another is typed: the one it had stays in its history. */}
          {numbering && (
            <NumberField type={bill ? "vendor_credit" : "credit_note"} label={bill ? "Our no." : "Credit note no."} date={issueDate} saved={posted?.number ?? editing?.number ?? ""}
              suggested={manualNumbers ? "" : numbering.next_number} suggestedFor={today} manual={manualNumbers} custom={numbering.allow_custom ?? true}
              exceptId={editing?.id} invalid={Boolean(state?.fields?.number)} what={bill ? "Ours, for your records." : undefined} history={Boolean(posted)} />
          )}
          <div>
            <label className="field-label" htmlFor="issue_date">Date</label>
            <DateInput className="field" id="issue_date" name="issue_date" defaultValue={editing?.issueDate ?? today} min={editing?.earliest ?? invoice.issue_date} required onValue={setIssueDate} />
          </div>
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="notes">{bill ? "Reason" : "Reason (printed on the credit note)"}</label>
            <LineText className={`field ${state?.fields?.notes ? "!border-bad" : ""}`} id="notes" name="notes" maxLength={2000} required defaultValue={editing?.notes ?? ""}
              placeholder={bill ? "For example: 200 bags returned, misprinted" : "For example: two bags returned, damaged in transit"} />
          </div>
          {posted && (withItems || editing?.restock) && (
            <div className="sm:col-span-2 text-sm">
              <div className="font-semibold">{editing?.restock ? "The goods came back into stock" : "The goods did not come back into stock"}</div>
              <p className="text-[13px] text-muted">
                {editing?.restock
                  ? "Stock products on this credit note return to the warehouse they left from, at the cost they left with. Change a quantity and the stock follows; no more of a product can come back than its invoice sold."
                  : "This credit note is a price correction: it moves no stock."}
                {" "}This was chosen when the credit note was made, and an edit does not change it.
              </p>
            </div>
          )}
          {!posted && withItems && (
            <div className="sm:col-span-2">
              <label className="flex items-start gap-2 text-sm font-semibold">
                <input type="checkbox" name="restock" value="1" className="mt-0.5 size-[18px] accent-brand" defaultChecked={editing?.restock ?? false} />
                <span>
                  {bill ? "The goods went back to the supplier" : "The goods came back into stock"}
                  <span className="block text-[13px] font-normal text-muted">
                    {bill
                      ? "Stock products on this credit leave the warehouse they came into, at today's average cost; leave it off for a price correction on goods you keep."
                      : "Stock products on this credit note return to the warehouse they left from, at the cost they left with; leave it off for a price correction."}
                  </span>
                </span>
              </label>
            </div>
          )}
          {withheld && (
            <div className="sm:col-span-2">
              <input type="hidden" name="reverse_withholding_asked" value="1" />
              <label className="flex items-start gap-2 text-sm font-semibold">
                <input type="checkbox" data-state="" name="reverse_withholding" value="1" className="mt-0.5 size-[18px] accent-brand" checked={giveBack} onChange={(e) => setGiveBack(e.target.checked)} />
                <span>
                  Give back the tax withheld
                  <span className="block text-[13px] font-normal text-muted">
                    {bill
                      ? "The bill carries tax withheld from the supplier. The credit takes its part of it back off what is owed to the tax authority, so the supplier's credit is the rest. Leave it off when the tax was already paid over and the receipt given stands."
                      : "The invoice carries tax the customer withholds. The credit takes its part of it back off Withholding tax receivable, so the customer's credit is the rest. Leave it off when the customer already paid the tax over and their certificate stands."}
                  </span>
                </span>
              </label>
            </div>
          )}
          {/* Tracking last: class, then location (as on the invoice and bill). */}
          {classesBy === "transaction" && (
            <DimensionSelect id="class_id" name="class_id" kind="class" options={classes} defaultValue={invoice.class_id ?? ""} canAdd={canAdd}
              invalid={Boolean(state?.fields?.class_id)} onAdded={(d) => setClasses((cs) => withDimension(cs, d))} />
          )}
          {locationsBy === "transaction" && (
            <DimensionSelect id="location_id" name="location_id" kind="location" options={locations} defaultValue={invoice.location_id ?? ""} canAdd={canAdd}
              invalid={Boolean(state?.fields?.location_id)} onAdded={(d) => setLocations((ls) => withDimension(ls, d))} />
          )}
        </div>
      </Card>
      <Card className="!p-2" label="Lines credited">
        <LineTable>
          <table className="tbl line-cards">
            <thead><tr><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Unit price</th>{batches && <th scope="col">Batch</th>}{classesBy === "line" && <th scope="col">Class</th>}{projects.length > 0 && <th scope="col">Project</th>}{locationsBy === "line" && <th scope="col">Location</th>}<th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key}>
                  <td data-label="Description" className="line-wide"><LineText aria-label="Description" className="min-w-[200px]" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} /></td>
                  <td data-label="Qty"><input aria-label="Quantity" inputMode="decimal" className="field num w-[80px] text-right" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} /></td>
                  <td data-label="Unit price"><input aria-label="Unit price" inputMode="decimal" className="field num w-[120px] text-right" value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: e.target.value })} />
                    {negative(l) && <span role="alert" className="mt-0.5 block min-w-[180px] whitespace-normal text-[12px] font-semibold text-bad">{CREDIT_LINE}</span>}</td>
                  {batches && <td data-label="Batch"><input aria-label="Batch" className="field num w-[110px]" value={l.batchNumber} maxLength={60} onChange={(e) => update(l.key, { batchNumber: e.target.value })} /></td>}
                  {classesBy === "line" && (
                    <td data-label="Class">
                      <select aria-label="Class" className="field min-w-[140px]" value={l.classId} onChange={(e) => update(l.key, { classId: e.target.value })}>
                        <option value="">—</option>
                        {classes.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
                      </select>
                    </td>
                  )}
                  {projects.length > 0 && (
                    <td data-label="Project">
                      <select aria-label="Project" className="field min-w-[150px]" value={l.projectId} onChange={(e) => update(l.key, { projectId: e.target.value })}>
                        <option value="">No project</option>
                        {projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
                      </select>
                    </td>
                  )}
                  {locationsBy === "line" && (
                    <td data-label="Location">
                      <select aria-label="Location" className="field min-w-[140px]" value={l.locationId} onChange={(e) => update(l.key, { locationId: e.target.value })}>
                        <option value="">—</option>
                        {locations.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
                      </select>
                    </td>
                  )}
                  <td className="line-remove !pl-0">
                    <button type="button" className="btn !px-3" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}>×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </LineTable>
        <dl data-assist="credit-totals" className="ml-auto max-w-[320px] px-3 pb-2 pt-3 text-sm">
          <div className="flex justify-between py-1"><dt>{inclusive ? "Subtotal before tax" : "Subtotal"}</dt><dd className="num">{formatAmount(totals.subtotal)}</dd></div>
          {/* 180: the tax withheld given back, as on the invoice or bill: under the Subtotal, not part of the total. */}
          {back?.rows.map((w) => (
            <div key={w.key} className="flex justify-between gap-3 py-1" data-withheld-row="">
              <dt>{w.name}{w.base !== null && <> <span className="text-muted">on {formatAmount(w.base)}</span></>}</dt><dd className="num">−{formatAmount(w.amount)}</dd>
            </div>
          ))}
          {byRate.length > 0 ? byRate.map((g) => (
            <div key={g.taxRateId} className="flex justify-between gap-3 py-1">
              <dt>{taxRates.find((t) => t.id === g.taxRateId)?.name ?? "Tax"} <span className="text-muted">on {formatAmount(g.base)}</span></dt><dd className="num">{formatAmount(g.tax)}</dd>
            </div>
          )) : <div className="flex justify-between py-1"><dt>Tax</dt><dd className="num">{formatAmount(totals.tax)}</dd></div>}
          <div className="mt-1 flex justify-between border-t-2 border-ink pt-2 font-extrabold"><dt>Credit</dt><dd className="num">{formatMoney(totals.total, invoice.currency)}</dd></div>
          {inclusive && totals.tax !== 0n && <div className="flex justify-between py-1 text-[13px] text-muted"><dt>Tax included in the amounts</dt><dd className="num">{formatAmount(totals.tax)}</dd></div>}
          {back && <div className="flex justify-between py-1 text-[13px] text-muted"><dt>Less tax withheld</dt><dd className="num">−{formatAmount(back.amount)}</dd></div>}
          {back && <div className="flex justify-between py-1 font-semibold" data-withheld-rest=""><dt>{WITHHELD[backKind].rest}</dt><dd className="num">{formatMoney(back.rest.amount, invoice.currency)}</dd></div>}
        </dl>
      </Card>
      <EntryBar info={<p><span className="text-muted">{back ? WITHHELD[backKind].rest : "Credit"}</span> <strong className="num text-[18px]">{formatMoney(credit, invoice.currency)}</strong></p>}>
        {/* As on an invoice or a bill: kept as a draft, or saved and posted in one step (sent for approval by a role that
            cannot post). No Save and new: a credit is for the one document it corrects. A posted credit note being
            edited is saved or left as it is. */}
        <SaveButtons intent={posted ? "correct" : canApprove === false ? "submit" : "approve"} pending={pending} disabled={anyNegative} draft={posted ? false : "checked"} andNew={false}
          says={!posted && canApprove === false ? "Saving sends it for approval." : undefined} />
      </EntryBar>
    </ActionForm>
  );
}

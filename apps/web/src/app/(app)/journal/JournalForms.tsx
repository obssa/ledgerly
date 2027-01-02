"use client";
import { apply, AssistNotice, useAssistFill, useStateDraft } from "@/components/FormDrafts";
import { EntryBar } from "@/components/entry/EntryBar";
import { SaveButtons } from "@/components/entry/SaveButtons";
import { known } from "@/lib/formDraft";
import { useDates } from "@/components/DatePrefs";
import type { Fill } from "@/lib/assist/handoff";
import { ActionForm } from "@/components/ActionForm";
import { AcknowledgedFields, ConfirmSubmit } from "@/components/ConfirmEdit";
import type { AckKind, EditWarning } from "@/lib/editWarnings";
import { DateInput } from "@/components/DateInput";
import { groupAmount, plainAmount } from "@/lib/amountFormat";
import { ThingsToCheck } from "@/components/assist/ThingsToCheck";
import { LineText } from "@/components/LineText";
import { LineTable } from "@/components/entry/LineTable";

import { Dt } from "@/components/Dt";

import Link from "@/components/Link";
import { CurrencyRateFields } from "@/components/CurrencyRateFields";
import { ADD_NEW, AddAccount, withAccount } from "@/components/QuickAdd";
import { Fragment, useActionState, useEffect, useRef, useState } from "react";
import type { Account, Dimension, JournalDetail, RecurringJournal, TransactionDraftDetail } from "@/lib/api";
import { field, rows } from "@/lib/transactionDrafts";
import type { NewAccountChoice } from "@/lib/chart";
import { formatDate, todayIn, TYPED } from "@/lib/dates";
import type { FormState } from "@/lib/forms";
import { balancingAmount, blankLine, controlSide, emptyLine, FREQUENCIES, journalAccounts, journalTotals, lineTax, namesFor, openItemNote, ratesOn, type JournalLineInput, type JournalName, type JournalTaxRate } from "@/lib/journal";
import { toString as decimalString } from "@/lib/decimal";
import type { AccountOption } from "@/lib/options";
import { entryLabel } from "@/lib/journal";
import { ALL_COLUMNS, columnsOff, withoutColumns, type TrackedColumns } from "@/lib/trackedColumns";
import type { TrackedColumn } from "@/lib/api";
import { LineBalance } from "@/components/AccountBalanceHint";
import { AccountOptions } from "@/components/AccountOptions";
import type { NamedAccount } from "@/lib/accountTree";
import { checkJournalReference, decideJournalRequest, editJournal, postDueRecurring, postJournal, reclassify, recurringStep, reviewEntry, saveRecurring } from "./actions";
import { ImportLinesDialog, type ImportAnswer } from "./ImportLines";
import { readJournalRows } from "@/lib/journalImport";
import { Cur } from "@/components/CompanyCurrency";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** Tracking columns, last on the line and in this order: class, project, location. */
const KINDS = [["class", "class_id", "Class"], ["project", "project_id", "Project"], ["location", "location_id", "Location"]] as const;
const NONE_HIDDEN: readonly TrackedColumn[] = [];

/** Every kind of account a journal's "+ Add new" may open: income, expense, cost of sales and asset accounts. */
const JOURNAL_ACCOUNT_CHOICES: NewAccountChoice[] = ["operating", "cogs", "sales", "other_income", "fixed_asset", "prepayment"];

/** Rows a new journal opens with, as on paper: enough for most entries without adding any. */
export const START_ROWS = 8;
const blankRows = (n: number) => Array.from({ length: n }, emptyLine);

/**
 * The lines of a journal: number, account (with "+ Add new"), debit, credit, description, name, dimensions when the
 * company uses them, and the running balance. With grow, a blank row is always kept at the end (typing in the last row
 * opens the next), and choosing an account on an empty row fills in what is left to balance.
 *
 * A line on Accounts receivable or Accounts payable (offered only where the form passes them, with names) goes on one
 * customer's or supplier's account as an open item: its Name is needed and lists only customers or only suppliers, a
 * Due date field appears, and a note under the line says what it does and that nothing is applied yet.
 *
 * `hide`: the class, location or project columns the company turned off for the journal entry form (Settings › Forms).
 * They are not shown, and the lines are sent without what they held.
 */
export function JournalLines({ lines, setLines, accounts, all, dimensions, bad, names, currency, date, taxRates, grow = false, canAddAccount = false, fill = null, onNote, hide = NONE_HIDDEN }: {
  lines: JournalLineInput[]; setLines: (lines: JournalLineInput[]) => void; accounts: Account[]; dimensions: Dimension[]; bad: (name: string) => boolean;
  /** What the assistant prepared for a new journal: each line's account, then its amount on its side, as a person would choose and type them. */
  fill?: Fill | null;
  /** Something of it that could not be put in, said above the form. */
  onNote?: (text: string) => void;
  /** Where the main accounts a journal may not use are found, to show them above their sub-accounts. */
  all?: NamedAccount[];
  names?: JournalName[]; currency?: string; grow?: boolean; canAddAccount?: boolean; hide?: readonly TrackedColumn[];
  /** The journal's date: a line's due date is not before it. */
  date?: string;
  /**
   * Step 12: the tax rates a line may name (the Tax column, after Name). A line with one is the amount before tax; the
   * tax is shown under it and in the totals, and is posted on its own line on the rate's tax account.
   */
  taxRates?: JournalTaxRate[];
}) {
  const [added, setAdded] = useState<AccountOption[]>([]);
  const [adding, setAdding] = useState<number | null>(null);
  const rates = taxRates ?? [];
  const showTax = rates.length > 0;
  const totals = journalTotals(lines, rates);
  // The rates in effect on the journal's date, and a line's own rate even when the date has since moved off it.
  const inEffect = ratesOn(rates, date || todayIn());
  const rateChoices = (l: JournalLineInput) => [...inEffect, ...rates.filter((r) => r.id === l.tax_rate_id && !inEffect.includes(r))];
  const used = KINDS.filter(([kind]) => !hide.includes(kind) && dimensions.some((d) => d.kind === kind));
  const list: AccountOption[] = [...accounts, ...added.filter((a) => !accounts.some((b) => b.id === a.id))];
  const keep = (next: JournalLineInput[]) => setLines(grow && next.length > 0 && !blankLine(next[next.length - 1]) ? [...next, emptyLine()] : next);
  const set = (i: number, patch: Partial<JournalLineInput>) => keep(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const sideOf = (accountId: string) => (names ? controlSide(list.find((a) => a.id === accountId) as { system_key?: string | null } | undefined) : null);
  const chooseAccount = (i: number, accountId: string) => {
    const l = lines[i];
    // A new row's amount: what is left to balance, on the side that balances it.
    const fill = !l.debit && !l.credit ? balancingAmount(lines.filter((_, j) => j !== i), rates) : null;
    // On Accounts receivable or payable the line carries a due date (none yet) and a name of the right kind; elsewhere no due date.
    const side = sideOf(accountId);
    const fits = side === null || namesFor(names ?? [], side).some((n) => n.id === l.contact_id);
    const { due_date: due, ...rest } = l;
    keep(lines.map((x, j) => (j !== i ? x : {
      ...rest, account_id: accountId, ...(fill ? { [fill.side]: groupAmount(fill.amount) } : {}),
      ...(side !== null ? { due_date: due ?? "" } : {}), ...(fits ? {} : { contact_id: undefined }),
    })));
  };
  // The cells of a line, its tracking among them; what it does to a customer's account goes on a row under it.
  const columns = 6 + (names ? 1 : 0) + (showTax ? 1 : 0) + used.length;

  // Filled in by the assistant: line by line, the account through chooseAccount (which brings a due date and a name
  // where the account needs them), then the amount said on its side. One step a render, on the lines the step before left.
  const [fillAt, setFillAt] = useState(0);
  useEffect(() => {
    const entries = fill?.said.entries ?? [];
    if (!fill || fillAt >= entries.length * 2) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const i = Math.floor(fillAt / 2);
      const entry = entries[i];
      if (i >= lines.length) { setLines([...lines, emptyLine()]); return; }   // room for it first
      if (fillAt % 2 === 0) {
        const chosen = fill.accounts[i];
        if (chosen && list.some((a) => a.id === chosen.id)) chooseAccount(i, chosen.id);
        else onNote?.(`Line ${i + 1}: no account was chosen for “${entry.account}”. Choose it on the line.`);
      } else {
        set(i, entry.side === "debit" ? { debit: groupAmount(entry.amount), credit: "" } : { credit: groupAmount(entry.amount), debit: "" });
      }
      setFillAt(fillAt + 1);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill, fillAt, lines.length]);

  return (
    <>
      <input type="hidden" name="lines" value={JSON.stringify(hide.length > 0 ? lines.map((l) => withoutColumns(l, hide)) : lines)} />
      <LineTable>
        <table data-assist="journal-lines" className="tbl line-cards">
          <thead>
            <tr>
              {/* The amounts, the tax, the tracking and the buttons keep a set width; the account, the description
                  and the name share the rest of the window (28 Dec 2026). With tracking columns those take a little
                  less, so a line still fits on one row on a laptop. */}
              <th scope="col" className="w-8">#</th>
              <th scope="col" className={used.length > 0 ? "w-[20%] min-w-[180px]" : "w-[24%] min-w-[200px]"}>Account</th>
              <th scope="col" className={`${used.length > 0 ? "w-[8.5rem]" : "w-[9.5rem]"} !text-right`}>Debit<Cur code={currency} /></th>
              <th scope="col" className={`${used.length > 0 ? "w-[8.5rem]" : "w-[9.5rem]"} !text-right`}>Credit<Cur code={currency} /></th>
              <th scope="col" className={used.length > 0 ? "min-w-[160px]" : "min-w-[180px]"}>Description</th>
              {names && <th scope="col" className={used.length > 0 ? "w-[14%] min-w-[140px]" : "w-[16%] min-w-[150px]"}>Name</th>}
              {showTax && <th scope="col" className={used.length > 0 ? "w-[9.5rem]" : "w-[11rem]"}>Tax</th>}
              {used.map(([kind, , label]) => <th key={kind} scope="col" className="w-[9.5rem]">{label}</th>)}
              <th scope="col" className="w-[5.5rem]"><span className="sr-only">Copy or remove</span></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const side = sideOf(l.account_id);
              const offered = namesFor(names ?? [], side);
              const note = side ? openItemNote(side, l, names?.find((n) => n.id === l.contact_id)?.name ?? null, `${currency ? `${currency} ` : ""}${groupAmount((l.debit || l.credit).replace(/[,\s]/g, ""))}`) : null;
              const word = side === "receivable" ? "customer" : "supplier";
              const tax = lineTax(l, rates);
              return (
              <Fragment key={i}>
              <tr className={side ? "line-has-more" : undefined}>
                <td className="num text-[13px] text-muted max-sm:hidden">{i + 1}</td>
                <td data-label="Account" className="line-wide">
                  <label className="sr-only" htmlFor={`account-${i}`}>Account, line {i + 1}</label>
                  <select className={`field ${bad(`lines.${i}.account_id`) ? "!border-bad" : ""}`} id={`account-${i}`} value={l.account_id}
                    aria-invalid={bad(`lines.${i}.account_id`) || undefined}
                    onChange={(e) => (e.target.value === ADD_NEW ? setAdding(i) : chooseAccount(i, e.target.value))}>
                    <option value="">Choose…</option>
                    {canAddAccount && <option value={ADD_NEW}>+ Add new</option>}
                    <AccountOptions accounts={list} all={all} />
                  </select>
                  <LineBalance account={list.find((a) => a.id === l.account_id)} />
                </td>
                <td data-label="Debit">
                  <label className="sr-only" htmlFor={`debit-${i}`}>Debit, line {i + 1}</label>
                  <input className={`field num text-right ${bad(`lines.${i}.debit`) ? "!border-bad" : ""}`} id={`debit-${i}`} inputMode="decimal" autoComplete="off" value={l.debit}
                    onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} />
                </td>
                <td data-label="Credit">
                  <label className="sr-only" htmlFor={`credit-${i}`}>Credit, line {i + 1}</label>
                  <input className="field num text-right" id={`credit-${i}`} inputMode="decimal" autoComplete="off" value={l.credit}
                    onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} />
                </td>
                <td data-label="Description" className="line-wide">
                  <label className="sr-only" htmlFor={`desc-${i}`}>Description, line {i + 1}</label>
                  <LineText id={`desc-${i}`} value={l.description} maxLength={255} onChange={(e) => set(i, { description: e.target.value })} />
                </td>
                {names && (
                  <td data-label="Name">
                    <label className="sr-only" htmlFor={`name-${i}`}>Name, line {i + 1}</label>
                    <select className={`field ${bad(`lines.${i}.contact_id`) ? "!border-bad" : ""}`} id={`name-${i}`} value={l.contact_id ?? ""}
                      aria-required={side !== null || undefined} aria-invalid={bad(`lines.${i}.contact_id`) || undefined} aria-describedby={side ? `item-note-${i}` : undefined}
                      onChange={(e) => set(i, { contact_id: e.target.value || undefined })}>
                      <option value="">{side ? `Choose the ${word}…` : "—"}</option>
                      {offered.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                    </select>
                  </td>
                )}
                {showTax && (
                  <td data-label="Tax">
                    <label className="sr-only" htmlFor={`tax-${i}`}>Tax, line {i + 1}</label>
                    <select className={`field ${bad(`lines.${i}.tax_rate_id`) ? "!border-bad" : ""}`} id={`tax-${i}`} value={l.tax_rate_id ?? ""}
                      aria-invalid={bad(`lines.${i}.tax_rate_id`) || undefined} aria-describedby={tax > 0n ? `tax-note-${i}` : undefined}
                      onChange={(e) => set(i, { tax_rate_id: e.target.value || undefined })}>
                      <option value="">—</option>
                      {rateChoices(l).map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                    </select>
                    {tax > 0n && (
                      <span id={`tax-note-${i}`} className="mt-1 block text-[12px] text-muted">
                        + tax <span className="num">{groupAmount(decimalString(tax))}</span> on its own line
                      </span>
                    )}
                  </td>
                )}
                {/* Tracking: class, project, location, columns of the line, so a line is one row (28 Dec 2026). */}
                {used.map(([kind, column, label]) => (
                  <td key={kind} data-label={label}>
                    <label className="sr-only" htmlFor={`${kind}-${i}`}>{label}, line {i + 1}</label>
                    <select className="field min-w-[8.5rem]" id={`${kind}-${i}`} value={l[column] ?? ""} onChange={(e) => set(i, { [column]: e.target.value || undefined })}>
                      <option value="">—</option>
                      {dimensions.filter((d) => d.kind === kind).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </td>
                ))}
                <td className="line-remove whitespace-nowrap">
                  {!blankLine(l) && (
                    <button type="button" className="btn !px-2" aria-label={`Copy line ${i + 1}`} title="Copy the line below it"
                      onClick={() => keep([...lines.slice(0, i + 1), { ...l }, ...lines.slice(i + 1)])}>⧉</button>
                  )}
                  {lines.length > 2 && <button type="button" className="btn !px-2" onClick={() => keep(lines.filter((_, j) => j !== i))} aria-label={`Remove line ${i + 1}`}>×</button>}
                </td>
              </tr>
              {side && (
                <tr className="line-more">
                  <td className="max-sm:hidden" />
                  <td colSpan={columns - 1} className="line-wide">
                    {/* A customer's or supplier's account (a control account): its due date and what the line does
                        to their account, under the line it belongs to. Only these lines have it. */}
                    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                      <div>
                        <label className="field-label" htmlFor={`due-${i}`}>Due date, line {i + 1}</label>
                        <DateInput className={`field ${bad(`lines.${i}.due_date`) ? "!border-bad" : ""}`} id={`due-${i}`} value={l.due_date ?? ""} min={date} onValue={(v) => set(i, { due_date: v })} />
                      </div>
                      <p id={`item-note-${i}`} className="min-w-[240px] flex-1 text-[13px] text-muted">
                        {note ? (
                          <>{note.text} {note.unapplied} {note.usual} <Link href={note.href} className="font-semibold text-brand hover:underline">{note.link}</Link>.</>
                        ) : (
                          <>This line goes on one {word}&apos;s account as an open item: choose the {word} under Name and enter the amount. It is not applied to {side === "receivable" ? "an invoice" : "a bill"} by itself.</>
                        )}
                        {" "}Leave the due date blank to age it from the journal&apos;s date.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
              );
            })}
          </tbody>
          <tfoot data-assist="journal-balance">
            <tr className="border-t-2 border-ink font-bold">
              <td className="max-sm:hidden" />
              <td className="line-wide">
                {totals.balanced ? "Balanced" : totals.difference === "0.00" ? "Total" : `Out by ${totals.difference.replace("-", "")}`}
                {totals.tax !== "0.00" && <span className="block text-[12px] font-normal text-muted">Tax included: <span className="num">{groupAmount(totals.tax)}</span></span>}
              </td>
              <td data-label="Total debit" className="num text-right">{totals.debit}</td><td data-label="Total credit" className="num text-right">{totals.credit}</td>
              <td colSpan={columns - 4} className="max-sm:hidden" />
            </tr>
          </tfoot>
        </table>
      </LineTable>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-assist="add-line" className="btn" onClick={() => setLines([...lines, ...blankRows(grow ? 4 : 1)])}>{grow ? "Add lines" : "Add a line"}</button>
        {grow && <button type="button" className="btn" onClick={() => setLines(blankRows(START_ROWS))}>Clear all lines</button>}
      </div>
      {adding !== null && (
        <AddAccount choices={JOURNAL_ACCOUNT_CHOICES} onClose={() => setAdding(null)}
          onAdded={(a) => {
            setAdded((as) => withAccount(as, a));
            chooseAccount(adding, a.id);
            setAdding(null);
          }} />
      )}
    </>
  );
}

/**
 * The journal number, checked as it is typed: a number another standing journal has is flagged at once, with the next
 * free one to use instead. An edited journal may keep its own.
 */
function JournalNumberField({ defaultValue, entryId, invalid, error }: { defaultValue: string; entryId?: string; invalid?: boolean; error?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(defaultValue);
  const [answer, setAnswer] = useState<{ key: string; message: string; suggestion: string | null } | null>(null);
  const key = typed.trim().toLowerCase();
  useEffect(() => {
    if (key === "") return;
    let gone = false;
    const timer = setTimeout(async () => {
      const check = await checkJournalReference(typed, entryId);
      if (gone) return;
      setAnswer(check && !check.free ? { key, message: check.message ?? "That number is used.", suggestion: check.suggestion } : null);
    }, 400);
    return () => { gone = true; clearTimeout(timer); };
  }, [typed, entryId, key]);
  const clash = answer?.key === key ? answer : null;
  const use = (n: string) => {
    if (input.current) { input.current.value = n; input.current.focus(); }
    setTyped(n);
  };
  const flagged = invalid || clash !== null;
  return (
    <div>
      <label className="field-label" htmlFor="reference">Journal no.</label>
      <input ref={input} className={`field num ${flagged ? "!border-bad" : ""}`} id="reference" name="reference" defaultValue={defaultValue} maxLength={40} autoComplete="off" required
        aria-invalid={flagged || undefined} aria-describedby="reference-hint"
        onInput={(e) => setTyped(e.currentTarget.value)} onBlur={(e) => setTyped(e.currentTarget.value)} />
      {clash ? (
        <div id="reference-hint" role="alert" className="mt-1.5 text-[13px] text-bad">
          <p>{clash.message}</p>
          {clash.suggestion && <button type="button" className="btn mt-1.5" onClick={() => use(clash.suggestion!)}>Use {clash.suggestion}</button>}
        </div>
      ) : error ? (
        <p id="reference-hint" role="alert" className="mt-1.5 text-[13px] text-bad">{error}</p>
      ) : (
        <p id="reference-hint" className="mt-1.5 text-[13px] text-muted">Filled in with the next number; change it if you number journals your own way.</p>
      )}
    </div>
  );
}

type JournalOptions = { accounts: Account[]; dimensions: Dimension[]; names: JournalName[]; baseCurrency: string; currencies: string[]; taxRates?: JournalTaxRate[] };

/**
 * A manual journal: date, journal number, currency and rate when another, a memo of several lines, and balanced lines
 * (opening with eight rows). New: optionally the day it reverses, then "Save and close" or "Save and new", or Save draft
 * to finish later (E2; `draft` opens one again as saved). Edit: the journal as posted, and what changed and why; saving
 * keeps its number and shows the new figures; the version before stays in its History.
 */
export function JournalForm({ options, nextReference, entry, saved, draft, acknowledged = [], columns = ALL_COLUMNS }: {
  options: JournalOptions; nextReference?: string; entry?: JournalDetail; saved?: string; draft?: TransactionDraftDetail | null;
  /** An edit begun after the pop-up on the journal's page: what was confirmed there, sent with the save. */
  acknowledged?: AckKind[];
  /** The class, location and project columns the company shows on this form (Settings › Forms): one turned off is not asked and not sent. */
  columns?: TrackedColumns;
}) {
  const editing = entry !== undefined;
  const hide = columnsOff(columns);
  const [state, action, pending] = useActionState(editing ? editJournal : postJournal, undefined);
  const today = todayIn();
  const base = options.baseCurrency;
  const kept = (n: string) => field(draft?.payload, n);
  const [date, setDate] = useState(entry?.date ?? kept("date") ?? today);
  const [currency, setCurrency] = useState(entry?.currency ?? kept("currency") ?? base);
  const [rate, setRate] = useState(entry && entry.currency !== base ? entry.fx_rate : kept("fx_rate") ?? "1");
  const foreign = currency !== base;
  const [lines, setLines] = useState<JournalLineInput[]>(() => {
    if (draft) {
      const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
      const savedLines = rows(draft.payload, "lines").map((l): JournalLineInput => ({
        account_id: text(l.account_id), debit: text(l.debit) ? groupAmount(text(l.debit)) : "", credit: text(l.credit) ? groupAmount(text(l.credit)) : "",
        description: text(l.description), ...(text(l.contact_id) ? { contact_id: text(l.contact_id) } : {}), ...(text(l.location_id) ? { location_id: text(l.location_id) } : {}),
        ...(text(l.class_id) ? { class_id: text(l.class_id) } : {}), ...(text(l.project_id) ? { project_id: text(l.project_id) } : {}),
        ...(text(l.tax_rate_id) ? { tax_rate_id: text(l.tax_rate_id) } : {}),
        // A line on Accounts receivable or payable was saved with its due date (null when it had none).
        ...("due_date" in l ? { due_date: text(l.due_date) } : {}),
      }));
      return [...savedLines, ...blankRows(Math.max(2, START_ROWS - savedLines.length))];
    }
    if (!entry) return blankRows(START_ROWS);
    // As posted: the amounts in the journal's own currency (amount_txn), so a dollar journal opens in dollars.
    // The tax lines are left out: they are worked out again from the line before each (step 12).
    const posted = entry.lines.filter((l) => !l.tax_line).map((l): JournalLineInput => {
      const own = entry.currency !== (entry.base_currency ?? base) ? l.amount_txn.replace(/^-/, "") : l.debit !== "0.00" ? l.debit : l.credit;
      const debit = l.debit !== "0.00";
      return {
        account_id: l.account_id, debit: debit ? groupAmount(own) : "", credit: debit ? "" : groupAmount(own), description: l.description ?? "",
        ...(l.contact_id ? { contact_id: l.contact_id } : {}), ...(l.location_id ? { location_id: l.location_id } : {}),
        ...(l.class_id ? { class_id: l.class_id } : {}), ...(l.project_id ? { project_id: l.project_id } : {}),
        ...(l.tax_rate_id ? { tax_rate_id: l.tax_rate_id } : {}),
        // A line on Accounts receivable or payable opens with its open item's due date.
        ...(l.control ? { due_date: l.open_item?.due_date ?? "" } : {}),
      };
    });
    return [...posted, ...blankRows(Math.max(2, START_ROWS - posted.length))];
  });
  // A new journal's lines, kept in this browser with the rest until posted; a reopened draft shows what was saved instead.
  // Only what this company has: an account, name or tax rate of another company is dropped (lib/formDraft known).
  const keptLines = useStateDraft("lines", lines, (v: JournalLineInput[]) => {
    const [accountIds, nameIds, rateIds] = [options.accounts.map((a) => a.id), options.names.map((n) => n.id), (options.taxRates ?? []).map((r) => r.id)];
    setLines(v.map((l) => {
      const { contact_id: contact, tax_rate_id: rate, ...rest } = l;
      return { ...rest, account_id: known(l.account_id, accountIds), ...(contact && nameIds.includes(contact) ? { contact_id: contact } : {}), ...(rate && rateIds.includes(rate) ? { tax_rate_id: rate } : {}) };
    }));
  }, !editing && !draft);
  // A new journal filled in by the assistant: kept as typed from the start; its date and memo go in as typing would.
  const fill = useAssistFill("journal", !editing && !draft);
  const [fillNotes, setFillNotes] = useState<string[]>([]);
  const formEl = useRef<HTMLFormElement>(null);
  const { prefs } = useDates();
  useEffect(() => {
    if (!fill) return;
    keptLines.touch();
    const t = setTimeout(() => {
      if (!formEl.current) return;
      apply(formEl.current, [
        ...(fill.said.date ? [[`date${TYPED}`, formatDate(fill.said.date, prefs, "")] as [string, string]] : []),
        ...(fill.said.memo ? [["memo", fill.said.memo] as [string, string]] : []),
      ]);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill]);
  // Import lines (30 Dec 2026): a file's rows put on the lines (ImportLines.tsx, lib/journalImport.ts), then the
  // journal's own fields the file gives, filled in as typing would once the lines and the currency are on the form;
  // above the lines, how many came in and what is left to finish on them.
  const [imported, setImported] = useState<{ count: number; fileName?: string; notes: string[]; ignored: string[] } | null>(null);
  const [importFields, setImportFields] = useState<{ fields: [string, string][] } | null>(null);
  useEffect(() => {
    if (!importFields) return;
    const t = setTimeout(() => {
      const f = formEl.current;
      if (!f) return;
      const memo = f.elements.namedItem("memo");
      // A memo already written is kept.
      apply(f, importFields.fields.filter(([n]) => n !== "memo" || (memo instanceof HTMLTextAreaElement && memo.value.trim() === "")));
    }, 0);
    return () => clearTimeout(t);
  }, [importFields]);
  const importRows = (rows: string[][], fileName: string | undefined, keep: boolean): ImportAnswer => {
    const before = keep ? lines.filter((l) => !blankLine(l)) : [];
    const read = readJournalRows(rows, {
      accounts: options.accounts, base, currency, currencies: options.currencies, names: options.names, dimensions: options.dimensions,
      taxRates: options.taxRates ?? [], date, prefs, firstLine: before.length + 1, off: hide,
    });
    if (!read.ok) return { error: read.error, several: read.several };
    const j = read.journal;
    if (j.currency) setCurrency(j.currency);
    const all = [...before, ...j.lines];
    setLines([...all, ...blankRows(Math.max(2, START_ROWS - all.length))]);
    keptLines.touch();
    setChanged(true);
    setImported({ count: j.lines.length, fileName, notes: j.notes, ignored: j.ignored });
    const fields: [string, string][] = [];
    if (j.date) fields.push([`date${TYPED}`, formatDate(j.date, prefs, "")]);
    if (j.reference) fields.push(["reference", j.reference]);
    if (j.memo) fields.push(["memo", j.memo]);
    if (j.fxRate) fields.push(["fx_rate", j.fxRate]);
    setImportFields(fields.length > 0 ? { fields } : null);
    return null;
  };
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  // Accounts receivable and payable are offered here: a line on one names its customer or supplier.
  const accounts = journalAccounts(options.accounts, base, currency, true);
  // Checks before saving (components/assist/ThingsToCheck.tsx): asked for only once the person has changed something,
  // with the lines that name an account and an amount.
  const [changed, setChanged] = useState(false);
  const checked = lines.filter((l) => l.account_id && (l.debit.trim() || l.credit.trim())).map((l) => ({
    account_id: l.account_id, debit: l.debit.trim() ? plainAmount(l.debit) : null, credit: l.credit.trim() ? plainAmount(l.credit) : null, contact_id: l.contact_id ?? null,
  }));

  return (
    <ActionForm ref={formEl} action={action} state={state} pending={pending} draft={!draft} drafts={editing || draft ? [] : [keptLines]} className="grid gap-4"
      onChangeCapture={() => { if (!changed) setChanged(true); }}>
      <Message state={state} />
      <AssistNotice fill={fill} notes={fillNotes} />
      {saved && !state && (
        <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">
          {saved === "request" ? "Saved: the journal waits for approval." : `Saved as journal ${saved}. Enter the next journal.`}
        </p>
      )}
      {editing && <input type="hidden" name="id" value={entry.id} />}
      {editing && <AcknowledgedFields kinds={acknowledged} />}
      {draft && <>
        <input type="hidden" name="draft_id" value={draft.id} />
        <input type="hidden" name="draft_version" value={draft.lock_version} />
      </>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <div>
          <label className="field-label" htmlFor="date">Journal date</label>
          <DateInput className={`field ${bad("date") ? "!border-bad" : ""}`} id="date" name="date" max={today} defaultValue={date} required
            onValue={setDate} />
        </div>
        <JournalNumberField defaultValue={(entry ? entry.reference : null) ?? kept("reference") ?? nextReference ?? ""} entryId={entry?.id} invalid={bad("reference")} error={state?.fields?.reference?.[0]} />
        <CurrencyRateFields currencies={options.currencies} base={base} currency={currency} onCurrency={setCurrency} date={date} rate={rate} onRate={setRate}
          invalidCurrency={bad("currency")} invalidRate={bad("fx_rate")} typedAtStart={(editing && foreign) || (foreign && kept("fx_rate") !== undefined)} />
        {!editing && (
          <div>
            <label className="field-label" htmlFor="reverse_on">Reverse on</label>
            <DateInput className={`field ${bad("reverse_on") ? "!border-bad" : ""}`} id="reverse_on" name="reverse_on" defaultValue={kept("reverse_on")} aria-describedby="reverse_on_help" />
            <p id="reverse_on_help" className="mt-1 text-[12px] text-muted">For an accrual: its reversal posts with it, dated this day.</p>
          </div>
        )}
      </div>
      {imported && (
        <div role="status" data-import-notice="" className={`rounded-lg border px-3 py-2 text-[13px] text-ink ${imported.notes.length > 0 ? "border-[#f5d58a] bg-warn-tint/60" : "border-[#cfe3dc] bg-[#f0faf7]"}`}>
          <p>
            <b>{imported.count === 1 ? "1 line" : `${imported.count} lines`} imported{imported.fileName ? ` from ${imported.fileName}` : ""}.</b>{" "}
            {imported.notes.length > 0 ? "Finish what is listed here on the lines, check the rest, then save." : "Check them, then save."}
          </p>
          {imported.notes.length > 0 && <ul className="mt-1 list-disc pl-5">{imported.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          {imported.ignored.length > 0 && <p className="mt-1 text-muted">Columns not read: {imported.ignored.join(", ")}.</p>}
        </div>
      )}
      {!editing && <ImportLinesDialog hasLines={lines.some((l) => !blankLine(l))} onRows={importRows} />}
      <JournalLines lines={lines} setLines={setLines} accounts={accounts} all={options.accounts} dimensions={options.dimensions} bad={bad} names={options.names} date={date} taxRates={options.taxRates}
        currency={currency} grow canAddAccount
        fill={fill} onNote={(text) => setFillNotes((n) => (n.includes(text) ? n : [...n, text]))} hide={hide} />
      <div className="grid gap-3 md:grid-cols-2">
        <div className="min-w-0">
          <label className="field-label" htmlFor="memo">Memo</label>
          <textarea className={`field min-h-[76px] resize-y [field-sizing:content] ${bad("memo") ? "!border-bad" : ""}`} id="memo" name="memo" rows={3} maxLength={4000} required
            defaultValue={entry?.memo ?? kept("memo") ?? ""} placeholder="What the entry is for, such as November rent accrued. Several lines are fine." />
        </div>
        {editing && (
          <div className="min-w-0">
            <label className="field-label" htmlFor="reason">What changed and why</label>
            <textarea className={`field min-h-[76px] resize-y [field-sizing:content] ${bad("reason") ? "!border-bad" : ""}`} id="reason" name="reason" rows={3} maxLength={500} required minLength={3}
              placeholder="Such as: the landlord billed 450, not 400" />
            <p className="mt-1 text-[12px] text-muted">Kept with this version in the journal&apos;s history, with your name and the time.</p>
          </div>
        )}
      </div>
      <ThingsToCheck form="journal" values={changed && checked.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? { date, lines: checked } : null} />
      <p className="text-[13px] text-muted">
        {editing
          ? <>Journal {entryLabel(entry)} keeps its number and shows the new figures; the version before stays in its History. Nothing is deleted.</>
          : "A posted journal can be edited later; every version is kept. A draft posts nothing until you post it."}
      </p>
      <EntryBar cancel={editing ? `/journal/${encodeURIComponent(entry.id)}` : undefined}>
        {/* E2: a new journal may be kept as a draft to finish later; nothing is in the books until it is posted. A posted
            one being edited is saved or left as it is. */}
        <SaveButtons intent="post" pending={pending} draft={editing ? false : "free"} andNew={!editing} />
      </EntryBar>
    </ActionForm>
  );
}

/** Set up or edit a recurring journal: a name, a schedule, and the lines each posting carries. */
export function RecurringForm({ accounts, above, dimensions, template }: {
  accounts: Account[]; dimensions: Dimension[]; template?: RecurringJournal;
  /** The main accounts above the listed ones that a journal may not use (lib/accountTree.ts ancestorsOf). */
  above?: NamedAccount[];
}) {
  const [state, action, pending] = useActionState(saveRecurring, undefined);
  const today = todayIn();
  const [lines, setLines] = useState<JournalLineInput[]>(template?.lines?.map((l) => ({
    account_id: l.account_id, debit: groupAmount(l.debit), credit: groupAmount(l.credit), description: l.description ?? "",
    ...(l.location_id ? { location_id: l.location_id } : {}), ...(l.class_id ? { class_id: l.class_id } : {}), ...(l.project_id ? { project_id: l.project_id } : {}),
  })) ?? [emptyLine(), emptyLine()]);
  const bad = (n: string) => Boolean(state?.fields?.[n]);

  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-4">
      <Message state={state} />
      {template && <input type="hidden" name="id" value={template.id} />}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <div className="min-w-0">
          <label className="field-label" htmlFor="name">Name</label>
          <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="name" name="name" maxLength={120} defaultValue={template?.name} required placeholder="Office rent" />
        </div>
        <div className="col-span-2 min-w-0">
          <label className="field-label" htmlFor="memo">Memo on each entry</label>
          <LineText className={`field ${bad("memo") ? "!border-bad" : ""}`} id="memo" name="memo" maxLength={500} defaultValue={template?.memo} required placeholder="Office rent for the month" />
        </div>
        <div>
          <label className="field-label" htmlFor="frequency">Repeats</label>
          <select className={`field ${bad("frequency") ? "!border-bad" : ""}`} id="frequency" name="frequency" defaultValue={template?.frequency ?? "monthly"} required>
            {FREQUENCIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="next_on">{template ? "Next entry on" : "First entry on"}</label>
          <DateInput className={`field ${bad("next_on") ? "!border-bad" : ""}`} id="next_on" name="next_on" defaultValue={template?.next_on ?? today} required />
        </div>
        <div>
          <label className="field-label" htmlFor="ends_on">Last entry by</label>
          <DateInput className={`field ${bad("ends_on") ? "!border-bad" : ""}`} id="ends_on" name="ends_on" defaultValue={template?.ends_on ?? ""} />
        </div>
      </div>
      <JournalLines lines={lines} setLines={setLines} accounts={accounts} all={above} dimensions={dimensions} bad={bad} />
      {!template && <EntryBar><button type="submit" data-assist="save-recurring-journal" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Set up recurring journal"}</button></EntryBar>}
      <div className="flex flex-wrap items-center gap-2">
        {template && <button type="submit" data-assist="save-recurring-journal" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>}
        <span className="text-[13px] text-muted">
          Each entry posts on its date without approval, so the total stays within the company&apos;s approval limit. {template ? "Saving makes it post as you." : ""}
        </span>
      </div>
    </ActionForm>
  );
}

type ReclassLine = { line_id: string; date: string; entry: number; journal_no?: string | null; entry_id: string; description: string | null; memo: string | null; debit: string; credit: string; movable: boolean };

/** Reclassify in bulk: tick lines of one account, choose where they go; one manual journal moves them. */
export function ReclassifyForm({ lines, accounts, above = [], fromAccountId }: {
  lines: ReclassLine[]; accounts: Account[]; fromAccountId: string;
  /** The main accounts above the listed ones that a journal may not use (lib/accountTree.ts ancestorsOf). */
  above?: NamedAccount[];
}) {
  const [state, action, pending] = useActionState(reclassify, undefined);
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-4">
      <Message state={state} />
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th scope="col"><span className="sr-only">Move</span></th><th scope="col">Date</th><th scope="col">Journal no.</th><th scope="col">What</th><th scope="col" className="!text-right">Debit<Cur /></th><th scope="col" className="!text-right">Credit<Cur /></th></tr></thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={6} className="text-muted">No lines in this period.</td></tr>}
            {lines.map((l) => (
              <tr key={l.line_id}>
                <td>
                  {l.movable ? (
                    <><label className="sr-only" htmlFor={`line-${l.line_id}`}>Move the line of journal {entryLabel({ number: l.entry, display_number: l.journal_no })}</label>
                    <input type="checkbox" id={`line-${l.line_id}`} name="line_ids" value={l.line_id} /></>
                  ) : <span className="text-[12px] text-muted">reversed</span>}
                </td>
                <td className="num"><Dt v={l.date} /></td>
                <td className="num"><Link href={`/journal/${encodeURIComponent(l.entry_id)}`} className="hover:underline">{entryLabel({ number: l.entry, display_number: l.journal_no })}</Link></td>
                <td>{l.description ?? l.memo ?? ""}</td>
                <td className="num text-right">{l.debit === "0.00" ? "" : l.debit}</td>
                <td className="num text-right">{l.credit === "0.00" ? "" : l.credit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <div className="min-w-0">
          <label className="field-label" htmlFor="to_account_id">Move them to</label>
          <select className={`field ${bad("to_account_id") || bad("lines.1.account_id") ? "!border-bad" : ""}`} id="to_account_id" name="to_account_id" defaultValue="" required>
            <option value="">Choose…</option>
            {/* The account the lines leave is not offered, but still heads its sub-accounts. */}
            <AccountOptions accounts={accounts.filter((a) => a.id !== fromAccountId)} all={[...accounts, ...above]} />
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="reclass_date">Date of the journal</label>
          <DateInput className={`field ${bad("date") ? "!border-bad" : ""}`} id="reclass_date" name="date" max={today} defaultValue={today} required />
        </div>
        <div className="col-span-2 min-w-0">
          <label className="field-label" htmlFor="reclass_memo">Memo</label>
          <LineText className="field" id="reclass_memo" name="memo" maxLength={500} placeholder="Reclassification from one account to the other" />
        </div>
      </div>
      <p className="text-[13px] text-muted">The lines stay where they were posted; one journal takes each off this account and puts it on the new one.</p>
      <EntryBar cancel="/journal"><button type="submit" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Moving…" : "Move the ticked lines"}</button></EntryBar>
    </ActionForm>
  );
}

/** Mark one entry of the review queue reviewed, with an optional note. */
export function ReviewEntry({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useActionState(reviewEntry, undefined);
  if (state?.notice) return <p role="status" className="text-[13px] font-semibold text-good">{state.notice}</p>;
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`note-${id}`}>Note on journal {label}</label>
      <LineText className="field !w-44 !py-1 text-[13px]" id={`note-${id}`} name="note" maxLength={500} placeholder="Note" />
      <button type="submit" className="btn !py-1 text-[13px]" disabled={pending}>Reviewed</button>
      {state?.error && <span role="alert" className="text-[12px] font-semibold text-bad">{state.error}</span>}
    </ActionForm>
  );
}

/** Pause a recurring journal, or resume it from its next date or a later one. */
export function RecurringStep({ id, active, nextOn }: { id: string; active: boolean; nextOn: string }) {
  const [state, action, pending] = useActionState(recurringStep, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-end gap-2">
      <div className="w-full"><Message state={state} /></div>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="step" value={active ? "pause" : "resume"} />
      {!active && (
        <div>
          <label className="field-label" htmlFor="resume_next_on">Resume from</label>
          <DateInput className="field" id="resume_next_on" name="next_on" defaultValue={nextOn} />
        </div>
      )}
      <button type="submit" className="btn" disabled={pending}>{active ? "Pause" : "Resume"}</button>
    </ActionForm>
  );
}

/** Post every recurring journal that has come due now, instead of waiting for the hourly run. */
export function PostDue({ due }: { due: number }) {
  const [state, action, pending] = useActionState(postDueRecurring, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-center gap-2">
      <button type="submit" className="btn btn-primary" disabled={pending || due === 0}>{pending ? "Posting…" : `Post what is due (${due})`}</button>
      <Message state={state} />
    </ActionForm>
  );
}

/**
 * Approve or reject (with a note) a journal someone else asked for; or withdraw your own. Approving an edit makes the
 * edit, so what it touches (`warnings`: reconciled, matched, closed books) is confirmed by the approver first.
 */
export function DecideRequest({ id, canApprove, canWithdraw, warnings }: { id: string; canApprove: boolean; canWithdraw: boolean; warnings?: EditWarning[] }) {
  const [state, action, pending] = useActionState(decideJournalRequest, undefined);
  return (
    <div className="grid gap-4">
      <Message state={state} />
      {canApprove && (
        <>
          <ActionForm action={action} state={state} pending={pending}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="step" value="approve" />
            <ConfirmSubmit warnings={warnings} verb="edit" className="btn btn-primary" disabled={pending}>Approve and post</ConfirmSubmit>
            <span className="ml-3 text-[13px] text-muted">It is checked again and posted as asked, with you as the person who posted it.</span>
          </ActionForm>
          <ActionForm action={action} state={state} pending={pending} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="step" value="reject" />
            <div className="min-w-[260px] flex-1">
              <label className="field-label" htmlFor="reject_note">Why reject it</label>
              <LineText className="field" id="reject_note" name="note" maxLength={500} required />
            </div>
            <button type="submit" className="btn" disabled={pending}>Reject</button>
          </ActionForm>
        </>
      )}
      {canWithdraw && (
        <ActionForm action={action} state={state} pending={pending}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="step" value="withdraw" />
          <button type="submit" className="btn" disabled={pending}>Withdraw my request</button>
        </ActionForm>
      )}
    </div>
  );
}

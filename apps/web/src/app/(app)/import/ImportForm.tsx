"use client";

import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import Link from "@/components/Link";
import { useActionState } from "react";
import { FilePicker } from "@/components/document/FilePicker";
import { DATE_FORMATS, type DateFormat } from "@/lib/dates";
import { ADDS_CONTACTS, importFileProblem, importSummary, type ImportKind } from "@/lib/imports";
import { runImport } from "./actions";
import { Dt } from "@/components/Dt";
import { groupAmount } from "@/lib/amountFormat";

/** Step 11: the imports whose files carry dates, and so offer "Dates in this file are written as". */
const DATED: ImportKind[] = ["open-invoices", "open-bills", "stock-on-hand", "fixed-assets", "journals"];

const DATE_WORDS: Record<DateFormat, string> = { "DD/MM/YYYY": "Day first: 15/06/2026", "MM/DD/YYYY": "Month first: 06/15/2026", "YYYY-MM-DD": "Year first: 2026-06-15" };

/**
 * An Excel or CSV file (or pasted lines): Check runs every row and keeps nothing; Import adds them all, or none.
 * Step 11: after a check, Match your columns shows each heading of the file with the field it is read as; the file
 * stays chosen, so a changed match is checked again at once. The form is cleared only once an import went in.
 */
export function ImportForm({ kind, example, dateFormat }: { kind: ImportKind; example: string; dateFormat: DateFormat }) {
  const [state, action, pending] = useActionState(runImport, undefined);
  const r = state?.result;
  const m = state?.matching;
  const adds = ADDS_CONTACTS[kind];
  return (
    <ActionForm key={state?.importedAt ?? 0} action={action} state={state} pending={pending} resetOnSuccess={false} className="grid gap-3">
      <input type="hidden" name="kind" value={kind} />
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {r && (
        <p role="status" className={`rounded-lg px-3 py-2 text-[13px] font-semibold ${r.errors.length ? "bg-warn-tint text-warn" : "bg-good-tint text-good"}`}>
          {importSummary(r)}
          {r.ignored_columns.length > 0 && <span className="block font-normal">Columns not read: {r.ignored_columns.join(", ")}.</span>}
        </p>
      )}
      {r && r.left_out && r.left_out.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tbl">
            <caption className="text-left text-[13px] font-semibold">Left out of the chart</caption>
            <thead><tr><th scope="col">Row</th><th scope="col">Name</th><th scope="col">Why, and where it goes</th></tr></thead>
            <tbody>{r.left_out.map((e) => <tr key={e.row}><td className="num">{e.row}</td><td>{e.name ?? ""}</td><td className="text-[13px]">{e.reason}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {r && r.looks_like_bank && r.looks_like_bank.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tbl">
            <caption className="text-left text-[13px] font-semibold">These look like bank, wallet or cash accounts</caption>
            <thead><tr><th scope="col">Row</th><th scope="col">Name</th><th scope="col">What to do</th></tr></thead>
            <tbody>{r.looks_like_bank.map((e) => <tr key={e.row}><td className="num">{e.row}</td><td>{e.name}</td><td className="text-[13px]">{e.reason}</td></tr>)}</tbody>
          </table>
          <p className="mt-1 text-[13px] text-muted">
            Take them out of the file and import them under <Link href="/import?kind=bank-accounts" className="font-semibold text-brand hover:underline">Bank and cash accounts</Link>,
            or, once imported, open each one in the chart and choose &quot;This is a bank, wallet or cash account&quot;.
          </p>
        </div>
      )}
      {r && r.warnings && r.warnings.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tbl">
            <caption className="text-left text-[13px] font-semibold">Worth a look (the file can still be imported)</caption>
            <thead><tr><th scope="col">Row</th><th scope="col">Journal</th><th scope="col">What was noticed</th></tr></thead>
            <tbody>{r.warnings.map((e, i) => <tr key={i}><td className="num">{e.row}</td><td>{e.name ?? ""}</td><td className="text-[13px]">{e.messages.join(" ")}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {r && r.summary && r.summary.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tbl">
            <caption className="text-left text-[13px] font-semibold">The journals in the file</caption>
            <thead><tr><th scope="col">Journal</th><th scope="col">Date</th><th scope="col">Rows</th><th scope="col" className="!text-right">Debit</th><th scope="col" className="!text-right">Credit</th><th scope="col" className="!text-right">Tax</th><th scope="col">Check</th></tr></thead>
            <tbody>
              {r.summary.map((s, i) => (
                <tr key={i}>
                  <td>{s.journal ?? "Next number"}</td><td className="num"><Dt v={s.date} /></td>
                  <td className="num">{s.rows[0] === s.rows[1] ? s.rows[0] : `${s.rows[0]}–${s.rows[1]}`}</td>
                  <td className="num text-right">{s.currency} {groupAmount(s.debit)}</td><td className="num text-right">{s.currency} {groupAmount(s.credit)}</td>
                  <td className="num text-right">{s.tax === "0.00" ? "" : groupAmount(s.tax)}</td>
                  <td className={`text-[13px] font-semibold ${s.ok ? "text-good" : "text-bad"}`}>{s.ok ? "Fine" : s.balanced ? "See the rows below" : "Does not balance"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r && r.errors.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Row</th><th scope="col">Name</th><th scope="col">What to fix</th></tr></thead>
            <tbody>{r.errors.map((e, i) => <tr key={i}><td className="num">{e.row}</td><td>{e.name ?? ""}</td><td className="text-[13px]">{e.messages.join(" ")}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <div>
        <label className="field-label" htmlFor="file">Excel or CSV file</label>
        <FilePicker id="file" name="file" problemOf={importFileProblem} accept=".xlsx,.csv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hint="An Excel workbook (.xlsx) of up to 5 MB, or a CSV file of up to 900 KB." />
      </div>
      <div>
        <label className="field-label" htmlFor="csv">Or paste the lines (the first line names the columns)</label>
        <textarea className="field num min-h-[120px] text-[12px]" id="csv" name="csv" placeholder={example} />
      </div>
      {m && (
        <fieldset key={m.chosen.join("|")} className="rounded-lg border border-line p-3">
          <legend className="px-1 text-[13px] font-semibold">Match your columns</legend>
          <p className="mb-2 text-[13px] text-muted">Each column of your file, and what Evenbooks reads it as. Change any that are wrong, then check again.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {m.headings.map((h, i) => (
              <div key={i}>
                <label className="field-label" htmlFor={`col_${i}`}>{h || `Column ${i + 1}`}</label>
                <select className="field" id={`col_${i}`} name={`col_${i}`} defaultValue={m.chosen[i] ?? ""}>
                  <option value="">Not read</option>
                  {m.fields.map((f) => <option key={f.field} value={f.heading}>{f.label}{f.required ? " (required)" : ""}</option>)}
                </select>
              </div>
            ))}
          </div>
        </fieldset>
      )}
      {DATED.includes(kind) && (
        <div className="max-w-[320px]">
          <label className="field-label" htmlFor="date_format">Dates in this file are written</label>
          <select className="field" id="date_format" name="date_format" defaultValue={dateFormat}>
            {DATE_FORMATS.map((f) => <option key={f} value={f}>{DATE_WORDS[f]}{f === dateFormat ? " (your setting)" : ""}</option>)}
          </select>
          <p className="mt-1 text-[13px] text-muted">A date such as 2026-06-15, and an Excel date cell, are always read as they are.</p>
        </div>
      )}
      {adds && (
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" name="add_contacts" value="1" defaultChecked className="mt-0.5 size-4" />
          <span>Add {adds} that are not in Evenbooks yet<span className="block text-[13px] text-muted">
            Check lists who would be added. Email, Phone and TIN columns fill in the new {adds === "customers" ? "customer" : adds === "suppliers" ? "supplier" : "customer or supplier"}.
            {adds === "customers and suppliers" && " A name on Accounts payable is added as a supplier, any other as a customer."}
          </span></span>
        </label>
      )}
      <EntryBar>
        <button type="submit" name="mode" value="check" className="btn" disabled={pending}>{pending ? "Working…" : "Check"}</button>
        <button type="submit" name="mode" value="import" data-entry-main="" className="btn btn-primary" disabled={pending}>Import</button>
      </EntryBar>
    </ActionForm>
  );
}

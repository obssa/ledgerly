"use client";

import { ActionForm } from "@/components/ActionForm";
import Link from "@/components/Link";
import { useActionState } from "react";
import { FilePicker } from "@/components/document/FilePicker";
import { importFileProblem, importSummary, type ImportKind } from "@/lib/imports";
import { runImport } from "./actions";

/** An Excel or CSV file (or pasted lines): Check runs every row and keeps nothing; Import adds them all, or none. */
export function ImportForm({ kind, example }: { kind: ImportKind; example: string }) {
  const [state, action, pending] = useActionState(runImport, undefined);
  const r = state?.result;
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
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
      {r && r.errors.length > 0 && (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Row</th><th scope="col">Name</th><th scope="col">What to fix</th></tr></thead>
            <tbody>{r.errors.map((e) => <tr key={e.row}><td className="num">{e.row}</td><td>{e.name ?? ""}</td><td className="text-[13px]">{e.messages.join(" ")}</td></tr>)}</tbody>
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
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="mode" value="check" className="btn" disabled={pending}>{pending ? "Working…" : "Check"}</button>
        <button type="submit" name="mode" value="import" className="btn btn-primary" disabled={pending}>Import</button>
      </div>
    </ActionForm>
  );
}

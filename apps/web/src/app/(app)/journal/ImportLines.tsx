"use client";

import { useId, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/Link";
import { ActionDialog, DialogFooter, OpenAction } from "@/components/document/ActionDialog";
import { UploadIcon } from "@/components/document/FileParts";
import { FilePicker } from "@/components/document/FilePicker";
import { closeActions } from "@/components/document/signals";
import { journalFileProblem } from "@/lib/imports";
import { readJournalFile } from "./actions";

/** The pop-up's name: OpenAction opens it, and ?do=import-lines in the address. */
const NAME = "import-lines";

/** What putting the rows on the form answered: why not, or null once they are on it. */
export type ImportAnswer = { error: string; several?: boolean } | null;

const noStore = () => () => {};

/** The button in the journal's title bar, beside Close, that opens Import lines. */
export function ImportLinesButton() {
  return <OpenAction name={NAME} className="btn"><UploadIcon className="size-4" />Import lines</OpenAction>;
}

/**
 * Import lines (30 Dec 2026): one journal's lines brought into the journal form from an Excel workbook, a CSV file or
 * rows copied from a spreadsheet. The file is read on the server (readJournalFile) and the form puts the rows on its
 * lines (`onRows`, lib/journalImport.ts), where they are checked and saved as typed lines are: nothing is posted here.
 * With lines already on the form, they are replaced or kept with the new ones after them.
 *
 * Drawn at the end of the page, outside the journal's form, so its own fields are never sent with the journal; and
 * only in the browser, where the page is.
 */
export function ImportLinesDialog({ hasLines, onRows }: {
  /** Lines are already filled in on the form: ask whether to replace them or add after them. */
  hasLines: boolean;
  onRows: (rows: string[][], fileName: string | undefined, keep: boolean) => ImportAnswer;
}) {
  const inBrowser = useSyncExternalStore(noStore, () => true, () => false);
  const [answer, setAnswer] = useState<ImportAnswer>(null);
  const [pending, start] = useTransition();
  // Its own ids: a page kept hidden by the router (another journal form) has a pop-up of its own.
  const id = useId();
  if (!inBrowser) return null;
  return createPortal(
    <ActionDialog name={NAME} title="Import lines"
      intro="One journal's lines from Excel, a CSV file or rows copied from a spreadsheet. They go on the form for you to check: nothing is posted until you save.">
      <form noValidate className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();   // a portal still passes React events up to the journal's form; this is not its submit
        const form = e.currentTarget;
        const data = new FormData(form);
        start(async () => {
          const read = await readJournalFile(data);
          if ("error" in read) { setAnswer({ error: read.error }); return; }
          const put = onRows(read.rows, read.fileName, data.get("keep") === "1");
          setAnswer(put);
          if (put) return;
          form.reset();
          form.querySelector<HTMLInputElement>("input[type=file]")?.dispatchEvent(new Event("change", { bubbles: true }));
          closeActions();
        });
      }}>
        {answer && (
          <div role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">
            <p>{answer.error}</p>
            {answer.several && <p className="mt-1"><Link href="/import?kind=journals" className="underline">Open Import journals</Link></p>}
          </div>
        )}
        <div>
          <label className="field-label" htmlFor={`${id}-file`}>Excel or CSV file</label>
          <FilePicker id={`${id}-file`} name="file" problemOf={journalFileProblem}
            accept=".xlsx,.csv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            hint="An Excel workbook (.xlsx) of up to 5 MB, or a CSV file of up to 900 KB. A workbook's first sheet is read." />
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-rows`}>Or paste the rows, with their heading row</label>
          <textarea className="field num min-h-[110px] resize-y text-[12px]" id={`${id}-rows`} name="csv" spellCheck={false}
            placeholder={"Account\tDebit\tCredit\tDescription\n6100\t25,000.00\t\tNovember rent\n2100\t\t25,000.00\tRent accrued"} />
        </div>
        {hasLines && (
          <fieldset>
            <legend className="field-label">The lines already on the form</legend>
            <div className="grid gap-1.5 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="keep" value="0" defaultChecked className="size-4" /> Replace them with the imported lines</label>
              <label className="flex items-center gap-2"><input type="radio" name="keep" value="1" className="size-4" /> Keep them, and add the imported lines after them</label>
            </div>
          </fieldset>
        )}
        <div className="rounded-lg bg-canvas px-3 py-2.5 text-[13px] text-muted">
          <p>
            The first row names the columns: <b className="text-ink">Account</b> (its code or its name), <b className="text-ink">Debit</b> and{" "}
            <b className="text-ink">Credit</b>. Also read: Description, Name (a customer or supplier), Tax code, Class, Location, Project and
            Due date; and Journal date, Journal number and Memo, which fill in the journal&apos;s own fields.
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {/* Downloads: target _blank keeps the pop-up open (a link inside it closes it). */}
            <a href="/import/template/journal-lines?format=xlsx" target="_blank" download className="font-semibold text-brand hover:underline">Download Excel template</a>
            <a href="/import/template/journal-lines?format=csv" target="_blank" download className="font-semibold text-brand hover:underline">Download CSV template</a>
          </p>
          <p className="mt-2">
            Several journals in one file? <Link href="/import?kind=journals" className="font-semibold text-brand hover:underline">Import journals</Link> posts
            them all at once.
          </p>
        </div>
        <DialogFooter>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Reading…" : "Import lines"}</button>
        </DialogFooter>
      </form>
    </ActionDialog>,
    document.body,
  );
}

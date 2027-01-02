"use client";

import { useState } from "react";
import { recordPrint } from "./print-actions";
import { liveCollapse } from "@/components/Fold";
import { shownAll } from "@/lib/shownPage";

/**
 * Module 10: a report as PDF through the browser's print dialog (Save as PDF), from the page as shown, Amharic names
 * included. The export is recorded in the audit log first, with the number of rows printed, like a CSV download.
 */
export function PrintButton({ report, params }: { report: string; params: Record<string, string | undefined> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" data-assist="print-or-pdf" className="btn print:hidden" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        // A report that folds records what is folded now, and counts only the rows shown.
        const now = "collapse" in params ? { ...params, collapse: liveCollapse(params.collapse) } : params;
        await recordPrint(report, now, shownAll("main table tbody tr:not([hidden])").length);
      } finally {
        setBusy(false);
      }
      window.print();
    }} title="Print, or save as a PDF from the print window">{busy ? "Preparing…" : "Print"}</button>
  );
}

"use client";

import { useRef, useState, useTransition } from "react";
import { readBillFile, type BillReading } from "@/app/(app)/assist/actions";

/**
 * Step 12, on New bill: "Fill from a PDF bill". The file is read on our own server and the form fills itself from it
 * (lib/assist/billRead.ts); nothing is saved until the person saves the bill, and the file is then attached to it.
 */
export function ReadBill({ onRead }: { onRead: (reading: Exclude<BillReading, { error: string }>, file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, start] = useTransition();

  const read = (file: File) => {
    setProblem(null);
    const data = new FormData();
    data.set("file", file);
    start(async () => {
      try {
        const got = await readBillFile(data);
        if ("error" in got) setProblem(got.error);
        else if (!got.fill) setProblem("Nothing on the PDF could be used to fill the bill: type it in, and attach the PDF under Attachments.");
        else onRead(got, file);
      } catch {
        setProblem("The bill could not be read just now: try again, or type it in.");
      }
    });
  };

  return (
    <div data-assist="read-bill" className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-[13px]">
      <button type="button" className="btn min-h-9 px-3 text-[13px]" disabled={reading} onClick={() => input.current?.click()}>
        {reading ? "Reading the bill…" : "Fill from a PDF bill"}
      </button>
      <span className="text-muted">The supplier&apos;s PDF is read here, the form is filled for you to check, and the PDF is attached when you save.</span>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-label="The bill's PDF"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) read(f); }} />
      {problem && <p role="alert" className="basis-full text-bad">{problem}</p>}
    </div>
  );
}

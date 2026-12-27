"use client";
import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { DateInput } from "@/components/DateInput";

import { useActionState } from "react";
import { todayIn } from "@/lib/dates";
import { countStock } from "../../products/actions";
import { LineText } from "@/components/LineText";

/**
 * The count sheet: what the books say, and what was counted (an empty line is not counted). 098: of one bin, or showing
 * each item's bin. 074, 096: a product tracked by batch or serial number also takes the batch, or the serial numbers,
 * of what is found over (needed) or short (else the first to expire, or the oldest, go).
 */
export function CountForm({ warehouseId, binId, showBins, lines }: {
  warehouseId: string; binId?: string; showBins?: boolean;
  lines: { id: string; name: string; sku: string | null; unit: string; books: string; bin?: string | null; tracking?: "none" | "batch" | "serial" }[];
}) {
  const [state, action, pending] = useActionState(countStock, undefined);
  const today = todayIn();
  const tracked = lines.some((l) => l.tracking === "batch" || l.tracking === "serial");
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <input type="hidden" name="warehouse_id" value={warehouseId} />
      {binId && <input type="hidden" name="bin_id" value={binId} />}
      {state?.error && <p role="alert" className="mx-3 mt-2 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mx-3 mt-2 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <div data-assist="count-lines" className="overflow-x-auto">
        <table className="tbl">
          <thead><tr>{showBins && <th scope="col">Bin</th>}<th scope="col">Product</th><th scope="col" className="!text-right">In the books</th><th scope="col">Counted</th>{tracked && <th scope="col">Batch or serial numbers</th>}</tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                {showBins && <td className="num text-muted">{l.bin ?? "None"}</td>}
                <td>{l.sku && <span className="num text-muted">{l.sku} </span>}{l.name}</td>
                <td className="num text-right">{l.books} <span className="text-[12px] text-muted">{l.unit}</span></td>
                <td>
                  <label className="sr-only" htmlFor={`c-${l.id}`}>Counted {l.name}</label>
                  <input className="field num w-[120px]" id={`c-${l.id}`} name={`count_${l.id}`} inputMode="decimal" placeholder={l.books} />
                </td>
                {tracked && (
                  <td>
                    {l.tracking === "batch" && (
                      <div className="flex flex-wrap gap-2">
                        <input className="field num w-[140px]" name={`batch_${l.id}`} maxLength={60} placeholder="Batch" aria-label={`Batch of ${l.name}`} />
                        <DateInput className="field w-[150px]" name={`expires_${l.id}`} aria-label={`Expiry of a new batch of ${l.name}`} />
                      </div>
                    )}
                    {l.tracking === "serial" && (
                      <input className="field num w-[220px]" name={`batch_${l.id}`} maxLength={2000} placeholder="Serial numbers" aria-label={`Serial numbers of ${l.name}`} />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-2.5 px-3 pb-3">
        <div><label className="field-label" htmlFor="date">Counted on</label><DateInput className="field" id="date" name="date" max={today} defaultValue={today} required /></div>
        <div className="min-w-[220px] flex-1"><label className="field-label" htmlFor="note">Note</label><LineText className="field" id="note" name="note" maxLength={300} placeholder="Month-end count" /></div>
      </div>
      <EntryBar cancel="/inventory"><button type="submit" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Recording…" : "Record the count"}</button></EntryBar>
      <p className="px-3 pb-3 text-[13px] text-muted">Each difference is adjusted at cost and posted in one entry to inventory adjustment.</p>
      {tracked && (
        <p className="-mt-2 px-3 pb-3 text-[13px] text-muted">
          Products tracked by batch or serial number: counted more than the books, give the batch the extra is in (with its expiry if the batch is new),
          or the serial number of each extra unit, separated by commas. Counted less, name the batch or the serial numbers that are missing, or leave
          it empty to take the first to expire (or the oldest).
        </p>
      )}
    </ActionForm>
  );
}

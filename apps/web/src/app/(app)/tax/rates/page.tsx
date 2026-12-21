import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getTaxRates } from "@/lib/data";
import { RATE_KINDS, ratePercent } from "@/lib/tax";
import { TaxRateForm } from "./TaxRateForm";

export const metadata = { title: "Tax rates" };

/**
 * Tax › Tax rates: the company's rates, from its country pack and its own. Every role reads them (every document form
 * applies them); those whose role manages tax add one. A rate is never edited: a change in the law is a new version of
 * the code from the day it takes effect, so documents of earlier days keep theirs.
 */
export default async function TaxRatesPage() {
  const data = await getTaxRates();

  return (
    <>
      <PageTitle title="Tax rates" />
      <p className="mb-4 max-w-[760px] text-sm text-muted">
        The rates your documents and payments use. Your country pack installed the statutory ones; add any other your business needs, such as a turnover tax.
        A rate is never changed: when the law changes, add the same code again from the day the new rate takes effect.
      </p>
      {!data ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <>
          <Card className="!p-2" label="Rates">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Code</th><th scope="col">Name</th><th scope="col">Kind</th><th scope="col" className="!text-right">Rate</th><th scope="col">From</th><th scope="col">Until</th></tr></thead>
                <tbody>
                  {data.rates.length === 0 && <tr><td colSpan={6} className="text-muted">No rates yet.</td></tr>}
                  {data.rates.map((r) => (
                    <tr key={r.id}>
                      <td className="num font-semibold">{r.code}</td>
                      <td>{r.name}</td>
                      <td>{RATE_KINDS[r.kind] ?? r.kind}{r.reverse_charge && <span className="block text-[12px] text-muted">Reverse charge: imported services</span>}</td>
                      <td className="num text-right">{ratePercent(r.rate)}%</td>
                      <td className="num">{r.effective_from <= "1900-01-01" ? "The start" : <Dt v={r.effective_from} />}</td>
                      <td className="num">{r.effective_to ? <Dt v={r.effective_to} /> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {data.can.manage ? (
            <Card className="mt-4 max-w-[900px]" label="Add a rate">
              <h2 className="mb-1 text-[15px] font-bold">Add a rate</h2>
              <p className="mb-3 text-[13px] text-muted">
                Have your tax adviser confirm the rate and the day it takes effect. A turnover tax (TOT) rate also opens the{" "}
                <Link href="/tax?kind=tot" className="underline">Turnover tax return</Link> in the Tax centre.
              </p>
              <TaxRateForm reverseCharge={data.can.reverse_charge} />
            </Card>
          ) : (
            <p className="mt-4 text-[13px] text-muted">Your role reads the rates. Adding one needs a role that manages tax, such as owner, admin or accountant.</p>
          )}
        </>
      )}
    </>
  );
}

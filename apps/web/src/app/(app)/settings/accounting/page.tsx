import { Dt } from "@/components/Dt";
import { todayIn } from "@/lib/dates";
import { ETHIOPIAN_MONTHS } from "@/lib/ethiopian";
import { fiscalYearWords } from "@/lib/fiscalYear";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getCompanySettings, getCurrencies } from "@/lib/data";
import { BooksForm, ClaimRatesForm, CurrenciesPanel, PeriodLockForm } from "../SettingsForms";

export const metadata = { title: "Accounting settings" };

/**
 * Settings, Accounting tab (Advanced, Accounting and Currency): the foundation of the books, dates, tax
 * defaults and approval limits; the fiscal year; closed periods; foreign currencies and their rates.
 */
export default async function AccountingSettingsPage() {
  const [settings, currencies] = await Promise.all([getCompanySettings(), getCurrencies()]);
  // The year the company is in now (its own today), not simply the latest row: after a year-end close the next year
  // is already there, and shows as "Next".
  const today = todayIn(settings.timezone);
  const year = settings.fiscal_years.find((y) => y.starts_on <= today && today <= y.ends_on) ?? settings.fiscal_years.at(-1);
  const next = year ? settings.fiscal_years.find((y) => y.starts_on > year.ends_on) : undefined;
  const ethiopian = settings.calendar === "ethiopian";
  const opens = ethiopian
    ? `1 ${ETHIOPIAN_MONTHS[settings.fiscal_year_start_month - 1]}`
    : `1 ${new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, settings.fiscal_year_start_month - 1, 1)))}`;

  return (
    <>
      <PageTitle title="Accounting" />

      <div className="flex max-w-[1100px] flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Books">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[19px] font-bold">Books</h2>
            {settings.books_started ? <Pill tone="neutral">Books started</Pill> : <Pill tone="warn">Nothing posted yet</Pill>}
          </div>
          <p className="mb-5 mt-1.5 max-w-[640px] text-sm text-muted">
            {settings.books_started
              ? "Something is posted, so the currency, calendar, fiscal year and conversion date are fixed. A company that needs other ones starts new books."
              : "The currency, calendar, fiscal year and conversion date can change until the first entry is posted. After that they are fixed."}
          </p>
          <BooksForm settings={settings} today={today} />
        </Card>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <Card label="Fiscal year">
            <h2 className="text-[19px] font-bold">Fiscal year</h2>
            {year ? (
              <>
                <p className="mt-1.5 text-sm">
                  <span className="num font-semibold">{fiscalYearWords({ start: year.starts_on, end: year.ends_on }, settings.calendar)}</span>{" "}
                  <Pill tone={year.status === "open" ? "good" : "neutral"}>{year.status}</Pill>
                </p>
                {next && (
                  <p className="mt-1.5 text-[13px] text-muted">
                    Next: <span className="num"><Dt v={next.starts_on} /> to <Dt v={next.ends_on} /></span> ({next.status})
                  </p>
                )}
              </>
            ) : (
              <p className="mt-1.5 text-sm text-muted">No fiscal year is open.</p>
            )}
            {/* What the year was set up as, so the card and the setting can be checked against each other at a glance. */}
            <p className="mt-3 text-[13px] text-muted">
              {ethiopian ? "Ethiopian calendar (E.C.)" : "Gregorian calendar"} · each year opens on {opens}
            </p>
            <p className="mt-1 text-[13px] text-muted">
              Framework: {settings.framework === "ifrs_sme" ? "IFRS for SMEs" : settings.framework} · Country: {settings.country_code}
            </p>
          </Card>

          <Card label="Period lock">
            <h2 id="closed-periods" className="scroll-mt-20 text-[19px] font-bold">Closed periods</h2>
            <p className="mt-1.5 text-sm text-muted">
              Nothing new can be posted on or before the lock date. Accountants move it forward; only an owner or admin can move it
              back, and must say why. Inside a closed period an owner or admin can still edit a posted invoice, credit note, bill,
              expense or manual journal, and void a posted document (its reversal is dated the first open day); each asks to be
              confirmed first, asks for a reason and is kept in the history. Payments and journals are corrected with a reversal dated after the lock date.
            </p>
            <p className="mt-3 text-sm">
              {settings.books_closed_until ? <>Books are closed up to <strong className="num"><Dt v={settings.books_closed_until} /></strong>.</> : "No period is closed."}
            </p>
            <PeriodLockForm settings={settings} />
          </Card>

          <Card label="Currencies">
            <h2 id="currencies" className="scroll-mt-20 text-[19px] font-bold">Currencies</h2>
            <p className="mt-1.5 text-sm text-muted">
              Books are kept in {currencies.base_currency}. An invoice in another currency takes the rate of its own date and keeps it.
            </p>
            <CurrenciesPanel settings={settings} currencies={currencies} />
          </Card>
        </div>

        <Card className="min-w-0 flex-[2_1_560px]" label="Expense claims">
          <h2 id="claims" className="scroll-mt-20 text-[19px] font-bold">Mileage and daily allowance</h2>
          <p className="mb-5 mt-1.5 max-w-[640px] text-sm text-muted">
            What an expense claim pays for each kilometre driven on company business and for each day away, in {settings.base_currency}. The claimant
            enters only the kilometres or the days; each claim keeps the rate it was made at. Leave a rate empty to not offer it.
          </p>
          <ClaimRatesForm settings={settings} />
        </Card>
      </div>
    </>
  );
}

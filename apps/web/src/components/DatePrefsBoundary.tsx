import type { ReactNode } from "react";
import { getCompanyDay } from "@/lib/data";
import { scopeHash } from "@/lib/formDraft";
import { getSession } from "@/lib/session";
import { CompanyCurrencyProvider } from "./CompanyCurrency";
import { DatePrefsProvider } from "./DatePrefs";
import { DraftScopeProvider } from "./FormDrafts";

/**
 * Reads the company's date preferences once per page and hands them to the client components below it, with whose
 * unfinished forms these are (the company and the person, components/FormDrafts.tsx). Keyed by them, so should the
 * company change under a page that stays (a switch is a fresh page load, app/company/switch), nothing a form below
 * held for the old company is kept: every form starts again from the new company's lists.
 *
 * With them, from the same settings request, the company's own currency: an amount field says which currency it is in
 * (components/MoneyInput.tsx) without each form being handed it.
 */
export async function DatePrefsBoundary({ children }: { children: ReactNode }) {
  const [{ calendar, dateFormat, timezone, baseCurrency }, { companyId, name }] = await Promise.all([getCompanyDay(), getSession()]);
  const prefs = { calendar, dateFormat, timezone };
  const scope = companyId ? `${companyId}:${scopeHash(name ?? "")}` : null;
  return (
    <DatePrefsProvider prefs={prefs}>
      <CompanyCurrencyProvider currency={baseCurrency ?? ""}>
        <DraftScopeProvider key={scope ?? "none"} scope={scope}>{children}</DraftScopeProvider>
      </CompanyCurrencyProvider>
    </DatePrefsProvider>
  );
}

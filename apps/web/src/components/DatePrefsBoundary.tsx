import type { ReactNode } from "react";
import { getDatePrefs } from "@/lib/data";
import { scopeHash } from "@/lib/formDraft";
import { getSession } from "@/lib/session";
import { DatePrefsProvider } from "./DatePrefs";
import { DraftScopeProvider } from "./FormDrafts";

/**
 * Reads the company's date preferences once per page and hands them to the client components below it, with whose
 * unfinished forms these are (the company and the person, components/FormDrafts.tsx).
 */
export async function DatePrefsBoundary({ children }: { children: ReactNode }) {
  const [prefs, { companyId, name }] = await Promise.all([getDatePrefs(), getSession()]);
  const scope = companyId ? `${companyId}:${scopeHash(name ?? "")}` : null;
  return (
    <DatePrefsProvider prefs={prefs}>
      <DraftScopeProvider scope={scope}>{children}</DraftScopeProvider>
    </DatePrefsProvider>
  );
}

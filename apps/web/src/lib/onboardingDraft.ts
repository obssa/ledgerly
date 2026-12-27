import { text } from "./forms";
import { phoneOrEmpty } from "./validate";

/**
 * The company set-up form's fields kept as a draft (115), with the longest value the API keeps for each
 * (OnboardingDraftController::FIELDS). A value is cut to that length here, so a long phone number or TIN never makes
 * the whole draft fail to save.
 */
export const DRAFT_LIMITS = {
  legal_name: 200, trading_name: 200, country_code: 2, base_currency: 3, industry: 60, chart: 10, tin: 30, phone: 30, email: 190,
  website: 200, calendar: 20, date_format: 20, fiscal_year_start_month: 2, conversion_date: 10, vat_registered: 5,
  track_classes: 5, track_locations: 5,
} as const;

type Field = keyof typeof DRAFT_LIMITS;

/** The set-up form as typed so far, as the draft keeps it: strings only, a ticked box as "1". */
export function draftFrom(form: FormData): Partial<Record<Field, string>> {
  const out: Partial<Record<Field, string>> = {};
  for (const name of Object.keys(DRAFT_LIMITS) as Field[]) {
    if (name === "vat_registered" || name === "track_classes" || name === "track_locations") {
      if (form.get(name) === "on") out[name] = "1";
      continue;
    }
    const got = name === "conversion_date" ? text(form, name) : form.get(name);
    // A phone holding only a calling code ("+251") is no number, and is not kept.
    const v = name === "phone" && typeof got === "string" ? phoneOrEmpty(got) : got;
    if (typeof v !== "string" || v.trim() === "") continue;
    // A date is kept only once it reads as one; half-typed, it would be refused, and is not worth keeping.
    if (name === "conversion_date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) continue;
    out[name] = v.trim().slice(0, DRAFT_LIMITS[name]);
  }
  return out;
}

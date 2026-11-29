"use client";

import { COUNTRIES, countryLabel, countryOf } from "@/lib/countries";

/**
 * A country, picked from the list by name and code ("Ethiopia (ET)"). A plain <select>, so the app's list search
 * (SearchableSelects) works on it: type "ken" or "KE" to find Kenya. The form sends the two-letter code. A code kept
 * from before that is not a country stays shown, marked, so opening an old record does not lose it.
 */
export function CountrySelect({ id, name, defaultValue, value, onChange, required, invalid, grouped = false, className = "field", empty = "Choose a country" }: {
  id: string;
  name: string;
  defaultValue?: string | null;
  value?: string;
  onChange?: (code: string) => void;
  required?: boolean;
  invalid?: boolean;
  /** The countries with their own taxes and e-invoicing first, in their own group (company set-up). */
  grouped?: boolean;
  className?: string;
  /** The first, empty choice; null for none. */
  empty?: string | null;
}) {
  const current = (value ?? defaultValue ?? "").toUpperCase();
  const unknown = current !== "" && !countryOf(current);
  const option = (c: (typeof COUNTRIES)[number]) => <option key={c.code} value={c.code}>{countryLabel(c)}</option>;
  const control = value !== undefined ? { value: current } : { defaultValue: current };
  return (
    <select className={`${className} ${invalid ? "!border-bad" : ""}`} id={id} name={name} required={required} aria-invalid={invalid || undefined}
      {...control} onChange={onChange ? (e) => onChange(e.target.value) : undefined}>
      {empty !== null && <option value="">{empty}</option>}
      {unknown && <option value={current}>{current} (not a country: choose one)</option>}
      {grouped ? (
        <>
          <optgroup label="With local taxes and e-invoicing">{COUNTRIES.filter((c) => c.localised).map(option)}</optgroup>
          <optgroup label="All other countries (you enter your own tax rates)">{COUNTRIES.filter((c) => !c.localised).map(option)}</optgroup>
        </>
      ) : COUNTRIES.map(option)}
    </select>
  );
}

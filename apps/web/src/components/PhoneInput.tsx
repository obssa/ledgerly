"use client";

/**
 * A phone number written the international way. The field never types anything by itself: it starts as it was saved
 * (empty for none), and the country's calling code shows only in the grey example ("+251 123 456 789"), so an empty
 * field never looks like a number someone entered (27 Dec 2026). A local number ("0911 234 567") is written out with the
 * country's code when the field is left (LiveValidation); a field left holding only a code is emptied; a number typed
 * with its "+" is kept as typed, whichever country is picked.
 */
export function PhoneInput({ id, name, dial, defaultValue, required, invalid, className = "field", label }: {
  id: string;
  name: string;
  /** The country's calling code without "+": "251". */
  dial?: string;
  defaultValue?: string | null;
  required?: boolean;
  invalid?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <input className={`${className} ${invalid ? "!border-bad" : ""}`} id={id} name={name} type="tel" inputMode="tel" autoComplete="tel"
      maxLength={30} required={required} defaultValue={defaultValue ?? ""} aria-invalid={invalid || undefined} aria-label={label}
      placeholder={dial ? `+${dial} 123 456 789` : "+251 91 123 4567"} data-validate="phone" data-dial={dial} />
  );
}

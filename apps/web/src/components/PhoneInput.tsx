"use client";

import { useEffect, useRef } from "react";
import { isBarePrefix } from "@/lib/validate";

/** Sets the value as typing would, so React state and the live checks follow. */
function write(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * A phone number that starts with its country's calling code: picking the country (or the company's own, when none is
 * picked) fills "+251 " in, and a local number ("0911 234 567") is written out in full when the field is left
 * (LiveValidation). A number already typed is never changed by picking another country. A field holding only the
 * code counts as empty and is sent empty.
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
  const ref = useRef<HTMLInputElement>(null);
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    const el = ref.current;
    if (!el || !dial) return;
    // Empty, or only the code of the country picked before: the new country's code.
    if (isBarePrefix(el.value, shown.current) || el.value.trim() === "") write(el, `+${dial} `);
    shown.current = dial;
  }, [dial]);
  return (
    <input ref={ref} className={`${className} ${invalid ? "!border-bad" : ""}`} id={id} name={name} type="tel" inputMode="tel" autoComplete="tel"
      maxLength={30} required={required} defaultValue={defaultValue ?? ""} aria-invalid={invalid || undefined} aria-label={label}
      placeholder={dial ? `+${dial} 123 456 789` : "+251 91 123 4567"} data-validate="phone" data-dial={dial}
      onFocus={(e) => { if (dial && e.currentTarget.value.trim() === "") write(e.currentTarget, `+${dial} `); }} />
  );
}

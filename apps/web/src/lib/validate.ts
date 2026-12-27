/**
 * Live field checks, run in the browser as a person fills a form (components/LiveValidation.tsx). They only make
 * mistakes visible sooner: the API checks everything again and its word is final. The rules come from the field's own
 * attributes (required, type, minLength, maxLength, min, max, pattern) plus a few hints:
 *   data-validate="website" | "phone" | "off" | "self"   data-message="…" (the pattern's explanation)   data-dial="251"
 */

export interface FieldFacts {
  /** "select" for a list, "textarea", or the input's type ("text", "email", "tel", "number", "url", …). */
  kind: string;
  value: string;
  required: boolean;
  /** The field's label as shown, without the required/optional marks. */
  label: string;
  validate?: string;
  minLength?: number;
  maxLength?: number;
  min?: string;
  max?: string;
  pattern?: string;
  message?: string;
  inputMode?: string;
  dial?: string;
}

/** "Legal name" → "the legal name"; "TIN" and "VAT number" keep their capitals. */
function named(label: string): string {
  const l = label.replace(/\s*\((optional|required)\)\s*/gi, " ").replace(/[*:]/g, "").replace(/\s+/g, " ").trim();
  if (l === "") return "";
  const first = l.split(" ")[0];
  const keep = first.length > 1 && first === first.toUpperCase();
  return `the ${keep ? l : l.charAt(0).toLowerCase() + l.slice(1)}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** "example.com" → "https://example.com"; an address that already says its scheme is kept. Empty stays empty. */
export function normaliseWebsite(raw: string): string {
  const v = raw.trim();
  if (v === "") return "";
  if (/^https?:\/\//i.test(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^/]+:\d/.test(v)) return v; // another scheme: left for the check to refuse
  return `https://${v.replace(/^\/+/, "")}`;
}

export function websiteProblem(raw: string): string | null {
  const v = normaliseWebsite(raw);
  if (v === "") return null;
  try {
    const u = new URL(v);
    if (!/^https?:$/.test(u.protocol) || !(HOST.test(u.hostname) || u.hostname === "localhost")) throw new Error();
    return null;
  } catch {
    return "Enter a website like example.com";
  }
}

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * A phone number written the international way, as WhatsApp and email clients read it: "+251 911 234 567".
 * "00251…" becomes "+251…"; a local number ("0911 234 567", or "911 234 567") gets the country's code in place of
 * the leading trunk zero. A number that already starts with "+" is kept as typed. Without a country code, unchanged.
 */
export function normalisePhone(raw: string, dial?: string): string {
  const v = raw.trim().replace(/\s+/g, " ");
  if (v === "" || /^\+\s*$/.test(v)) return v === "" ? "" : v;
  if (v.startsWith("+")) return v;
  if (v.startsWith("00")) return `+${v.slice(2).trim()}`;
  const code = dial ? digits(dial) : "";
  if (code === "") return v;
  if (digits(v) === code) return `+${code} `; // only the code was typed
  if (v.startsWith(code) && digits(v).length > code.length + 6) return `+${v}`;
  const local = v.replace(/^0+/, "").trim();
  return `+${code} ${local}`;
}

/** Only a country code: "+251 " counts as empty, as no number has been typed after it. */
export function isBarePrefix(value: string, dial?: string): boolean {
  const v = value.trim();
  return v === "" || v === "+" || (dial !== undefined && digits(v) === digits(dial) && v.startsWith("+"));
}

/**
 * A phone value that is only some country's calling code ("+251", "+1 268", "+"), whichever country: no number has at
 * most four digits after its "+". Sent and kept as no number at all (the API reads it the same way).
 */
export function isOnlyCallingCode(value: string): boolean {
  const v = value.trim();
  return /^\+[0-9 ]*$/.test(v) && digits(v).length <= 4;
}

/** A phone value as it is sent: only a calling code is no number. */
export function phoneOrEmpty(value: string): string {
  return isOnlyCallingCode(value) ? "" : value;
}

export function phoneProblem(raw: string, dial?: string): string | null {
  if (isBarePrefix(raw, dial)) return null;
  const v = normalisePhone(raw, dial);
  const example = dial ? `+${dial} 123 456 789` : "+251 91 123 4567";
  if (!/^\+?[0-9 ()-]+$/.test(v)) return `Enter a phone number like ${example}`;
  const n = digits(v).length;
  if (!v.startsWith("+")) return n >= 6 && n <= 15 ? null : `Enter a phone number like ${example}`;
  if (n < 8) return "This number is too short";
  if (n > 15) return "This number is too long";
  return null;
}

const isNumberish = (f: FieldFacts) => f.kind === "number" || f.inputMode === "decimal" || f.inputMode === "numeric";

/** What is wrong with the field as filled, or null. Only the first problem is said. */
export function problemFor(f: FieldFacts): string | null {
  if (f.validate === "off") return null;
  const raw = f.value;
  const v = raw.trim();
  const empty = f.validate === "phone" ? isBarePrefix(raw, f.dial) : v === "";
  if (empty) {
    if (!f.required) return null;
    const what = named(f.label);
    if (f.kind === "select") return what ? `Choose ${what}` : "Choose one";
    return what ? `Enter ${what}` : "This is required";
  }
  if (f.validate === "self") return null; // a field that checks itself (DateInput); only "required" is ours
  if (f.validate === "website" || f.kind === "url") {
    const p = websiteProblem(v);
    if (p) return p;
  }
  if (f.validate === "phone" || f.kind === "tel") {
    const p = phoneProblem(v, f.dial);
    if (p) return p;
  }
  if (f.kind === "email" || f.validate === "email") {
    if (!EMAIL.test(v)) return "Enter an email like name@example.com";
  }
  if (f.minLength !== undefined && f.minLength > 0 && v.length < f.minLength) {
    return `Use at least ${f.minLength} characters`;
  }
  if (f.maxLength !== undefined && f.maxLength >= 0 && raw.length > f.maxLength) {
    return `Use at most ${f.maxLength} characters`;
  }
  if (isNumberish(f)) {
    const n = Number(v.replace(/,/g, ""));
    if (f.kind === "number" || f.min !== undefined || f.max !== undefined) {
      if (!Number.isFinite(n)) return "Enter a number";
      if (f.min !== undefined && f.min !== "" && Number.isFinite(Number(f.min)) && n < Number(f.min)) return `Enter ${f.min} or more`;
      if (f.max !== undefined && f.max !== "" && Number.isFinite(Number(f.max)) && n > Number(f.max)) return `Enter ${f.max} or less`;
    }
  }
  if (f.pattern) {
    try {
      // The browser's rule: the whole value must match (the v flag of HTML patterns, read as u here).
      // an amount is checked without its thousands separators (components/AmountFormat.tsx adds them as it is typed)
      const typed = f.inputMode === "decimal" ? v.replace(/,/g, "") : v;
      if (!new RegExp(`^(?:${f.pattern})$`, "u").test(typed)) return f.message || "Check the format";
    } catch {
      /* a pattern the browser itself would ignore */
    }
  }
  return null;
}

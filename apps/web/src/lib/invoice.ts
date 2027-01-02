/**
 * Turns the invoice form into the body of POST /invoices. The lines travel as one JSON field (the form edits them in
 * the browser); anything that is not a list of lines becomes an empty list, so the API names the problem. Amounts
 * stay decimal strings, thousands separators removed. Empty optional fields are left out.
 */

export interface InvoiceLineInput {
  description: string;
  quantity: string;
  unit_price: string;
  account_id: string;
  tax_rate_id: string | null;
  item_id?: string | null;
  project_id?: string | null;
  /** The sales order line it delivers (067), kept through edits. */
  source_line_id?: string | null;
  /** Another unit of the item (072): quantity and price are in it. */
  unit_id?: string | null;
  /** The batch a bill line brings in (074), by number and expiry. */
  batch_number?: string | null;
  batch_expires_on?: string | null;
  /** 111: Service date, and the line's class and location when tracked per line. */
  service_date?: string | null;
  class_id?: string | null;
  location_id?: string | null;
}

const clean = (v: unknown): string => (typeof v === "string" ? v.replace(/[,\s]/g, "") : "");
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function parseLines(json: FormDataEntryValue | null): InvoiceLineInput[] {
  if (typeof json !== "string") return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 500).map((l: Record<string, unknown>) => ({
    description: str(l?.description),
    quantity: clean(l?.quantity),
    unit_price: clean(l?.unit_price),
    account_id: str(l?.account_id),
    tax_rate_id: str(l?.tax_rate_id) || null,
    ...(str(l?.item_id) ? { item_id: str(l?.item_id) } : {}),
    ...(str(l?.project_id) ? { project_id: str(l?.project_id) } : {}),
    ...(str(l?.source_line_id) ? { source_line_id: str(l?.source_line_id) } : {}),
    ...(str(l?.unit_id) ? { unit_id: str(l?.unit_id) } : {}),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(str(l?.service_date)) ? { service_date: str(l?.service_date) } : {}),
    ...(str(l?.class_id) ? { class_id: str(l?.class_id) } : {}),
    ...(str(l?.location_id) ? { location_id: str(l?.location_id) } : {}),
    ...(str(l?.batch_number) ? { batch_number: str(l?.batch_number), ...(str(l?.batch_expires_on) ? { batch_expires_on: str(l?.batch_expires_on) } : {}) } : {}),
  }));
}

/** 179: an expense's or a cash sale's withholding lines: the tax (none named when empty), what it is worked out on, the amount. */
export interface WithholdingInput { tax_rate_id: string | null; base: string | null; amount: string }

export function parseWithholdings(json: FormDataEntryValue | null): WithholdingInput[] {
  if (typeof json !== "string") return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 50).map((l: Record<string, unknown>) => ({
    tax_rate_id: str(l?.tax_rate_id) || null,
    base: clean(l?.base) || null,
    amount: clean(l?.amount),
  }));
}

/**
 * 180: whether a credit gives back its part of the tax withheld on the document it corrects. Sent only when the form
 * asked (a hidden marker beside the tick, so a tick taken off is "no", not "not said"): otherwise the API decides.
 */
export function reverseWithholdingOf(form: FormData): { reverse_withholding?: boolean } {
  return form.has("reverse_withholding_asked") ? { reverse_withholding: form.get("reverse_withholding") === "1" } : {};
}

export function invoiceBody(form: FormData): Record<string, unknown> {
  const value = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const body: Record<string, unknown> = {
    contact_id: value("contact_id"),
    issue_date: value("issue_date"),
    currency: value("currency"),
    // 110: Amounts are; the old checkbox still means inclusive.
    prices_include_tax: form.get("tax_mode") === "inclusive" || form.get("prices_include_tax") === "on",
    lines: parseLines(form.get("lines")),
  };
  // 173: an expense's and a cash sale's payment method: the company's one (payment_method_id) and the kind it works like.
  for (const name of ["due_date", "notes", "number", "reference", "paid_from_account_id", "payment_method", "payment_method_id", "warehouse_id", "salesperson_id", "payment_terms_id"]) if (value(name) !== "") body[name] = value(name);
  if (["exclusive", "inclusive", "out_of_scope"].includes(value("tax_mode"))) body.tax_mode = value("tax_mode");
  // 113: a discount before tax (none when its value is empty), and a deposit with the account it goes into.
  if (form.has("discount_type")) {
    const amount = value("discount_value").replace(/[,\s%]/g, "");
    Object.assign(body, amount === "" || Number(amount) === 0 ? { discount_type: null, discount_value: null } : { discount_type: value("discount_type") === "amount" ? "amount" : "percent", discount_value: amount });
  }
  if (form.has("deposit_amount")) {
    const deposit = value("deposit_amount").replace(/[,\s]/g, "");
    Object.assign(body, deposit === "" || Number(deposit) === 0 ? { deposit_amount: "0", deposit_account_id: null } : { deposit_amount: deposit, deposit_account_id: value("deposit_account_id") || null });
  }
  // 179: an expense's or cash sale's tax withheld, line by line (no line: none, which clears the certificate too).
  if (form.has("withholdings")) {
    const withholdings = parseWithholdings(form.get("withholdings"));
    Object.assign(body, { withholdings, withholding_certificate: withholdings.length > 0 ? value("withholding_certificate") || null : null });
  } else if (form.has("withholding")) {
    // 172: the whole amount alone (none when empty or zero).
    const withheld = value("withholding").replace(/[,\s]/g, "");
    Object.assign(body, withheld === "" || Number(withheld) === 0 ? { withholding: "0", withholding_certificate: null }
      : { withholding: withheld, withholding_certificate: value("withholding_certificate") || null });
  }
  // 111: the class and location of the whole document (when tracked so), and the company's custom fields.
  for (const name of ["class_id", "location_id"]) if (value(name) !== "") body[name] = value(name);
  // 112: shown on the form, they are sent even when emptied (an empty one clears it).
  for (const name of ["billing_address", "shipping_address", "email_to", "email_cc", "email_bcc", "ship_via", "ship_date", "tracking_number", "message_on_statement"]) {
    if (form.has(name)) body[name] = value(name) === "" ? null : value(name);
  }
  const custom: Record<string, string> = {};
  for (const [key, v] of form.entries()) if (key.startsWith("custom_fields.") && typeof v === "string") custom[key.slice("custom_fields.".length)] = v.trim();
  if (Object.keys(custom).length > 0) body.custom_fields = custom;
  // The next number shown, kept as it was: the server takes the next free one when it saves (someone may have taken it meanwhile).
  if (value("number_suggested") !== "" && value("number") === value("number_suggested")) delete body.number;
  if (clean(form.get("fx_rate")) !== "") body.fx_rate = clean(form.get("fx_rate"));
  return body;
}

/** The code a country pack gives the VAT exempt rate (the API's CustomerExemption::CODE). */
export const EXEMPT_CODE = "EXEMPT";

/**
 * The rate a customer's new lines start on: the VAT exempt rate for a customer exempt from VAT, when the form offers it
 * (a company not registered for VAT offers no VAT rate, exempt included); null for anyone else. A line can still be
 * changed to another rate, as the API allows.
 */
export function exemptRateFor(customer: { tax_exempt?: boolean } | undefined, rates: { id: string; code: string }[]): string | null {
  if (!customer?.tax_exempt) return null;
  return rates.find((r) => r.code === EXEMPT_CODE)?.id ?? null;
}

/**
 * Who a posted invoice is emailed to, as the API sends it: the invoice's own Customer email (one or more addresses,
 * by commas or semicolons), else the customer's email. Empty when there is neither.
 */
export function invoiceRecipients(emailTo: string | null | undefined, contactEmail: string | null | undefined): string[] {
  const own = splitEmails(emailTo);
  return own.length > 0 ? own : splitEmails(contactEmail);
}

/** The addresses typed in one box: separated by commas or semicolons, trimmed, empty ones dropped. */
export function splitEmails(value: string | null | undefined): string[] {
  return (value ?? "").split(/[,;]+/).map((e) => e.trim()).filter((e) => e !== "");
}

/**
 * The address saved on the customer when what is typed goes somewhere else; null when it is that one address (in
 * any letter case), or when nothing is typed or nothing is saved. The forms say so before the email goes out: an
 * address typed for a document is used for that document, and the customer's record keeps its own.
 */
export function savedEmailIfOther(typed: string | null | undefined, saved: string | null | undefined): string | null {
  const own = (saved ?? "").trim();
  const to = splitEmails(typed).map((e) => e.toLowerCase());
  if (own === "" || to.length === 0) return null;
  return to.length === 1 && to[0] === own.toLowerCase() ? null : own;
}

"use server";

import { redirect } from "next/navigation";
import { ApiError, ledgerly, type PaymentMethod } from "@/lib/api";
import { customerBody } from "@/lib/customers";
import { ancestorsOf, type AccountLine } from "@/lib/accountTree";
import { NEW_ACCOUNT_CHOICES, nextAccountCode, type NewAccountChoice } from "@/lib/chart";
import { dimensionCode, type DimensionKind, type DimensionOption } from "@/lib/dimensions";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { customerOption, purchaseItemOption, saleItemOption, supplierOption, type AccountOption, type ContactOption, type ItemOption } from "@/lib/options";
import { openingStock } from "@/lib/openingStock";
import { getSession } from "@/lib/session";
import { supplierBody } from "@/lib/suppliers";

/*
 * The "+ Add new" on a form: a customer, supplier, product or service or account added without leaving the
 * form. The same API calls as the full screens, so the API checks who may add one (contacts.create,
 * inventory.items, accounting.chart), validates it and records it in the audit log. What comes back is the new entry in the form's
 * own shape, which the form adds to its list and chooses.
 */

export type Added<T> = FormState & { added?: T };

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown, what: string): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: `Your role cannot add ${what}. Ask an accountant, owner or admin.` };
  return formStateFromError(error);
}

/** A new customer (on a sales form) or supplier (on a purchase form). */
export async function quickAddContact(side: "customer" | "supplier", form: FormData): Promise<Added<ContactOption>> {
  const ctx = await context();
  try {
    if (side === "customer") return { added: customerOption(await ledgerly.createCustomer(customerBody(form), ctx)) };
    return { added: supplierOption(await ledgerly.createSupplier(supplierBody(form), ctx)) };
  } catch (error) {
    return refusal(error, side === "customer" ? "customers" : "suppliers");
  }
}

const TYPES = ["service", "non_inventory", "inventory"] as const;
const amount = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");

/**
 * A new product or service. On a sales form it carries its sale price and income account, on a purchase form its
 * cost and expense account; the rest (units, reorder levels, bundles) on its own page.
 */
export async function quickAddItem(side: "sale" | "purchase", form: FormData): Promise<Added<ItemOption>> {
  const ctx = await context();
  const type = text(form, "type") ?? "service";
  const body: Record<string, unknown> = {
    name: text(form, "name") ?? "",
    type: (TYPES as readonly string[]).includes(type) ? type : "service",
    sku: text(form, "sku") ?? null,
  };
  const price = amount(text(form, "price"));
  const account = text(form, "account_id");
  if (side === "sale") {
    body.sale_price = price || null;
    if (account) body.income_account_id = account;
  } else {
    body.purchase_price = price || null;
    if (account) body.expense_account_id = account;
  }
  const opening = side === "sale" ? openingStock(type, undefined, (name) => text(form, name)) : undefined;
  if (opening) body.opening = opening;
  try {
    const item = await ledgerly.createItem(body, ctx);
    return { added: side === "sale" ? saleItemOption(item) : purchaseItemOption(item) };
  } catch (error) {
    const state = refusal(error, "products or services");
    // The API names the price and the account by their own fields; the dialog has one of each.
    if (state.fields) {
      const fields = { ...state.fields };
      for (const [from, to] of [["sale_price", "price"], ["purchase_price", "price"], ["income_account_id", "account_id"], ["expense_account_id", "account_id"]]) {
        if (fields[from]) fields[to] = fields[from];
      }
      return { ...state, fields };
    }
    return state;
  }
}

/**
 * A new account in the chart, of one of the kinds the form's list may add (an income account on a sales form, an
 * expense, cost of sales or asset account on a purchase form). Left empty, its code is the next free one in its range.
 */
export async function quickAddAccount(choices: NewAccountChoice[], form: FormData): Promise<Added<AccountOption>> {
  const ctx = await context();
  const key = text(form, "choice") as NewAccountChoice | undefined;
  if (!key || !choices.includes(key) || !(key in NEW_ACCOUNT_CHOICES)) return { error: "Choose the kind of account.", fields: { choice: ["Choose the kind of account."] } };
  const choice = NEW_ACCOUNT_CHOICES[key];
  try {
    let code = text(form, "code");
    if (!code) {
      const chart = await ledgerly.accounts(ctx);
      code = nextAccountCode(chart.data.map((a) => a.code), choice.from, choice.to) ?? undefined;
      if (!code) return { error: `Every code from ${choice.from} to ${choice.to} is used. Type a code for it.`, fields: { code: ["Type a code."] } };
    }
    const parent = text(form, "parent_id");
    const currency = text(form, "currency");
    const account = await ledgerly.addAccount({ code, name: text(form, "name") ?? "", type: choice.type, kind: choice.kind,
      ...(parent ? { parent_id: parent } : {}), ...(currency && !parent ? { currency } : {}) }, ctx);
    // Its type and kind come back too: a bill's Category list groups by them and keeps tax off a loan or drawings line.
    return { added: { id: account.id, code: account.code, name: account.name, parent_id: account.parent_id ?? null, type: choice.type, subtype: choice.kind } };
  } catch (error) {
    return refusal(error, "accounts to the chart");
  }
}

/**
 * Where a new account can go: the accounts of the types offered that it may sit under (with their kind: a sub-account
 * takes its main account's, so the dialog offers only those of the chosen kind or General), and the currencies turned on.
 */
export type AccountPlaces = {
  base: string; currencies: string[];
  parents: { id: string; code: string; name: string; type: string; kind: string | null; currency: string; parent_id: string | null; depth: number }[];
  /** Archived accounts above those offered, which cannot hold a new one: headings in the list. */
  above: AccountLine[];
};

/**
 * The "Sub-account of" and "Currency" choices of the New account dialog, read when it opens (a document's account list
 * carries only id, code and name). Nothing comes back when the chart cannot be read: the dialog then adds at the top.
 */
export async function accountPlaces(choices: NewAccountChoice[]): Promise<AccountPlaces | null> {
  const ctx = await context();
  const types = new Set<string>(choices.filter((c) => c in NEW_ACCOUNT_CHOICES).map((c) => NEW_ACCOUNT_CHOICES[c].type));
  try {
    const [chart, currencies] = await Promise.all([ledgerly.chart(false, ctx), ledgerly.currencies(ctx).catch(() => null)]);
    const base = currencies?.base_currency ?? "";
    // Never under an account read on its own (receivables, VAT ...), a bank, wallet or cash account, or a kind none of
    // the choices is (135): a sub-account takes its main account's kind.
    const refused = new Set((chart.no_sub_accounts ?? []).map((r) => r.id));
    const offered = new Set<string>(choices.filter((c) => c in NEW_ACCOUNT_CHOICES).map((c) => NEW_ACCOUNT_CHOICES[c].kind));
    const parents = chart.data.filter((a) => types.has(a.type) && a.is_active && (a.depth ?? 0) < 3 && !refused.has(a.id) && !a.is_money
      && (a.kind === null || offered.has(a.kind)))
      .map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, kind: a.kind, currency: a.currency ?? base, parent_id: a.parent_id ?? null, depth: a.depth ?? 0 }));
    return {
      base,
      currencies: (currencies?.data ?? []).filter((c) => c.is_enabled && c.currency !== base).map((c) => c.currency),
      parents,
      above: ancestorsOf(parents, chart.data),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    return null;
  }
}

/**
 * A new class or location (class and location tracking), from a form's list. Left empty, its code is made
 * from its name (RETAIL, RETAIL-2 …). The API checks who may add one (accounting.dimensions) and records it.
 */
export async function quickAddDimension(kind: DimensionKind, form: FormData): Promise<Added<DimensionOption>> {
  const ctx = await context();
  if (kind !== "class" && kind !== "location") return { error: "Choose a class or a location." };
  const name = text(form, "name") ?? "";
  try {
    let code = text(form, "code");
    if (!code && name.trim() !== "") {
      const taken = (await ledgerly.dimensions(ctx)).data.filter((d) => d.kind === kind).map((d) => d.code);
      code = dimensionCode(name, taken);
    }
    const d = await ledgerly.addDimension({ kind, code: code ?? "", name }, ctx);
    return { added: { id: d.id, code: d.code, name: d.name } };
  } catch (error) {
    return refusal(error, kind === "class" ? "classes" : "locations");
  }
}

/**
 * 173: a payment method of the company's own, added from the form that records money (payment_methods.create): its name
 * and what it works like, for good. Chosen on the form at once.
 */
export async function quickAddPaymentMethod(form: FormData): Promise<Added<PaymentMethod>> {
  const ctx = await context();
  try {
    return { added: await ledgerly.createPaymentMethod({ name: text(form, "name") ?? "", works_like: text(form, "works_like") ?? "" }, ctx) };
  } catch (error) {
    return refusal(error, "payment methods");
  }
}

/**
 * A bank, wallet or cash account added from a "+ Add new" (a deposit, a payment's Paid from or Received into): the account,
 * the kind, the one it sits under (when chosen), and its currency (null: the company's).
 */
export type BankAccountOption = { id: string; code: string; name: string; kind: "bank" | "mobile_money" | "cash"; parent_id: string | null; balance?: string; currency?: string | null };

/** Where a new bank account can go: the company's active money accounts (never Undeposited funds), with the code a sub-account under each takes, and the currencies in use. */
export type BankPlaces = { banks: (BankAccountOption & { next_sub_code?: string | null })[]; nextCodes: Record<string, string | null>; base: string; currencies: string[];
  /** Every currency an account may be kept in, and whether this member turns one on as the account opens (company.manage). */
  allCurrencies: string[]; canTurnOn: boolean };

export async function bankAccountPlaces(): Promise<BankPlaces> {
  const ctx = await context();
  const [list, currencies] = await Promise.all([ledgerly.bankAccounts(ctx), ledgerly.currencies(ctx)]);
  const base = currencies.base_currency;
  const banks = list.data.filter((b): b is typeof b & { kind: BankAccountOption["kind"] } => b.kind !== "undeposited_funds" && b.is_active)
    .map((b) => ({ id: b.id, code: b.code, name: b.name, kind: b.kind, parent_id: b.parent_id ?? null, balance: b.balance,
      currency: b.currency === base ? null : b.currency, next_sub_code: b.next_sub_code ?? null }));
  return { banks, nextCodes: list.next_codes ?? {}, base, currencies: currencies.data.filter((c) => c.is_enabled && c.currency !== base).map((c) => c.currency),
    allCurrencies: list.currency_codes ?? [], canTurnOn: list.can.turn_on_currencies ?? false };
}

/**
 * A new bank, wallet or cash account from a "+ Add new": its kind and details, its currency (the company's unless
 * chosen), and a sub-account when "Sub-account of" is chosen (the API checks the parent is of the same kind and
 * currency, and gives it the code beside its main account). The API checks who may open one (banking.manage) and
 * records it, as Banking does.
 */
export async function quickAddBankAccount(form: FormData): Promise<Added<BankAccountOption>> {
  const ctx = await context();
  const kind = text(form, "kind");
  if (kind !== "bank" && kind !== "mobile_money" && kind !== "cash") return { error: "Choose the kind of account.", fields: { kind: ["Choose the kind of account."] } };
  const details: Record<string, string> = {};
  for (const d of ["bank_name", "account_number", "provider", "wallet_number"] as const) {
    const v = text(form, d);
    if (v) details[d] = v;
  }
  const currency = text(form, "currency");
  try {
    const a = await ledgerly.createBankAccount({ name: text(form, "name") ?? "", kind, ...(text(form, "parent_id") ? { parent_id: text(form, "parent_id") } : {}),
      ...(currency ? { currency } : {}), ...(Object.keys(details).length ? { bank_details: details } : {}) }, ctx);
    const base = text(form, "base");
    return { added: { id: a.id, code: a.code, name: a.name, kind, parent_id: a.parent_id ?? null, balance: a.balance, currency: base && a.currency === base ? null : a.currency } };
  } catch (error) {
    const refused = refusal(error, "bank accounts");
    // The API names the details by their place in bank_details; the dialog's fields are named without it.
    if (refused.fields) refused.fields = Object.fromEntries(Object.entries(refused.fields).map(([k, v]) => [k.replace(/^bank_details\./, ""), v]));
    return refused;
  }
}

"use client";
import { pickWarehouse, warehouseReplaced } from "@/lib/warehouses";
import { stockNeeds } from "@/lib/onHand";
import { OnHandHint, useStockOnHand } from "@/components/StockOnHand";
import { formDataOf } from "@/lib/formData";
import { DateInput } from "@/components/DateInput";
import { EmailNotSaved } from "@/components/EmailNotSaved";

import Link from "@/components/Link";
import { Fragment, startTransition, useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { apply, AssistNotice, DraftNotice, useAssistFill, useFormDraft, useStateDraft } from "@/components/FormDrafts";
import { known } from "@/lib/formDraft";
import { FormSuggestions, type SuggestionUses } from "@/components/assist/FormSuggestions";
import { ThingsToCheck } from "@/components/assist/ThingsToCheck";
import type { CheckedForm, SuggestingForm } from "../../assist/actions";
import type { AssistSuggestions } from "@/lib/api";
import type { Fill } from "@/lib/assist/handoff";
import type { BillReading } from "@/app/(app)/assist/actions";
import { ReadBill } from "@/components/assist/ReadBill";
import { useAssist } from "@/components/assist/store";
import type { FormId } from "@/lib/assist/intents";
import { unitFor } from "@/lib/assist/match";
import { useRouter } from "next/navigation";
import { addressText } from "@/lib/address";
import { Card } from "@/components/ui";
import { ADD_NEW, AddAccount, AddBankAccount, AddContact, AddDimension, AddItem, DimensionSelect, PaymentMethodSelect, moneyLine, withAccount, withBank, withDimension } from "@/components/QuickAdd";
import { BILL_ACCOUNT_CHOICES, COST_ACCOUNT_CHOICES, SALE_ACCOUNT_CHOICES } from "@/lib/chart";
import { mayUse, takesTax, typedWithheld, withholdingLineProblem } from "@/lib/purchaseAccounts";
import { documentBasis, isGoods, linesOfSaved, MAX_LINES, percentOf, suggestedLine, wasTyped, WITHHELD, withheldRows, withholdingsJson, workWithholding, type WithheldKind, type WithheldLine } from "@/lib/documentWithholding";
import { suggestedWithholding, withholdingHint, withholdingOn, withholdingRate } from "@/lib/payments";
import type { ContactOption, ItemOption } from "@/lib/options";
import type { DocumentWithholdingLine, FormField, InvoiceDetail, TaxMode, WithholdingAdvice } from "@/lib/api";
import type { InvoiceOptions } from "@/lib/data";
import { convertPrice, discountedAmounts, lineAmounts, parse, timesFactor, toBase, toString, type Amounts } from "@/lib/decimal";
import { isSignedDecimal, lineSignProblem, negativeLineNote, totalProblem, type SignedKind } from "@/lib/lineSigns";
import { DocumentTotals, taxShares } from "@/components/DocumentTotals";
import { formatAmount, formatMoney } from "@/lib/format";
import { billWithholding, checkBillNumber, createBill } from "../../bills/actions";
import { NumberField, TheirNumberField } from "@/components/entry/NumberField";
import { createExpense, expenseWithholding } from "../../expenses/actions";
import { createSalesReceipt } from "../../sales-receipts/actions";
import { createInvoice } from "../actions";
import { rateFor } from "../../exchange-rate-actions";
import { isOfficial, rateOrigin, type FoundRate } from "@/lib/rateHint";
import { useDates } from "@/components/DatePrefs";
import { saveQuote } from "../../quotes/actions";
import { savePurchaseOrder } from "../../purchase-orders/actions";
import { saveRequisition } from "../../purchase-requisitions/actions";
import { todayIn } from "@/lib/dates";
import { findBarcode } from "@/lib/barcodes";
import { describeTerm, dueDate as termDueDate } from "@/lib/terms";
import { exemptRateFor } from "@/lib/invoice";
import { groupAmount } from "@/lib/amountFormat";
import { AccountBalanceHint, LineBalance } from "@/components/AccountBalanceHint";
import { AccountOptions, PurchaseLineOptions } from "@/components/AccountOptions";
import { EntryBar } from "@/components/entry/EntryBar";
import { SaveButtons } from "@/components/entry/SaveButtons";
import { AcknowledgedFields, ConfirmOnSave, useConfirmResubmit } from "@/components/ConfirmEdit";
import type { AckKind } from "@/lib/editWarnings";
import { LineText } from "@/components/LineText";
import { LineTable } from "@/components/entry/LineTable";
import { LineCard } from "@/components/entry/LineCard";
import { cardSummary } from "@/lib/lineCards";
import { AttachFiles } from "@/components/document/AttachFiles";
import { FileChip, isPicture } from "@/components/document/FileParts";
import { FilePicker } from "@/components/document/FilePicker";
import { ATTACH_ACCEPT, ATTACH_HINT, fileSize, firstRefusal, flagText, problemFlag, withAttachmentFlag } from "@/lib/attachFiles";
import { uploadAttachment } from "@/lib/attachUpload";
import { paymentAccountRefusal } from "@/lib/payments";
import { treeLabel } from "@/lib/accountTree";
import { TransferFirst } from "@/components/TransferFirst";

/** The words and postings that differ between a sales invoice and a supplier's bill; the form is the same. */
const KIND = {
  invoice: {
    party: "Customer", who: "customer", parties: "customers", newParty: "/customers/new", account: "Income account", numberLabel: "Invoice no.",
    notes: "Notes for the customer", noun: "invoice", posting: [["Dr Accounts receivable", "total"], ["Cr Income", "subtotal"], ["Cr Tax payable", "tax"]],
  },
  bill: {
    party: "Supplier", who: "supplier", parties: "suppliers", newParty: "/suppliers/new", account: "Expense account", numberLabel: "Ref no.",
    notes: "Notes", noun: "bill", posting: [["Dr Each line's account", "subtotal"], ["Dr VAT receivable", "tax"], ["Cr Accounts payable", "total"]],
  },
  // A cash sale (070): paid at once, posted at once into the money account it went into.
  sales_receipt: {
    party: "Customer", who: "customer", parties: "customers", newParty: "/customers/new", account: "Income account", numberLabel: "Sales receipt no.",
    notes: "Notes for the customer", noun: "cash sale", posting: [["Dr Received into", "total"], ["Cr Income", "subtotal"], ["Cr Tax payable", "tax"]],
  },
  expense: {
    party: "Paid to", who: "supplier", parties: "suppliers", newParty: "/suppliers/new", account: "Expense account", numberLabel: "Expense no.",
    notes: "Notes", noun: "expense", posting: [["Dr Each line's account", "subtotal"], ["Dr VAT receivable", "tax"], ["Cr Paid from", "total"]],
  },
  // Quotes and sales orders post nothing (056): no posting preview.
  quote: {
    party: "Customer", who: "customer", parties: "customers", newParty: "/customers/new", account: "Income account", numberLabel: "Quote no.",
    notes: "Notes for the customer", noun: "quote", posting: [],
  },
  sales_order: {
    party: "Customer", who: "customer", parties: "customers", newParty: "/customers/new", account: "Income account", numberLabel: "Order no.",
    notes: "Notes for the customer", noun: "sales order", posting: [],
  },
  // A purchase order posts nothing either (068): its bills do.
  purchase_order: {
    party: "Supplier", who: "supplier", parties: "suppliers", newParty: "/suppliers/new", account: "Expense account", numberLabel: "Order no.",
    notes: "Notes for the supplier", noun: "purchase order", posting: [],
  },
  // A purchase requisition (132): what someone asks to be bought, approved before it becomes a purchase order.
  purchase_requisition: {
    party: "Supplier", who: "supplier", parties: "suppliers", newParty: "/suppliers/new", account: "Expense account", numberLabel: "Requisition no.",
    notes: "Notes", noun: "requisition", posting: [],
  },
} as const;

/** What the form needs from a saved document to edit it: an invoice draft, or a quote or sales order. */
type Draft = Pick<InvoiceDetail, "id" | "contact" | "issue_date" | "due_date" | "payment_terms_id" | "tax_mode" | "class_id" | "location_id" | "custom_fields" | "billing_address" | "shipping_address" | "email_to" | "email_cc" | "email_bcc" | "ship_via" | "ship_date" | "tracking_number" | "message_on_statement" | "discount_type" | "discount_value" | "deposit_amount" | "deposit_account_id" | "currency" | "fx_rate" | "prices_include_tax" | "salesperson_id"
  | "warehouse_id" | "number" | "notes" | "lines" | "lock_version"> & { status: string; reference?: string | null;
  /** A draft expense or cash sale (E1): the money account and how it was paid. */
  paid_from_account_id?: string | null; payment_method?: string | null; payment_method_id?: string | null;
  /** 172: the tax withheld on the spot (an expense's from the supplier, a cash sale's by the customer) and its certificate. */
  withholding?: string | null; withholding_certificate?: string | null;
  /** 179: the tax withheld line by line; none on one saved before lines were kept. */
  withholdings?: DocumentWithholdingLine[] | null;
  /** A requisition's own: what it is for, and when it is needed (132). */
  purpose?: string | null; needed_by?: string | null };


/** Kept for callers and tests that pass tax rates on their own. */
export interface TaxRateOption {
  id: string;
  code: string;
  name: string;
  rate: string;
}

/** The fields typed straight into the form (the rest is the form's state, kept with useStateDraft). */
const KEPT_FIELDS = ["email_cc", "email_bcc", "ship_via", "ship_date", "ship_date__typed", "tracking_number", "reference", "number", "notes",
  "message_on_statement", "paid_from_account_id", "payment_method_choice", "salesperson_id", "warehouse_id", "deposit_account_id", "reason", "needed_by", "needed_by__typed",
  "withholding_certificate"] as const;

interface Line {
  key: number;
  itemId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  taxRateId: string;
  accountId: string;
  projectId?: string;
  /** 111: Service date, and the line's class and location when tracked per line. */
  serviceDate?: string;
  classId?: string;
  locationId?: string;
  /** The sales order line this invoice line delivers (067): kept through edits. */
  sourceLineId?: string;
  /** 072: another unit of the item; empty is the item's own unit. */
  unitId?: string;
  /** The price came from the product (or price list) and follows it: worked out again when the currency or rate changes. */
  auto?: boolean;
  /** Purchase forms: a Category details line (an account) or an Item details line (a product or service). */
  section?: "category" | "item";
  /** The tax was chosen on the line (or saved with it): choosing another customer leaves it as it is. */
  taxTyped?: boolean;
  /** 074: the batch a bill line brings in (an item tracked by batch). */
  batchNumber?: string;
  batchExpires?: string;
}

const isDecimal = (v: string) => /^\d+(\.\d+)?$/.test(v.replace(/,/g, ""));
const plain = (v: string) => v.replace(/,/g, "");
const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** The forms of this file that ask for suggestions from the books when their customer or supplier is chosen. */
const SUGGESTING: Partial<Record<string, SuggestingForm>> = { invoice: "invoice", sales_receipt: "sales_receipt", quote: "quote", sales_order: "sales_order",
  bill: "bill", purchase_order: "purchase_order", expense: "expense" };

/** A quantity or price as the API sends it (1.00, 1150.50) the way a person types it: 1, 1,150.5. */
const asTyped = (v: string) => groupAmount(v.includes(".") ? v.replace(/\.?0+$/, "") : v);

/** The forms of this file the assistant fills in (new ones only). */
const ASSIST_FORMS: Partial<Record<string, FormId>> = { invoice: "invoice", bill: "bill", expense: "expense", quote: "quote", sales_order: "sales_order" };

/**
 * What the assistant fills in, in the order a person would: who it is for (which brings their terms, currency,
 * addresses and usual account), the date, a due date said, a currency said, then each line: a line to put it on,
 * its product or what it was for, its unit, then its quantity and price as said. One step a render, so each step
 * works from what the one before it left. A total is never written: the form works it out as it always does.
 */
type FillStep = { do: "touch" | "party" | "date" | "due" | "currency" } | { do: "room" | "pick" | "unit" | "amounts"; line: number };
function fillPlan(fill: Fill): FillStep[] {
  const lines = (fill.said.lines ?? []).flatMap((_, line): FillStep[] => [{ do: "room", line }, { do: "pick", line }, { do: "unit", line }, { do: "amounts", line }]);
  return [{ do: "touch" }, { do: "party" }, { do: "date" }, { do: "due" }, { do: "currency" }, ...lines];
}

/**
 * A new invoice on the company's own customers, income accounts, tax rates and currencies. Totals are previewed with
 * the same exact-decimal rules as the API (src/lib/decimal.ts mirrors TaxCalculator); the API recalculates on save,
 * and its numbers are the ones that post.
 */
export function InvoiceForm({ options, kind = "invoice", draft, contactId, acknowledged = [], attachments }: {
  options: InvoiceOptions; kind?: keyof typeof KIND; draft?: Draft; contactId?: string;
  /** What the person confirmed in the pop-up on the document's page before coming to edit it (sent with the save). */
  acknowledged?: AckKind[];
  /** The files already kept with the invoice, bill or expense being edited, and whether this member may add more. */
  attachments?: { files: { id: string; file_name: string; size_bytes: number; added_by?: string }[]; canAdd: boolean } | null;
}) {
  const words = KIND[kind];
  const purchase = kind === "purchase_order";
  // A requisition is asked for by anyone who may ask: no "+ Add new" (they may not add suppliers, items or accounts).
  const requisition = kind === "purchase_requisition";
  const canAdd = !options.demo && !requisition;
  const quote = kind === "quote" || kind === "sales_order" || purchase || requisition;
  // A quote already sent, or an order already confirmed, is revised: its earlier version is kept, with what changed.
  const revision = quote && draft !== undefined && draft.status !== "draft";
  // A posted invoice, bill, expense or cash sale corrected in place: it keeps its number (unless another is typed) and shows the new figures; the version before stays in its History.
  const correcting = (kind === "invoice" || kind === "bill" || kind === "expense" || kind === "sales_receipt") && draft !== undefined && draft.status === "posted";
  const [state, action, pending] = useActionState(kind === "bill" ? createBill : kind === "expense" ? createExpense : kind === "sales_receipt" ? createSalesReceipt
    : requisition ? saveRequisition : purchase ? savePurchaseOrder : quote ? saveQuote : createInvoice, undefined);
  const onTheSpot = kind === "expense" || kind === "sales_receipt";   // paid at once, from or into a money account
  const today = todayIn();
  // 120: a company not registered for VAT charges none on its sales (Settings, Accounting); bills still show the VAT paid.
  const noVat = options.vatRegistered === false && (kind === "invoice" || kind === "quote" || kind === "sales_order" || kind === "sales_receipt");
  const offeredRates = noVat ? options.taxRates.filter((r) => r.kind !== "vat") : options.taxRates;
  const firstRate = offeredRates[0]?.id ?? "";
  // A customer exempt from VAT: their new lines start on the VAT exempt rate, as the API gives a line sent without
  // one (CustomerExemption). Any line can be changed to another rate.
  const taxedSale = kind === "invoice" || kind === "quote" || kind === "sales_order" || kind === "sales_receipt";
  const startRate = (contact: { tax_exempt?: boolean } | undefined) => (taxedSale ? exemptRateFor(contact, offeredRates) : null) ?? firstRate;
  const anyAccount = options.accounts[0]?.id ?? "";
  // What a bill, expense or purchase order is for starts blank (the first of the
  // chart was "1400 Prepaid expenses"); the supplier's default account fills it when one is chosen.
  const firstAccount = kind === "bill" || kind === "expense" || purchase || requisition ? "" : anyAccount;

  // Opened from a customer's page (New invoice there): the form starts as if that customer had been chosen (their
  // email, addresses and usual term); one in another currency is left to choose, which brings its rate.
  const seed = !draft && contactId ? options.customers.find((c) => c.id === contactId && (!c.currency || c.currency === options.baseCurrency)) : undefined;
  const [customerId, setCustomerId] = useState(draft?.contact.id ?? seed?.id ?? "");
  // The "+ Add new": customers (or suppliers), products or services and accounts added from the form join its lists.
  const [contacts, setContacts] = useState(options.customers);
  const [accounts, setAccounts] = useState(options.accounts);
  const [adding, setAdding] = useState<null | { what: "contact" } | { what: "item" | "account"; line: number } | { what: "class" | "location"; line: number }>(null);
  const [issueDate, setIssueDate] = useState(draft?.issue_date ?? today);
  // The Terms (109), on invoices and bills: the term sets the due date from the date, in the company's calendar;
  // changing the customer brings their usual term, changing the date or the term sets it again; a date typed stands.
  const termed = kind === "invoice" || kind === "bill";
  const terms = options.terms ?? [];
  const calendar = options.calendar ?? "gregorian";
  const dueBy = (date: string, id: string, contactId: string, among: ContactOption[] = contacts): string => {
    const term = terms.find((t) => t.id === id);
    if (term) return termDueDate(date, term, calendar);
    const contact = among.find((c) => c.id === contactId);
    return contact ? addDays(date, contact.payment_terms_days) : "";
  };
  const seedTerm = termed && seed?.payment_terms_id && terms.some((t) => t.id === seed.payment_terms_id) ? seed.payment_terms_id : "";
  const [termId, setTermId] = useState(draft ? draft.payment_terms_id ?? "" : seedTerm);
  const [due, setDue] = useState(draft?.due_date ?? (seed && termed ? dueBy(today, seedTerm, seed.id, [seed]) : ""));
  const term = terms.find((t) => t.id === termId);
  // This kind's numbering (108): the next number shown, editable when custom numbers are allowed; a book is typed.
  const numbering = options.numbers?.find((n) => n.doc_type === kind);
  // A bill's own number is always from the sequence (its Bill no. is the supplier's), so it is never "from a book".
  const manual = kind !== "bill" && (numbering ? numbering.mode === "manual" : options.manualNumbers);
  // Discarding a kept draft puts the number field back as the form opened (it holds its own state).
  const [numberKey, setNumberKey] = useState(0);
  const custom = numbering?.allow_custom ?? true;
  const suggested = manual ? "" : numbering?.next_number ?? "";
  const [currency, setCurrency] = useState(draft?.currency ?? options.baseCurrency);
  // Paid from / Received into, with any account opened here by "+ Add new" (Banking's form in a dialog). The list is
  // left uncontrolled (the draft keeps its choice); a new account is chosen by drawing the list again with it chosen.
  const [addedBanks, setAddedBanks] = useState<NonNullable<InvoiceOptions["moneyAccounts"]>>([]);
  const [addingBank, setAddingBank] = useState(false);
  const [paidFromPick, setPaidFromPick] = useState<{ key: number; id: string } | null>(null);
  const paidFromBefore = useRef("");
  const moneyAccounts = addedBanks.reduce(withBank, options.moneyAccounts ?? []);
  const paidFromList = moneyAccounts.filter((a) => [currency, options.baseCurrency].includes(a.currency ?? options.baseCurrency));
  // Accounts in another currency are listed greyed, with why (27 Dec 2026): money moves between currencies with a transfer.
  const heldIn = (a: { currency?: string | null }) => a.currency ?? options.baseCurrency;
  const paidFromRefused = Object.fromEntries(moneyAccounts.filter((a) => !paidFromList.includes(a))
    .map((a) => [a.id, paymentAccountRefusal(heldIn(a), currency, options.baseCurrency)]));
  // An invoice's deposit is received into an account in the invoice's own currency.
  const depositRefused = Object.fromEntries(moneyAccounts.filter((a) => heldIn(a) !== currency)
    .map((a) => [a.id, `Kept in ${heldIn(a)}: the deposit on an invoice in ${currency} is received into an account in ${currency}.`]));
  const inOther = (a: { code: string; name: string; currency?: string | null; depth: number }) => `${treeLabel(a)}${heldIn(a) !== currency ? ` (${heldIn(a)})` : ""}`;
  // Multicurrency: "1 USD = 155.25 ETB", filled with the company's rate for the date (the newest within a
  // week, as saving would take it) and changed if need be. A draft keeps the rate it was saved with.
  const foreign = currency !== options.baseCurrency;
  const [rate, setRate] = useState(draft && draft.currency !== options.baseCurrency ? draft.fx_rate ?? "" : "");
  const [rateTyped, setRateTyped] = useState(Boolean(draft && draft.currency !== options.baseCurrency));
  const [rateFound, setRateFound] = useState<({ key: string } & FoundRate) | null>(null);
  const { date: written } = useDates();
  // Amounts are (110): the document's own, else the company's default. Out of scope of tax: no tax at all.
  const [mode, setMode] = useState<TaxMode>(draft ? draft.tax_mode ?? (draft.prices_include_tax ? "inclusive" : "exclusive") : options.amountsAre ?? "exclusive");
  const inclusive = mode === "inclusive";
  const untaxed = mode === "out_of_scope";
  const projects = options.projects ?? [];
  // Customize (111): the sales or purchase form's fields, and how classes and locations are tracked.
  const purchase_ = kind === "bill" || kind === "expense" || kind === "purchase_order" || requisition;
  const content = options.formContent;
  const show = (purchase_ ? content?.purchases : content?.sales) ?? ({} as Partial<Record<FormField, boolean>>);
  // The class and location tracking: shown whenever it is on, with "+ Add new", so the first class is added here.
  const [classes, setClasses] = useState(options.classes ?? []);
  const [locations, setLocations] = useState(options.locations ?? []);
  const classesBy = options.demo && classes.length === 0 ? "off" : content?.track_classes ?? "off";
  const locationsBy = options.demo && locations.length === 0 ? "off" : content?.track_locations ?? "off";
  // A line's tracking: its own columns of the line (class, project, location), so the product column takes less.
  const tracked = classesBy === "line" || projects.length > 0 || locationsBy === "line";
  const customFields = (content?.custom_fields ?? []).filter((f) => (purchase_ ? f.purchases : f.sales));
  // 112: who it goes to and where, filled from the customer (or supplier) and changed per document.
  const sale = !purchase_;
  const [emailTo, setEmailTo] = useState(draft ? draft.email_to ?? "" : seed?.email ?? "");
  const [billTo, setBillTo] = useState(draft ? draft.billing_address ?? "" : addressText(seed?.address));
  // A customer without a delivery address of their own (an empty one counts) is shipped to at their billing address.
  const [shipTo, setShipTo] = useState(draft ? draft.shipping_address ?? "" : addressText(seed?.delivery_address) || addressText(seed?.address));
  // Tags and files chosen while creating (112): tags go with the save; files go up from here once it is saved.
  // A document that exists already (a draft, or a posted one being edited) takes its files as they are chosen.
  const fileKind = kind === "invoice" || kind === "bill" || kind === "expense" ? kind : null;
  const attachable = !draft && fileKind !== null;
  const tags = attachable && show.tags !== false ? options.tags ?? [] : [];
  const files = useRef<File[]>([]);
  const router = useRouter();
  const [sending, setSending] = useState(false);
  // Each file on its way once the document is saved: how far it has gone, or why it was not kept.
  const [uploads, setUploads] = useState<{ key: string; name: string; size: number; picture: boolean; progress: number | null; problem: string | null }[]>([]);
  const uploading = useRef(false);
  const shown = useRef(false);
  // 113: The discount before tax (sales forms) and deposit (invoices), when on in Customize.
  const discountable = sale && Boolean(show.discount);
  const [discountType, setDiscountType] = useState<"percent" | "amount">(draft?.discount_type ?? "percent");
  const [discountValue, setDiscountValue] = useState(draft?.discount_value ? groupAmount(String(Number(draft.discount_value))) : "");
  const depositable = kind === "invoice" && Boolean(show.deposit);
  const [deposit, setDeposit] = useState(draft?.deposit_amount && Number(draft.deposit_amount) > 0 ? groupAmount(draft.deposit_amount) : "");
  // 172: tax withheld on the spot, on an expense (from the supplier) or a cash sale (by the customer): taken off what was
  // paid or received, the total as it is (lib/documentWithholding.ts). The country pack's usual amount is suggested.
  // 180: a bill and an invoice carry it the same way, on their own date: what is owed or due is the total less it.
  const held: WithheldKind | null = kind === "expense" || kind === "sales_receipt" || kind === "bill" || kind === "invoice" ? kind : null;
  // 179: line by line, added with + Add withholding: the tax (one of the company's withholding taxes), what it is
  // worked out on (the lines before VAT until another amount is typed) and the amount (the rate's part of that until
  // the certificate's own is typed). A saved document opens with its lines as they were.
  // A bill's or an expense's may also be typed as a line of its own, below zero on withholding payable (2 Jan 2027): the
  // API keeps it with the tax withheld, and it opens again as that line (lines, below), not in the Withholding card.
  const payableAccount = kind === "bill" || kind === "expense" ? options.accounts.find((a) => a.system_key === "withholding_payable") : undefined;
  const [withholdings, setWithholdings] = useState<WithheldLine[]>(() => (held && draft ? linesOfSaved(draft, draft.lines.reduce((t, l) => t + parse(l.line_subtotal), 0n), payableAccount !== undefined) : []));
  // The company's withholding taxes, and any a saved line names that is no longer offered (it keeps its name and rate).
  const withholdingTaxes = [...(options.withholdingTaxes ?? []),
    ...(draft?.withholdings ?? []).filter((l) => l.tax_rate_id !== null && l.rate !== null && !(options.withholdingTaxes ?? []).some((t) => t.id === l.tax_rate_id))
      .map((l) => ({ id: l.tax_rate_id as string, name: l.name, rate: l.rate as string }))];
  // An expense's or a bill's supplier's rule is asked for when they are chosen; a sale's is the same for every customer.
  const [adviceFor, setAdviceFor] = useState<{ id: string; advice: WithholdingAdvice | null } | null>(null);
  // The purchase forms: Category details (an account and an amount) and Item details (products and services).
  // Step 10: an expense has both, as a bill does. Sales forms have one table; the product gives the account.
  const sections = kind === "bill" || kind === "expense" || kind === "purchase_order" || requisition;
  const sectionOf = (itemId: string | null | undefined): Line["section"] => (sections && !itemId ? "category" : sections ? "item" : undefined);
  const [lines, setLines] = useState<Line[]>(() => draft && draft.lines.length > 0
    ? draft.lines.map((l, i) => ({ key: i + 1, section: sectionOf(l.item_id), itemId: l.item_id ?? "", description: l.description, quantity: l.quantity, unitPrice: l.unit_price,
        taxRateId: l.tax_rate_id ?? "", accountId: l.account_id, projectId: l.project_id ?? "", serviceDate: l.service_date ?? "", // Step 8: a line without its own class or location takes the document's (saved one to each transaction, or before).
        classId: l.class_id ?? (classesBy === "line" ? draft.class_id ?? "" : ""), locationId: l.location_id ?? (locationsBy === "line" ? draft.location_id ?? "" : ""), sourceLineId: l.source_line_id ?? undefined, unitId: l.unit_id ?? "",
        batchNumber: l.batch_number ?? "", batchExpires: l.batch_expires_on ?? "", taxTyped: true }))
      .map((l) => (l.section === "category" && l.quantity !== "1" && /^\d/.test(l.quantity) ? { ...l, unitPrice: timesFactor(l.unitPrice, l.quantity) ?? l.unitPrice, quantity: "1" } : l))
      // Shown grouped as they open ("1,500.00"), as AmountFormat groups what is typed; plain() reads them back.
      .map((l) => ({ ...l, quantity: groupAmount(l.quantity), unitPrice: groupAmount(l.unitPrice) }))
      // Tax withheld typed as a line comes back as that line: withholding payable, below zero.
      .concat((payableAccount ? draft.withholdings ?? [] : []).filter(wasTyped).map((w, i) => ({ key: draft.lines.length + i + 1, section: sectionOf(null), itemId: "", description: w.name, quantity: "1",
        unitPrice: `-${groupAmount(w.amount)}`, taxRateId: "", accountId: payableAccount!.id, projectId: "", serviceDate: "", classId: "", locationId: "", sourceLineId: undefined, unitId: "", batchNumber: "", batchExpires: "", taxTyped: true })))
    : sections
      ? [{ key: 1, section: "category", itemId: "", description: "", quantity: "1", unitPrice: "", taxRateId: firstRate, accountId: firstAccount },
        { key: 2, section: "item", itemId: "", description: "", quantity: "1", unitPrice: "", taxRateId: firstRate, accountId: firstAccount }]
      : [{ key: 1, section: sectionOf(null), itemId: "", description: "", quantity: "1", unitPrice: "", taxRateId: startRate(seed), accountId: firstAccount }]);
  const [items, setItems] = useState(options.items ?? []);
  // Products and services are offered on every form (an expense's too, step 10); in the demo, only when it has some.
  const itemsShown = items.length > 0 || !options.demo;
  const withUnits = kind !== "expense" && items.some((i) => (i.units ?? []).length > 0);   // 072: the Unit column only when an item has units
  // A bundle's stock parts leave too (073): it needs a warehouse as a stock item does.
  const stockLine = lines.some((l) => ["inventory", "bundle"].includes(items.find((i) => i.id === l.itemId)?.type ?? ""));
  // What is on hand in the warehouse chosen, shown under each stock line while it is typed. A sale of more is said and
  // still saved. Not said on a purchase, on a posted invoice corrected (its goods already left), nor for a line made from
  // an order (its goods may have left on a delivery note: the saved page counts those).
  const [warehouseId, setWarehouseId] = useState(pickWarehouse(options.warehouses ?? [], draft?.warehouse_id) ?? "");
  const selling = ["invoice", "sales_receipt", "quote", "sales_order"].includes(kind) && !correcting;
  const stockItems = items.filter((i) => ["inventory", "bundle"].includes(i.type));
  const onHand = useStockOnHand(options.demo ? "" : warehouseId, lines.map((l) => l.itemId).filter((id) => stockItems.some((i) => i.id === id)));
  const needs = stockNeeds(lines.filter((l) => !l.sourceLineId).map((l) => ({ itemId: l.itemId, quantity: plain(l.quantity),
    factor: items.find((i) => i.id === l.itemId)?.units?.find((u) => u.id === l.unitId)?.factor })));
  type Priced = { id: string; price: string | null; units?: { id: string; factor: string }[] };
  /**
   * A product's price on this document, in a unit of it (072: its own price times the unit's size):
   *   - 080: the customer's price list price in the document's currency, when the list has the product;
   *   - else the product's own price, kept in the company's currency, converted at the
   *     document's rate on a foreign-currency document (600.00 ETB at 155.25 is 3.86 USD).
   * Null when there is none, or no rate yet to convert it with.
   */
  const priceIn = (item: Priced, unitId = "", cur = currency, r = rate, contactId = customerId): string | null => {
    const factor = (unitId && item.units?.find((u) => u.id === unitId)?.factor) || "1";
    const listId = contacts.find((c) => c.id === contactId)?.price_list_id;
    const listed = listId ? options.priceLists?.find((p) => p.id === listId && p.currency === cur)?.prices[item.id] : undefined;
    const sized = (p: string) => (factor === "1" ? p : timesFactor(p, factor));
    const shown = (p: string | null) => (p === null ? null : groupAmount(p));   // grouped, as a typed price is
    if (listed) return shown(sized(listed));
    if (!item.price) return null;
    const own = sized(item.price);
    return shown(own === null || cur === options.baseCurrency ? own : convertPrice(own, r));
  };
  /** Whether a line's price comes from the product: it has one (or a list price), even before a rate converts it. */
  const follows = (item: Priced) => Boolean(item.price) || priceIn(item) !== null;
  /** Lines priced from a product are priced again in a new currency or at a new rate; a price typed stays. */
  const reprice = (cur: string, r: string, contactId = customerId) =>
    setLines((ls) => ls.map((l) => {
      const item = l.auto && l.itemId ? items.find((i) => i.id === l.itemId) : undefined;
      return item ? { ...l, unitPrice: priceIn(item, l.unitId, cur, r, contactId) ?? "" } : l;
    }));
  /** The currency changes (picked, or the customer's): the rate is the company's for the date until one is typed. */
  const changeCurrency = (cur: string, contactId = customerId) => {
    if (cur === currency) return;
    setCurrency(cur);
    setRateTyped(false);
    setRateFound(null);
    setRate("");
    reprice(cur, cur === options.baseCurrency ? "1" : "", contactId);
  };
  /** Picking an item fills the line from it; the person can still change what was filled. */
  const pickItem = (key: number, itemId: string, added?: ItemOption) => {
    const item = added ?? items.find((i) => i.id === itemId);
    setLines((ls) => ls.map((l) => {
      if (l.key !== key) return l;
      if (!item) return { ...l, itemId, unitId: "", auto: false };
      const price = priceIn(item);
      const auto = follows(item);
      return { ...l, itemId, unitId: "", auto, description: item.name, unitPrice: price ?? (auto ? "" : l.unitPrice),
        accountId: item.account_id && accounts.some((a) => a.id === item.account_id) ? item.account_id : l.accountId };
    }));
  };
  /** 072: another unit of the item; the price follows from the item's own price times the unit's size. */
  const pickUnit = (key: number, unitId: string) => {
    setLines((ls) => ls.map((l) => {
      if (l.key !== key) return l;
      const item = items.find((i) => i.id === l.itemId);
      const price = item ? priceIn(item, unitId) : null;
      return { ...l, unitId, ...(price !== null ? { unitPrice: price, auto: true } : {}) };
    }));
  };
  // The company's rate for the currency and date, as saving would take it, until the person types one.
  const rateKey = `${currency}|${issueDate}`;
  useEffect(() => {
    if (!foreign || rateTyped || options.demo) return;
    let gone = false;
    rateFor(currency, issueDate).then((found) => {
      if (gone) return;
      setRateFound({ key: `${currency}|${issueDate}`, ...found });
      setRate(found.rate ?? "");
      reprice(currency, found.rate ?? "");
    }).catch(() => undefined);
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again only when the currency, date or typed state change
  }, [currency, issueDate, rateTyped, foreign]);
  const rateOk = foreign && /^\d+(\.\d{1,6})?$/.test(plain(rate.trim())) && Number(plain(rate)) > 0;
  /** An amount in the company's currency at the rate, as it will be booked; shown beside foreign amounts. */
  const inBase = (amount: bigint) => (rateOk ? toBase(amount, plain(rate.trim())) : null);
  /** A foreign amount's company-currency value under it, in the posting previews. */
  const inBased = (amount: bigint) => {
    const b = inBase(amount);
    return b === null ? null : <span className="block text-[12px] text-muted">{formatMoney(b, options.baseCurrency)}</span>;
  };

  const customer = contacts.find((c) => c.id === customerId);
  /** The VAT exempt rate when this customer is exempt from VAT (and it is offered): shown with the reason on the form. */
  const exemptRate = taxedSale ? exemptRateFor(customer, offeredRates) : null;
  const rateOf = (id: string) => (untaxed ? "0" : options.taxRates.find((t) => t.id === id)?.rate ?? "0");
  /** A bill's or expense's line on a loan, drawings or another settlement account is no purchase: it carries no tax. */
  const taxFree = (l: Line) => {
    if (!purchase_ || l.section !== "category") return false;
    const a = accounts.find((x) => x.id === l.accountId);
    return Boolean(a?.type) && !takesTax({ type: a!.type!, subtype: a!.subtype });
  };
  /** The tax code a line goes with: none on a settlement line, whatever was chosen before its account changed. */
  const taxOf = (l: Line) => (taxFree(l) ? "" : l.taxRateId);
  /** A bill's or an expense's line that is tax withheld from the supplier: below zero on withholding payable. */
  const isWithheldLine = (l: Line) => payableAccount !== undefined && l.section === "category" && isSignedDecimal(l.quantity) && isSignedDecimal(l.unitPrice)
    && typedWithheld(accounts.find((a) => a.id === l.accountId) ?? {}, parse(plain(l.quantity)) * parse(plain(l.unitPrice)) < 0n);
  const typedLines = lines.filter(isWithheldLine);
  // A line below zero (a discount given, a deposit taken off) counts as typed, in every figure on the form (27 Dec 2026).
  // Tax withheld typed as a line is no part of the price or of its VAT: it is taken off after the total (withheldWork).
  const valid = lines.filter((l) => isSignedDecimal(l.quantity) && isSignedDecimal(l.unitPrice) && !isWithheldLine(l));
  const totals = useMemo(
    () => discountedAmounts(valid.map((l) => ({ quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), taxRate: rateOf(taxOf(l)) })), currency, inclusive,
      discountable && discountValue.trim() !== "" ? { type: discountType, value: plain(discountValue).replace(/%/g, "") } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, mode, currency, discountable, discountType, discountValue],
  );
  // The tax of each rate, for the totals: VAT 15% on 1,000.00, after the discount (taken out of the amounts when they
  // include it), each line as it will be saved, so the saved page (savedTotals) shows the same rows.
  const byRate = untaxed ? [] : taxShares(valid.map((l, i) => ({ taxRateId: taxOf(l) || null, subtotal: totals.lines[i]?.subtotal ?? 0n, tax: totals.lines[i]?.tax ?? 0n })),
    (id) => options.taxRates.find((t) => t.id === id)?.name);
  // The discount is on the lines above zero only (TaxCalculator::discount): said under it when a line is below zero.
  const discountBase = totals.lines.reduce((t, x) => (x.subtotal + x.share > 0n ? t + x.subtotal + x.share : t), 0n);
  const someBelowZero = totals.lines.some((x) => x.subtotal < 0n);
  const rateName = (id: string) => options.taxRates.find((t) => t.id === id)?.name ?? "Tax";
  /** Under a line's amount: the tax on it, and with amounts that include tax, what is left before it. */
  const taxNote = (amt: Amounts | null, taxRateId: string) => (amt && amt.tax !== 0n ? (
    <span className="mt-0.5 block whitespace-nowrap text-[12px] font-normal text-muted">
      {inclusive ? `Includes ${rateName(taxRateId)}: ${formatAmount(amt.tax, currency)} · Net ${formatAmount(amt.subtotal, currency)}`
        : `+ ${rateName(taxRateId)}: ${formatAmount(amt.tax, currency)}`}
    </span>
  ) : null);

  // 172: the tax withheld, what it is worked out on (before VAT, as goods and services, settlement lines left out) and
  // the suggestion, held against the thresholds in the company's currency at the document's rate.
  useEffect(() => {
    if ((kind !== "expense" && kind !== "bill") || options.demo || !customerId) return;
    let gone = false;
    (kind === "bill" ? billWithholding(customerId) : expenseWithholding(customerId)).then((advice) => { if (!gone) setAdviceFor({ id: customerId, advice }); }).catch(() => undefined);
    return () => { gone = true; };
  }, [kind, options.demo, customerId]);
  const advice = kind === "sales_receipt" || kind === "invoice" ? options.withholding ?? null : adviceFor?.id === customerId ? adviceFor.advice : null;
  const exemptSupplier = (kind === "expense" || kind === "bill") && advice !== null && !advice.applies && advice.note.startsWith("Exempt");
  const basis = documentBasis(valid.map((l, i) => ({
    subtotal: totals.lines[i]?.subtotal ?? 0n,
    goods: isGoods(items.find((x) => x.id === l.itemId)?.type, accounts.find((x) => x.id === l.accountId)?.subtype),
    purchased: !taxFree(l),
  })));
  // What a line is worked out on until another amount is typed: the lines before VAT, what is not a purchase left out.
  const withholdingBase = parse(basis.goods) + parse(basis.services);
  const withheldWork = held ? workWithholding(held, withholdings, withholdingTaxes, withholdingBase, totals.total, exemptSupplier, typedLines.map((l) => ({
    key: l.key, description: l.description, account: payableAccount?.name ?? "",
    amount: -lineAmounts({ quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), taxRate: "0" }, currency, inclusive).subtotal }))) : null;
  const withheldWrong = withheldWork?.problem ?? null;
  // What is wrong with the whole of it, as typed or as the server said: in the Withholding card, or under the line typed.
  const withheldRefusal = withheldWrong ?? state?.fields?.withholding?.[0] ?? null;
  const withheldNow = withheldWork === null || withheldWrong ? 0n : withheldWork.amount;
  const anyBase = basis.goods !== "0.00" || basis.services !== "0.00";
  // In another currency nothing is suggested until the rate is known: the thresholds are in the company's currency.
  const fxForTax = foreign && rateOk ? plain(rate.trim()) : null;
  const suggestable = held !== null && advice !== null && advice.applies && anyBase && (!foreign || rateOk);
  const usualWithheld = suggestable && advice ? suggestedWithholding(advice, basis, fxForTax) : "";
  const withheldHint = !held || !advice ? null : suggestable ? withholdingHint(advice, basis, fxForTax) : advice.note;
  // The suggestion as a line: its tax among the company's, on the parts above their thresholds. Offered while the
  // lines come to another amount, unless the tax is already split over several lines or typed as one (that is the
  // person's own working).
  const usualLine = (key: number) => (advice && usualWithheld ? suggestedLine(key, advice, withholdingTaxes, parse(withholdingOn(advice, basis, fxForTax)), parse(usualWithheld), withholdingBase) : null);
  const offerUsual = withheldWork !== null && usualWithheld !== "" && typedLines.length === 0 && withheldWork.kept.length <= 1 && parse(usualWithheld) !== withheldWork.amount;
  const useUsual = () => { const line = usualLine(1); if (line) setWithholdings([line]); };
  /** + Add withholding: the first line is the country's suggestion when there is one; otherwise the next tax not yet on a line. */
  const addWithholding = () => setWithholdings((ls) => {
    if (ls.length >= MAX_LINES) return ls;
    const key = Math.max(0, ...ls.map((l) => l.key)) + 1;
    const first = ls.length === 0 && typedLines.length === 0 ? usualLine(key) : null;
    if (first) return [first];
    const free = withholdingTaxes.find((t) => !ls.some((l) => l.taxRateId === t.id));
    return [...ls, { key, taxRateId: free?.id ?? "", base: null, amount: null }];
  });
  const updateWithholding = (key: number, patch: Partial<WithheldLine>) => setWithholdings((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // Kept in this browser until saved (components/FormDrafts.tsx): the document's state (customer, dates, lines…)
  // and the fields typed straight into the form. A half-filled invoice opens again as it was left.
  const formRef = useRef<HTMLFormElement>(null);
  const keptState = useStateDraft("state",
    { customerId, issueDate, termId, due, currency, rate, rateTyped, mode, emailTo, billTo, shipTo, discountType, discountValue, deposit, withholdings, lines },
    (v) => {
      // Only what this company has: a choice of another company is dropped (lib/formDraft known).
      const ids = (list: { id: string }[]) => list.map((x) => x.id);
      const [contactIds, accountIds, itemIds, rateIds] = [ids(contacts), ids(accounts), ids(items), ids(options.taxRates)];
      const kept = known(v.currency, options.currencies, options.baseCurrency);
      const sameCurrency = kept === v.currency;
      setCustomerId(known(v.customerId, contactIds)); setIssueDate(v.issueDate); setTermId(known(v.termId, ids(terms))); setDue(v.due); setCurrency(kept);
      setRate(sameCurrency ? v.rate : ""); setRateTyped(sameCurrency && v.rateTyped); setMode(v.mode); setEmailTo(v.emailTo); setBillTo(v.billTo); setShipTo(v.shipTo);
      setDiscountType(v.discountType); setDiscountValue(v.discountValue); setDeposit(v.deposit);
      // A form kept before lines of withholding (179) holds the one amount typed: it comes back as a line with no tax named.
      const typedBefore = (v as { withheld?: string }).withheld;
      setWithholdings(Array.isArray(v.withholdings)
        ? v.withholdings.map((l) => ({ ...l, taxRateId: known(l.taxRateId, ids(withholdingTaxes)) }))
        : typedBefore && typedBefore.trim() !== "" ? [{ key: 1, taxRateId: "", base: null, amount: typedBefore }] : []);
      setLines(v.lines.map((l) => ({ ...l, itemId: known(l.itemId, itemIds), accountId: known(l.accountId, accountIds, l.accountId ? firstAccount : ""), taxRateId: known(l.taxRateId, rateIds) })));
    });
  const keptFields = useFormDraft(formRef, { id: "fields", only: KEPT_FIELDS });
  const keptAt = keptState.restoredAt ?? keptFields.restoredAt;
  // The save may be asked to be confirmed first: the same data is then sent again with what was confirmed.
  const confirm = useConfirmResubmit(state, (data) => {
    keptState.sending(true);
    keptFields.sending(true);
    startTransition(() => action(data));
  });
  useEffect(() => {
    if (state?.error || state?.confirm) { keptState.sending(false); keptFields.sending(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const next = state?.next;
  useEffect(() => {
    shown.current = true;
    if (next && !uploading.current) {
      uploading.current = true;
      (async () => {
        const list = files.current;
        const flags: string[] = [];
        setUploads(list.map((f, i) => ({ key: `u${i}`, name: f.name, size: f.size, picture: isPicture(f), progress: null, problem: null })));
        for (const [i, file] of list.entries()) {
          const patch = (change: { progress: number | null; problem?: string | null }) => setUploads((all) => all.map((u, n) => (n === i ? { ...u, ...change } : u)));
          // One that would be refused (too large, not a PDF or a picture) is not sent; the document's page says why.
          let flag = problemFlag(file);
          if (!flag) {
            patch({ progress: 0 });
            flag = (await uploadAttachment(next.kind, next.id, file, (fraction) => patch({ progress: fraction }))).flag;
          }
          flags.push(flag);
          patch(flag === "added" ? { progress: 1 } : { progress: null, problem: flagText(flag) });
        }
        files.current = [];
        // The document opens either way; a file that was not kept is said there, over its Files. After Save and new
        // the empty form opens instead, unless a file was not kept: then the document does, to say so.
        const refused = firstRefusal(flags);
        if (shown.current) router.push(withAttachmentFlag(refused ? next.page ?? next.href : next.href, refused));
      })();
    }
    return () => { shown.current = false; };
  }, [next, router]);
  if (next && !sending) setSending(true);

  /** Choosing a customer (or supplier) fills the form from them: email, addresses, terms, currency, usual account. */
  const chooseContact = (c: ContactOption | undefined) => {
    suggestedTax.current = null;
    setSuggestFor(c?.id ?? null);
    // Lines still on the rate the last customer started them on move to this one's (exempt from VAT, or not).
    const [from, to] = [startRate(customer), startRate(c)];
    if (from !== to) setLines((ls) => ls.map((l) => (!l.taxTyped && l.taxRateId === from ? { ...l, taxRateId: to } : l)));
    setCustomerId(c?.id ?? "");
    setEmailTo(c?.email ?? "");
    setBillTo(addressText(c?.address));
    setShipTo(addressText(c?.delivery_address) || addressText(c?.address));
    if (termed) {
      const usual = c?.payment_terms_id && terms.some((t) => t.id === c.payment_terms_id) ? c.payment_terms_id : "";
      setTermId(usual);
      setDue(c ? dueBy(issueDate, usual, c.id, [c]) : "");
    }
    if (c?.currency && options.currencies.includes(c.currency)) changeCurrency(c.currency, c.id);
    // A supplier's default account goes on the lines that still have the first account.
    const usual = c?.default_account_id;
    if (usual && accounts.some((a) => a.id === usual)) {
      lastAccount.current = usual;
      setLines((ls) => ls.map((l) => (l.accountId === firstAccount ? { ...l, accountId: usual } : l)));
    }
  };
  /** The date changes (typed, picked, or said to the assistant): on a termed document the due date follows from it. */
  const changeDate = (v: string) => {
    setIssueDate(v);
    if (termed && customerId && /^\d{4}-\d{2}-\d{2}$/.test(v)) setDue(dueBy(v, termId, customerId));
  };
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const blankLine = (key: number, section: Line["section"]): Line => ({ key, section, itemId: "", description: "", quantity: "1", unitPrice: "",
    taxRateId: suggestedTax.current ?? startRate(customer), ...(suggestedTax.current !== null ? { taxTyped: true } : {}), accountId: lastAccount.current || firstAccount });
  // A supplier's usual account is where new category lines start (it replaced the first account on the lines there).
  const lastAccount = useRef("");
  // Suggestions from the books (components/assist/FormSuggestions.tsx): asked for when a customer or supplier is chosen,
  // never when the form opens. A tax taken from them is where new lines start too.
  const [suggestFor, setSuggestFor] = useState<string | null>(null);
  const suggestedTax = useRef<string | null>(null);
  const suggesting = SUGGESTING[kind];
  // Checks before saving (components/assist/ThingsToCheck.tsx): asked for only once the person has changed something.
  const checking: CheckedForm | undefined = SUGGESTING[kind];
  const [changed, setChanged] = useState(false);
  /**
   * "Fill like last time": the lines of the contact's last document, as they were, each as a line picked by hand
   * would be: a product's account from the product, a unit only if the product still has it, a tax rate only if this
   * form still offers it (else the line starts where any new line does). Its quantity and price are last time's.
   */
  const fillLike = (last: NonNullable<AssistSuggestions["last"]>) => setLines((ls) => {
    let key = Math.max(0, ...ls.map((l) => l.key));
    const made = last.lines.map((was): Line => {
      const item = was.item_id ? items.find((i) => i.id === was.item_id) : undefined;
      const account = item?.account_id && accounts.some((a) => a.id === item.account_id) ? item.account_id
        : accounts.some((a) => a.id === was.account_id) ? was.account_id : lastAccount.current || firstAccount;
      const tax = was.tax_rate_id === null ? "" : offeredRates.some((r) => r.id === was.tax_rate_id) ? was.tax_rate_id : startRate(customer);
      const unit = item && was.unit_id && (item.units ?? []).some((u) => u.id === was.unit_id) ? was.unit_id : "";
      return { ...blankLine(++key, sectionOf(item?.id ?? null)), itemId: item?.id ?? "", unitId: unit, description: was.description,
        quantity: asTyped(was.quantity), unitPrice: asTyped(was.unit_price), accountId: account, taxRateId: tax, taxTyped: true, auto: false };
    });
    // Each table keeps a line, as it does when its last line is removed.
    const tables = sections ? (["category", "item"] as const) : [undefined];
    const empty = tables.filter((t) => !made.some((l) => l.section === t)).map((t) => blankLine(++key, t));
    return [...made, ...empty];
  });
  const suggestionUses: SuggestionUses = {
    ...(purchase_ ? { account: (id: string) => {
      if (!accounts.some((a) => a.id === id)) return;
      lastAccount.current = id;
      setLines((ls) => ls.map((l) => (!l.itemId && l.section !== "item" ? { ...l, accountId: id } : l)));
    } } : {}),
    ...(!untaxed ? { tax: (id: string | null) => {
      if (id !== null && !offeredRates.some((r) => r.id === id)) return;
      suggestedTax.current = id ?? "";
      setLines((ls) => ls.map((l) => ({ ...l, taxRateId: id ?? "", taxTyped: true })));
    } } : {}),
    ...(termed ? { terms: (id: string) => {
      if (!terms.some((t) => t.id === id)) return;
      setTermId(id);
      if (customerId) setDue(dueBy(issueDate, id, customerId));
    } } : {}),
    ...(classesBy === "transaction" ? { class: (id: string) => { if (formRef.current) apply(formRef.current, [["class_id", id]]); } } : {}),
    ...(locationsBy === "transaction" ? { location: (id: string) => { if (formRef.current) apply(formRef.current, [["location_id", id]]); } } : {}),
    last: fillLike,
  };
  const addLine = (section: Line["section"] = sectionOf(null)) => setLines((ls) => [...ls, blankLine(Math.max(0, ...ls.map((l) => l.key)) + 1, section)]);
  /** A line removed; a table keeps one empty line when its last goes. */
  const removeLine = (key: number) => setLines((ls) => {
    const gone = ls.find((l) => l.key === key);
    const left = ls.filter((l) => l.key !== key);
    return gone && !left.some((l) => l.section === gone.section) ? [...left, blankLine(Math.max(0, ...ls.map((l) => l.key)) + 1, gone.section)] : left.length > 0 ? left : ls;
  });
  /** "Clear all lines" of one table. */
  const clearLines = (section: Line["section"]) => setLines((ls) => [...ls.filter((l) => l.section !== section), blankLine(Math.max(0, ...ls.map((l) => l.key)) + 1, section)]);
  /** 085: a barcode scanned or typed adds its item in that unit (one more if it is already on a line). */
  const [scanned, setScanned] = useState<string | null>(null);
  const scan = (code: string) => {
    const hit = findBarcode(items, code);
    if (!hit) {
      setScanned(code.trim() === "" ? null : `No product or service has barcode ${code.trim()}.`);
      return;
    }
    setScanned(null);
    const item = items.find((i) => i.id === hit.itemId)!;
    const price = priceIn(item, hit.unitId ?? "") ?? "";
    const account = item.account_id && accounts.some((a) => a.id === item.account_id) ? item.account_id : firstAccount || anyAccount;
    setLines((ls) => {
      const same = ls.find((l) => l.itemId === hit.itemId && (l.unitId || "") === (hit.unitId ?? ""));
      if (same) return ls.map((l) => (l.key === same.key ? { ...l, quantity: String(Number(plain(l.quantity) || "0") + 1) } : l));
      const filled = { itemId: item.id, unitId: hit.unitId ?? "", description: item.name, quantity: "1", unitPrice: price, accountId: account, auto: follows(item) };
      const empty = [...ls].reverse().find((l) => l.section === sectionOf(item.id) && !l.itemId && l.description.trim() === "" && l.unitPrice === "");
      if (empty) return ls.map((l) => (l.key === empty.key ? { ...l, ...filled } : l));
      return [...ls, { key: Math.max(0, ...ls.map((l) => l.key)) + 1, taxRateId: startRate(customer), section: sectionOf(item.id), ...filled }];
    });
  };
  const filled = (l: Line) => Boolean(l.itemId || l.description.trim() || l.unitPrice.trim());
  const ordered = sections ? [...lines.filter((l) => l.section === "category"), ...lines.filter((l) => l.section === "item")] : lines;
  // Tax withheld typed as a line goes last: the API takes those out of the lines, and what it refuses names a line by its place.
  const sent = [...ordered.filter((l) => filled(l) && !isWithheldLine(l)), ...ordered.filter((l) => filled(l) && isWithheldLine(l))];
  const linesJson = JSON.stringify(sent.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unitPrice, account_id: l.accountId, tax_rate_id: untaxed ? null : taxOf(l) || null, item_id: l.itemId || null, project_id: l.projectId || null, unit_id: l.unitId || null, service_date: show.service_date ? l.serviceDate || null : null,
    class_id: classesBy === "line" ? l.classId || null : null, location_id: locationsBy === "line" ? l.locationId || null : null, ...(l.sourceLineId ? { source_line_id: l.sourceLineId } : {}),
    ...(l.batchNumber ? { batch_number: l.batchNumber, batch_expires_on: l.batchExpires || null } : {}) })));
  const lineError = (l: Line) => {
    const i = sent.indexOf(l);
    return i >= 0 && Boolean(state?.fields && Object.keys(state.fields).some((k) => k.startsWith(`lines.${i}.`)));
  };
  // Negative lines (lib/lineSigns.ts, the API's LineSigns): refused while typing, with the reason, never only on Save.
  const stockItem = (l: Line) => ["inventory", "bundle"].includes(items.find((i) => i.id === l.itemId)?.type ?? "");
  // 172: a bill's or expense's line on a withholding account pays the authority, or is tax paid in advance, which is
  // never below zero (lib/purchaseAccounts withholdingLineProblem, the API's words).
  const withholdingLine = (l: Line) => {
    if ((kind !== "bill" && kind !== "expense") || l.section !== "category" || !isSignedDecimal(l.quantity) || !isSignedDecimal(l.unitPrice)) return null;
    const a = accounts.find((x) => x.id === l.accountId);
    return a?.type ? withholdingLineProblem({ ...a, type: a.type }, parse(plain(l.quantity)) * parse(plain(l.unitPrice)) < 0n) : null;
  };
  const signOf = (l: Line) => (filled(l) ? lineSignProblem(kind as SignedKind, { quantity: l.quantity, unitPrice: l.unitPrice, stock: stockItem(l) }) ?? withholdingLine(l) : null);
  // A total below zero (an expense's or a cash sale's at zero too), once a line has an amount.
  const totalWrong = totals.lines.some((x) => x.subtotal !== 0n) ? totalProblem(kind as SignedKind, totals.total) : null;
  const signBlocked = Boolean(totalWrong) || Boolean(withheldWork?.wrong) || lines.some((l) => signOf(l) !== null);
  /** What the server said of a withholding line it refused: found by the line's place among the lines sent. */
  const withholdingErrors = (key: number): string[] => {
    const i = withheldWork?.kept.findIndex((w) => w.key === key) ?? -1;
    return i < 0 || !state?.fields ? [] : Object.entries(state.fields).filter(([k]) => k.startsWith(`withholdings.${i}.`)).flatMap(([, said]) => said ?? []);
  };
  /** Under a line's amount: why its sign is refused, what a negative line takes off the totals, or the tax on it. */
  const lineNote = (l: Line, amt: Amounts | null) => {
    const problem = signOf(l);
    const refusal = problem ?? (isWithheldLine(l) && withholdings.length === 0 ? withheldRefusal : null);
    if (refusal) return <span role="alert" data-sign-problem="" className="mt-0.5 block min-w-[180px] whitespace-normal text-[12px] font-semibold text-bad">{refusal}</span>;
    if (isWithheldLine(l)) {
      return (
        <span data-typed-withheld="" className="mt-0.5 block min-w-[180px] whitespace-normal text-[12px] font-normal text-muted">
          Tax withheld: credited to {accountName(l.accountId)}, and the supplier is {kind === "bill" ? "owed" : "paid"} this much less.
        </span>
      );
    }
    const off = amt ? negativeLineNote(amt, taxOf(l) ? rateName(taxOf(l)) : null, inclusive) : null;
    return off ? <span className="mt-0.5 block min-w-[180px] whitespace-normal text-[12px] font-normal text-muted">{off}</span> : taxNote(amt, taxOf(l));
  };
  const accountName = (id: string) => { const a = accounts.find((x) => x.id === id); return a ? `${a.code} ${a.name}` : ""; };
  /** Where an Item details line posts: a stock product to inventory, else the product's (or the line's) account. */
  const postsTo = (l: Line) => (items.find((it) => it.id === l.itemId)?.type === "inventory" ? "Inventory (stock product)" : accountName(l.accountId));
  // A sales form has no account column (the product says where its income goes); Customize brings it back.
  const accountColumn = !sale || Boolean(show.line_account);
  /** The amounts before tax by the account they post to (a stock product on a purchase: inventory), largest first. */
  // Line columns for class, project and location come after the tax (and the account), before the line's amount, each
  // its own column, so a line is one row (labelled fields of a card on a phone, as every cell is).
  // Step 8: with more than one currency in use, the money columns name the document's ("Unit price (USD)").
  const cur = options.currencies.length > 1 ? ` (${currency})` : "";
  /** The class or location chosen beside + Add line (Class for every line…), given to every line of that table. */
  const setAll = (section: Line["section"], change: Partial<Line>) => setLines((ls) => ls.map((l) => (l.section === section ? { ...l, ...change } : l)));
  // What the bar at the bottom shows: the balance due after a deposit, otherwise the total.
  const owing = depositable && isDecimal(deposit) && Number(plain(deposit)) > 0;
  const footerLabel = owing ? "Balance due" : "Total";
  // What Save and new and Save and close do on this form, sent as `intent` (components/entry/SaveButtons.tsx), and
  // said beside the buttons when it is more than posting: only someone who may post an invoice or a bill posts it,
  // anyone else sends it to someone who can (the same flow as on its page).
  const saves: { intent: string; says?: string } = correcting ? { intent: "correct" }
    : onTheSpot ? { intent: "post" }
      : requisition ? { intent: "submit", says: "Saving submits it for approval." }
        : quote ? (kind === "quote" ? { intent: "send", says: "Saving marks it as sent." } : purchase ? { intent: "accept", says: "Saving issues it to the supplier." } : { intent: "accept", says: "Saving confirms it." })
          : (kind === "invoice" || kind === "bill") && options.canApprove === false ? { intent: "submit", says: "Saving sends it for approval." }
            : { intent: "approve" };
  // 180: an invoice's balance is after the tax the customer withholds, as the API keeps what is due.
  const balanceDue = totals.total - withheldNow - (isDecimal(deposit) ? parse(plain(deposit)) : 0n);
  const footerAmount = owing ? balanceDue : totals.total;
  /** What a purchase's category line puts on its account, for the things to check; nothing on a sale or in a foreign currency. */
  const lineDebit = (l: Line): { debit?: string } => {
    if (!purchase_ || foreign || l.section !== "category" || !isDecimal(l.quantity) || !isDecimal(l.unitPrice)) return {};
    const net = lineAmounts({ quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), taxRate: rateOf(taxOf(l)) }, currency, inclusive).subtotal;
    return net > 0n ? { debit: toString(net) } : {};
  };
  const byAccount: [string, string][] = (() => {
    const sums = new Map<string, bigint>();
    for (const l of valid) {
      const name = !sale && l.section === "item" ? postsTo(l) : accountName(l.accountId);
      if (!name) continue;
      const a = lineAmounts({ quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), taxRate: rateOf(taxOf(l)) }, currency, inclusive).subtotal;
      sums.set(name, (sums.get(name) ?? 0n) + a);
    }
    return [...sums.entries()].filter(([, v]) => v !== 0n).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0)).map(([k, v]) => [k, toString(v)]);
  })();
  const tables: { key: string; mode: "sale" | "category" | "item"; title: string; noun: string }[] = sections
    ? [{ key: "category", mode: "category", title: "Category details", noun: "category" },
      ...(itemsShown ? [{ key: "item", mode: "item" as const, title: "Item details", noun: "item" }] : [])]
    : [{ key: "lines", mode: "sale", title: "Line items", noun: "" }];
  // Each is a card that can be minimised (components/entry/LineCard.tsx). Minimised, it says how many of its lines are
  // filled in and what they come to, as its rows show it; with a line to put right it stays open.
  const cardLines = (mode: "sale" | "category" | "item") => lines.filter((l) => mode === "sale" || l.section === mode);
  const cardSays = (mode: "sale" | "category" | "item") => {
    const own = cardLines(mode).filter(filled);
    const sum = own.filter((l) => isSignedDecimal(l.quantity) && isSignedDecimal(l.unitPrice)).reduce((t, l) => {
      const a = lineAmounts({ quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), taxRate: rateOf(taxOf(l)) }, currency, inclusive);
      return t + (inclusive ? a.total : a.subtotal);
    }, 0n);
    return cardSummary(own.length, formatMoney(sum, currency));
  };
  const cardProblem = (mode: "sale" | "category" | "item") => cardLines(mode).some((l) => signOf(l) !== null || lineError(l) || (withheldRefusal !== null && isWithheldLine(l)));
  // The withholding receipt's (or certificate's) number: in the Withholding card, or under the lines when the tax
  // withheld is only typed as one.
  const certificateField = held && withheldWork && withheldWork.amount > 0n ? (
    <div className="min-w-[220px] flex-1 sm:max-w-[320px]">
      <label className="field-label" htmlFor="withholding_certificate">{WITHHELD[held].certificate}</label>
      <input className={`field ${state?.fields?.withholding_certificate ? "!border-bad" : ""}`} id="withholding_certificate" name="withholding_certificate" maxLength={60}
        defaultValue={draft?.withholding_certificate ?? ""} aria-describedby="withholding_certificate-hint" />
      <p id="withholding_certificate-hint" className="mt-1 text-[12px] text-muted">{WITHHELD[held].certificateHint}</p>
    </div>
  ) : null;
  const bad = (name: string) => Boolean(state?.fields?.[name]);

  // Filled in by the assistant (lib/assist/handoff.ts): a new document only, through the form's own handlers, so its
  // prices, tax, terms and accounts follow the rules they follow when typed. What it could not put in is said.
  const assistForm = ASSIST_FORMS[kind];
  const given = useAssistFill(assistForm ?? "invoice", !draft && assistForm !== undefined);
  // Step 12: a bill read from its PDF (lib/assist/billRead.ts) fills the form the same way, from the first step.
  const [readFrom, setReadFrom] = useState<{ fill: Fill; total: string | null; vat: string | null } | null>(null);
  const fill = readFrom?.fill ?? given;
  const { offered } = useAssist();
  const plan = useMemo(() => (fill ? fillPlan(fill) : []), [fill]);
  const [fillAt, setFillAt] = useState(0);
  const [fillNotes, setFillNotes] = useState<string[]>([]);
  const fillKeys = useRef<number[]>([]);
  const readBillIn = (got: Exclude<BillReading, { error: string }>, file: File) => {
    if (!got.fill) return;
    fillKeys.current = [];
    setFillNotes(got.notes);
    setFillAt(0);
    setReadFrom({ fill: got.fill, total: got.total, vat: got.vat });
    const form = formRef.current;
    if (!form) return;
    // The supplier's number as typing would put it (its check for a bill entered twice follows), and the PDF among the
    // files sent once the bill is saved, as choosing it would.
    if (got.number) apply(form, [["reference", got.number]]);
    const picker = form.querySelector<HTMLInputElement>("#new_files");
    try {
      if (!picker) throw new Error("no picker");
      const files = new DataTransfer();
      files.items.add(file);
      picker.files = files.files;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    } catch {
      setFillNotes((n) => [...n, "Attach the PDF under Attachments: it could not be added for you."]);
    }
  };
  useEffect(() => {
    if (!fill || fillAt >= plan.length) return;
    // After the effect, as the form's other reads of kept state are (components/FormDrafts.tsx); never after its cleanup.
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const step = plan[fillAt];
      const note = (text: string) => setFillNotes((n) => (n.includes(text) ? n : [...n, text]));
      const said = fill.said;
      if (step.do === "touch") keptState.touch();
      else if (step.do === "party" && fill.party) {
        const c = contacts.find((x) => x.id === fill.party!.id);
        if (c) chooseContact(c);
        else note(`${fill.party.name} is not among the ${words.parties} this form offers: choose the ${words.who}.`);
      } else if (step.do === "date" && said.date) changeDate(said.date);
      else if (step.do === "due" && said.due) {
        if (termed) setDue(said.due);
        else if (!onTheSpot && formRef.current) apply(formRef.current, [["due_date", said.due]]);
      } else if (step.do === "currency" && said.currency && said.currency !== currency) {
        if (options.currencies.includes(said.currency)) changeCurrency(said.currency);
        else note(`${said.currency} is not one of the company's currencies: the ${words.noun} is in ${currency}.`);
      } else if ("line" in step) {
        const said_ = said.lines?.[step.line];
        if (!said_) { setFillAt(fillAt + 1); return; }
        const chosen = fill.items[step.line];
        const item = chosen ? items.find((it) => it.id === chosen.id) : undefined;
        const section = sections ? (item ? "item" : "category") : sectionOf(null);
        const open = (l: Line) => l.section === section && !filled(l) && !fillKeys.current.includes(l.key);
        const key = fillKeys.current[step.line];
        const line = lines.find((l) => l.key === key);
        if (step.do === "room") {
          if (!lines.some(open)) addLine(section);
        } else if (step.do === "pick") {
          const free = lines.find(open);
          if (free) {
            fillKeys.current[step.line] = free.key;
            const category = fill.categories?.[step.line];
            if (item) pickItem(free.key, item.id);
            else if (category && accounts.some((a) => a.id === category.id)) update(free.key, { accountId: category.id, description: said_.item ?? "" });
            else update(free.key, { description: said_.item ?? "" });
            if (chosen && !item) note(`${chosen.name} is not offered on this form: the line has its words instead.`);
          }
        } else if (step.do === "unit" && line && item && said_.unit && withUnits) {
          const unit = unitFor(said_.unit, item.unit, item.units ?? []);
          if (unit === null) note(`${item.name} is not sold in "${said_.unit}": the line is in ${item.unit}.`);
          else if (unit !== "") pickUnit(line.key, unit);
        } else if (step.do === "amounts" && line) {
          // A category line has an amount and no quantity: the price of one times the quantity, worked out exactly.
          const patch: Partial<Line> = line.section === "category"
            ? (said_.price ? { unitPrice: groupAmount((said_.quantity ? timesFactor(said_.price, said_.quantity) : said_.price) ?? said_.price), quantity: "1", auto: false } : {})
            : { ...(said_.quantity ? { quantity: said_.quantity } : {}), ...(said_.price ? { unitPrice: groupAmount(said_.price), auto: false } : {}) };
          if (Object.keys(patch).length > 0) update(line.key, patch);
        }
      }
      setFillAt(fillAt + 1);
    });
    return () => { live = false; };
    // One step a render, each with the state the step before it left.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill, fillAt, plan]);

  // Only the demo, which cannot add one, stops here; anywhere else the first one is added from the form.
  if (contacts.length === 0 && options.demo) {
    return (
      <Card label={`No ${words.parties} yet`}>
        <p className="text-sm">Add a {words.who} first. <Link href={words.newParty} className="font-bold text-brand">New {words.who}</Link></p>
      </Card>
    );
  }

  return (
    // Submitted by hand, not as a form action: React resets a form after its action, which cleared the chosen
    // customer and the typed fields whenever a save was refused, so the corrected retry was refused again.
    <form ref={formRef} onChangeCapture={() => { if (!changed) setChanged(true); }} onSubmit={(e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      // A line or a total refused for its sign: shown where it is, and nothing is sent (the buttons are off too).
      if (signBlocked) { e.currentTarget.querySelector<HTMLElement>("[data-sign-problem]")?.scrollIntoView({ block: "center" }); return; }
      keptState.sending(true);
      keptFields.sending(true);
      const data = formDataOf(e.currentTarget, (e.nativeEvent as unknown as SubmitEvent).submitter);
      // Files are not sent with the save: they go to the upload route once the document exists (112).
      files.current = data.getAll("new_files").filter((f): f is File => f instanceof File && f.size > 0);
      data.delete("new_files");
      if (files.current.length > 0) data.set("attach_pending", "1");
      confirm.sent(data);
      startTransition(() => action(data));
    }} noValidate className="flex flex-col gap-4">
      {/* A posted document that is reconciled, matched or in closed books: asked on Save if the server still asks. */}
      <ConfirmOnSave confirm={confirm} />
      <AcknowledgedFields kinds={acknowledged} />
      <input type="hidden" name="lines" value={linesJson} />
      {held && withheldWork && <input type="hidden" name="withholdings" value={withholdingsJson(withheldWork, withholdings)} />}
      {adding?.what === "contact" && (
        <AddContact side={words.who} terms={terms} currencies={options.currencies} baseCurrency={options.baseCurrency} country={options.country} onClose={() => setAdding(null)}
          onAdded={(c) => {
            setContacts((cs) => [...cs, c].sort((a, b) => a.name.localeCompare(b.name)));
            chooseContact(c);
            setAdding(null);
          }} />
      )}
      {adding?.what === "item" && (
        <AddItem side={purchase_ ? "purchase" : "sale"} accounts={purchase_ ? accounts.filter((a) => !a.type || mayUse({ ...a, type: a.type }, "cost", options.baseCurrency)) : accounts} above={options.accountsAbove} onClose={() => setAdding(null)}
          stock={options.openingStock} warehouseId={warehouseId}
          account={lines.find((l) => l.key === adding.line)?.accountId || firstAccount}
          onAccountAdded={(a) => setAccounts((as) => withAccount(as, a))}
          onAdded={(item) => {
            setItems((is) => [...is, item].sort((a, b) => a.name.localeCompare(b.name)));
            pickItem(adding.line, item.id, item);
            setAdding(null);
          }} />
      )}
      {(adding?.what === "class" || adding?.what === "location") && (
        <AddDimension kind={adding.what} onClose={() => setAdding(null)}
          onAdded={(d) => {
            if (adding.what === "class") {
              setClasses((cs) => withDimension(cs, d));
              update(adding.line, { classId: d.id });
            } else {
              setLocations((ls) => withDimension(ls, d));
              update(adding.line, { locationId: d.id });
            }
            setAdding(null);
          }} />
      )}
      {adding?.what === "account" && (
        <AddAccount choices={kind === "bill" || kind === "expense" ? BILL_ACCOUNT_CHOICES : purchase_ ? COST_ACCOUNT_CHOICES : SALE_ACCOUNT_CHOICES} onClose={() => setAdding(null)}
          onAdded={(a) => {
            setAccounts((as) => withAccount(as, a));
            update(adding.line, { accountId: a.id });
            setAdding(null);
          }} />
      )}
      {draft && <input type="hidden" name="id" value={draft.id} />}
      {draft?.lock_version && <input type="hidden" name="lock_version" value={String(draft.lock_version)} />}
      {quote && <input type="hidden" name="doc_kind" value={kind} />}
      <div className="flex min-w-0 flex-col gap-4">
        {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
        <DraftNotice at={keptAt} onDiscard={() => { keptState.discard(); keptFields.discard(); setNumberKey((k) => k + 1); }} />
        <AssistNotice fill={fill} notes={fillNotes} />
        {kind === "bill" && !draft && offered && !sending && <ReadBill onRead={readBillIn} />}
        {readFrom?.total && (
          <p role="status" data-assist="bill-total" className={`text-[13px] ${toString(totals.total) === readFrom.total ? "text-muted" : "font-semibold text-bad"}`}>
            The bill&apos;s total is {formatAmount(parse(readFrom.total), currency)}{readFrom.vat ? `, with VAT of ${formatAmount(parse(readFrom.vat), currency)}` : ""}.{" "}
            {toString(totals.total) === readFrom.total ? "This bill's total is the same." : `This bill's total is ${formatAmount(totals.total, currency)}: check the lines and the tax before saving.`}
          </p>
        )}
        {correcting && (
          <Card label="Editing a posted document" className="border-brand/40 bg-brand-tint/40">
            <h2 className="text-[17px] font-bold">Editing a posted {words.noun}</h2>
            <p className="mt-1.5 max-w-[760px] text-[13px] text-muted">
              Change what is wrong and save: the books and every report show the new figures. The {words.noun} keeps its number unless
              you type another, and its history keeps the version before this change with your name, the time and the reason.
            </p>
            <div className="mt-3 max-w-[640px]">
              <label className="field-label" htmlFor="reason">Reason for the change</label>
              <textarea className={`field min-h-[64px] ${bad("reason") ? "!border-bad" : ""}`} id="reason" name="reason" required minLength={3} maxLength={500}
                placeholder={kind === "bill" ? "The supplier corrected the price on their invoice" : kind === "expense" ? "The receipt says 2,500, not 2,000" : kind === "sales_receipt" ? "Three bags were sold, not two" : "Customer returned 40 kg before delivery"}
                aria-invalid={bad("reason") || undefined} />
            </div>
          </Card>
        )}
        {revision && (
          <Card label="What changed">
            <label className="field-label" htmlFor="reason">What changed (kept with the earlier version)</label>
            <LineText className="field max-w-[640px]" id="reason" name="reason" maxLength={500} placeholder={purchase ? "Supplier changed the price" : "Customer asked for 12 bags"} />
          </Card>
        )}
        <Card label={requisition ? "The request" : `${words.party} and terms`}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            {requisition && (
              <>
                <div className="sm:col-span-2">
                  <label className="field-label" htmlFor="reason">What it is for</label>
                  <LineText className={`field ${bad("reason") ? "!border-bad" : ""}`} id="reason" name="reason" required minLength={3} maxLength={500}
                    defaultValue={draft?.purpose ?? ""} placeholder="For the cafe counter" aria-invalid={bad("reason") || undefined} />
                </div>
                <Field name="needed_by" label="Needed by" type="date" defaultValue={draft?.needed_by ?? ""} invalid={bad("needed_by")} />
              </>
            )}
            <div className="sm:col-span-2">
              <label className="field-label" htmlFor="contact_id">{words.party}</label>
              <select className={`field ${bad("contact_id") ? "!border-bad" : ""}`} id="contact_id" name="contact_id" value={customerId}
                required={!["quote", "sales_order", "purchase_order", "purchase_requisition"].includes(kind)}
                onChange={(e) => {
                  if (e.target.value === ADD_NEW) setAdding({ what: "contact" });
                  else chooseContact(contacts.find((x) => x.id === e.target.value));
                }}>
                <option value="">Choose a {words.who}</option>
                {canAdd && <option value={ADD_NEW}>+ Add new</option>}
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {requisition && !customer && <p className="mt-1.5 text-[13px] text-muted">If you know one. Whoever orders it chooses otherwise.</p>}
              {suggesting && (
                <FormSuggestions form={suggesting} contactId={suggestFor && suggestFor === customerId ? suggestFor : null} supplier={purchase_} uses={suggestionUses}
                  now={{ account: lines.find((l) => !l.itemId && l.section !== "item")?.accountId, tax: lines[0] ? lines[0].taxRateId || null : undefined,
                    terms: termId, linesFilled: lines.some(filled) }} />
              )}
              {customer && <p className="mt-1.5 text-[13px] text-muted">{customer.tax_id ? <>TIN <span className="num">{customer.tax_id}</span> · </> : "No TIN · "}Usual terms: {terms.find((t) => t.id === customer.payment_terms_id)?.name ?? `${customer.payment_terms_days} days`}</p>}
              {customer && taxedSale && customer.tax_exempt && (
                <p id="exempt-why" className="mt-1 text-[13px] font-semibold text-muted">
                  Exempt from VAT{customer.tax_exempt_reason ? `: ${customer.tax_exempt_reason}` : ""}.
                  {exemptRate ? " New lines are VAT exempt; change a line's tax to charge VAT on it." : ""}
                </p>
              )}
            </div>
            {sale && kind !== "sales_receipt" && (
              <div>
                <label className="field-label" htmlFor="email_to">Customer email</label>
                <input className={`field ${bad("email_to") ? "!border-bad" : ""}`} id="email_to" name="email_to" type="text" inputMode="email" value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)} placeholder="Separate addresses with a comma" />
                <EmailNotSaved typed={emailTo} saved={customer?.email} name={customer?.name ?? ""} what={words.noun} />
              </div>
            )}
            {sale && kind !== "sales_receipt" && show.email_cc_bcc && (
              <>
                <Field name="email_cc" label="Cc" defaultValue={draft?.email_cc ?? ""} invalid={bad("email_cc")} />
                <Field name="email_bcc" label="Bcc" defaultValue={draft?.email_bcc ?? ""} invalid={bad("email_bcc")} />
              </>
            )}
            {kind !== "expense" && !requisition && <div>
              <label className="field-label" htmlFor="billing_address">{sale ? "Billing address" : "Mailing address"}</label>
              <textarea className={`field min-h-[72px] ${bad("billing_address") ? "!border-bad" : ""}`} id="billing_address" name="billing_address" maxLength={500}
                value={billTo} onChange={(e) => setBillTo(e.target.value)} />
            </div>}
            {sale && show.shipping && (
              <>
                <div>
                  <label className="field-label" htmlFor="shipping_address">Ship to</label>
                  <textarea className={`field min-h-[72px] ${bad("shipping_address") ? "!border-bad" : ""}`} id="shipping_address" name="shipping_address" maxLength={500}
                    value={shipTo} onChange={(e) => setShipTo(e.target.value)} />
                </div>
                <Field name="ship_via" label="Ship via" defaultValue={draft?.ship_via ?? ""} invalid={bad("ship_via")} />
                <Field name="ship_date" label="Shipping date" type="date" defaultValue={draft?.ship_date ?? ""} invalid={bad("ship_date")} />
                <Field name="tracking_number" label="Tracking no." defaultValue={draft?.tracking_number ?? ""} invalid={bad("tracking_number")} />
              </>
            )}
            {kind === "bill" && <BillNumberField supplierId={customerId} billId={draft?.id} defaultValue={draft?.reference ?? ""} invalid={bad("reference")} />}
            {/* The customer's own order number: printed on the document, and carried from a quote or order to its invoice. */}
            {(kind === "invoice" || kind === "quote" || kind === "sales_order") && (
              <Field name="reference" label="Customer's PO number" hint="Their own order number, printed on the document" defaultValue={draft?.reference ?? ""} invalid={bad("reference")} />
            )}
            {/* The supplier's own number for the order (their quotation or confirmation): found by it, never carried to the bill. */}
            {kind === "purchase_order" && (
              <Field name="reference" label="Supplier's reference" hint="Their quotation or order confirmation number" defaultValue={draft?.reference ?? ""} invalid={bad("reference")} />
            )}
            {onTheSpot && (
              <>
                {/* Their number: said while it is typed when another of theirs already carries it (a warning, it still saves). */}
                {kind === "expense"
                  ? <TheirNumberField type="expense" contactId={customerId} exceptId={draft?.id} label="Receipt number" hint="As printed on the receipt" defaultValue={draft?.reference ?? ""} invalid={bad("reference")} />
                  : <TheirNumberField type="sales_receipt" contactId={customerId} exceptId={draft?.id} label="Till slip or transaction number" hint="Optional: the card or wallet transaction" defaultValue={draft?.reference ?? ""} invalid={bad("reference")} />}
                <div>
                  <label className="field-label" htmlFor="paid_from_account_id">{kind === "expense" ? "Paid from" : "Received into"}</label>
                  <select className={`field ${bad("paid_from_account_id") ? "!border-bad" : ""}`} id="paid_from_account_id" name="paid_from_account_id" required
                    key={paidFromPick?.key ?? 0} defaultValue={paidFromPick?.id ?? draft?.paid_from_account_id ?? paidFromList[0]?.id ?? ""}
                    onFocus={(e) => { paidFromBefore.current = e.target.value; }}
                    onChange={(e) => {
                      if (e.target.value !== ADD_NEW) return;
                      e.target.value = paidFromBefore.current;
                      setAddingBank(true);
                    }}>
                    {paidFromList.length === 0 && <option value="">Choose an account</option>}
                    {!options.demo && <option value={ADD_NEW}>+ Add new</option>}
                    <AccountOptions accounts={moneyAccounts} refused={paidFromRefused} transfers={kind === "expense"} all={options.accountsAbove} label={inOther} />
                  </select>
                  <AccountBalanceHint accounts={paidFromList} selectId="paid_from_account_id" amount={toString(totals.total - withheldNow)} currency={currency} direction={kind === "expense" ? "out" : "in"} />
                  {kind === "expense" && <TransferFirst accounts={moneyAccounts} refused={paidFromRefused} base={options.baseCurrency} />}
                </div>
                {/* 173: one of the company's payment methods ("Telebirr business"), sent with the kind it works like. */}
                <PaymentMethodSelect id="payment_method" kindName="payment_method" methods={options.paymentMethods?.data ?? []} canAdd={Boolean(options.paymentMethods?.can.add) && !options.demo}
                  defaultId={draft?.payment_method_id} defaultKind={draft?.payment_method ?? "cash"} invalid={bad("payment_method") || bad("payment_method_id")} />
              </>
            )}
            {/* Our own number: the next in the sequence for the document's date, or the person's own, checked as it is
                typed (Custom transaction numbers; each once). A bill has two: the supplier's (Bill no.) and ours. Posted
                (or sent, or confirmed) it still takes another: the one it had stays in its history. */}
            {!(requisition && revision) && (
              <NumberField key={numberKey} type={kind} label={kind === "bill" ? "Our no." : words.numberLabel} date={requisition ? undefined : issueDate}
                saved={draft?.number ?? ""} suggested={suggested} suggestedFor={today} manual={manual} custom={custom} exceptId={draft?.id}
                locked={requisition && draft ? "A requisition keeps the number it was given." : undefined} invalid={bad("number")}
                what={kind === "bill" ? "Ours, for your records." : undefined} history={revision || correcting} />
            )}
            {!requisition && <div>
              <label className="field-label" htmlFor="issue_date">{({ invoice: "Invoice date", bill: "Bill date", expense: "Payment date", sales_receipt: "Sale date", quote: "Quote date",
                sales_order: "Order date", purchase_order: "Order date" } as Record<string, string>)[kind] ?? "Date"}</label>
              <DateInput className={`field ${bad("issue_date") ? "!border-bad" : ""}`} id="issue_date" name="issue_date" value={issueDate} required onValue={changeDate} />
            </div>}
            {termed && (
              <div>
                <label className="field-label" htmlFor="payment_terms_id">Terms</label>
                <select className={`field ${bad("payment_terms_id") ? "!border-bad" : ""}`} id="payment_terms_id" name="payment_terms_id" value={termId}
                  aria-describedby="payment_terms_hint"
                  onChange={(e) => {
                    setTermId(e.target.value);
                    if (customerId) setDue(dueBy(issueDate, e.target.value, customerId));
                  }}>
                  <option value="">{customer ? (customer.payment_terms_days === 0 ? "Due on receipt" : `Net ${customer.payment_terms_days}`) : "None"}</option>
                  {terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <p id="payment_terms_hint" className="mt-1.5 text-[13px] text-muted">
                  {term ? describeTerm(term) : "Sets the due date"} · <Link href="/settings/sales#terms" className="font-semibold text-primary hover:underline">Terms list</Link>
                </p>
              </div>
            )}
            {termed && (
              <div>
                <label className="field-label" htmlFor="due_date">Due date</label>
                <DateInput className={`field ${bad("due_date") ? "!border-bad" : ""}`} id="due_date" name="due_date" value={due} onValue={(v) => setDue(v)}
                  aria-invalid={bad("due_date") || undefined} />
              </div>
            )}
            {!onTheSpot && !termed && !requisition && (
              <Field key={`${customerId}-${issueDate}`} name="due_date" label={kind === "quote" ? "Expiration date" : kind === "sales_order" ? "Deliver by" : purchase ? "Expected by" : "Due date"} type="date"
                defaultValue={draft?.due_date && customerId === draft.contact.id && issueDate === draft.issue_date ? draft.due_date
                  : kind === "quote" ? addDays(issueDate, 30) : kind === "sales_order" || purchase ? "" : customer ? addDays(issueDate, customer.payment_terms_days) : ""} invalid={bad("due_date")} />
            )}
            <div>
              <label className="field-label" htmlFor="currency">Currency</label>
              <select className="field" id="currency" name="currency" value={currency} required onChange={(e) => changeCurrency(e.target.value)}>
                {options.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {(kind === "invoice" || kind === "sales_receipt" || (quote && !purchase && !requisition)) && (options.people ?? []).length > 0 && (
              <div>
                <label className="field-label" htmlFor="salesperson_id">Salesperson</label>
                <select className={`field ${bad("salesperson_id") ? "!border-bad" : ""}`} id="salesperson_id" name="salesperson_id" defaultValue={draft?.salesperson_id ?? ""}>
                  <option value="">None</option>
                  {(options.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            )}
            {stockLine && !requisition && (
              <div>
                <label className="field-label" htmlFor="warehouse_id">{kind === "bill" || kind === "expense" || purchase ? "Goods arrive in" : "Goods leave from"}</label>
                {/* 151: it starts on the draft's warehouse while that is in use, else on the main one; one archived since is said, not swapped silently. */}
                <select className={`field ${bad("warehouse_id") ? "!border-bad" : ""}`} id="warehouse_id" name="warehouse_id" defaultValue={warehouseId || undefined}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  aria-invalid={bad("warehouse_id") || undefined} aria-describedby="warehouse_id_hint">
                  {(options.warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                <p id="warehouse_id_hint" className={`mt-1.5 text-[13px] ${bad("warehouse_id") ? "text-bad" : "text-muted"}`}>
                  {state?.fields?.warehouse_id?.[0]
                    ?? (warehouseReplaced(options.warehouses ?? [], draft?.warehouse_id) ? "The warehouse saved here is archived: check the one chosen."
                      : (options.warehouses ?? []).length === 0 ? "No warehouse to choose here: the main warehouse is used." : "")}
                </p>
              </div>
            )}
            {foreign && (
              <div>
                <label className="field-label" htmlFor="fx_rate">Exchange rate</label>
                <div className="flex items-center gap-2">
                  <span className="num shrink-0 text-sm">1 {currency} =</span>
                  <input className={`field num text-right ${bad("fx_rate") ? "!border-bad" : ""}`} id="fx_rate" name="fx_rate" inputMode="decimal" data-format="off" autoComplete="off"
                    value={rate} aria-describedby="fx_rate_hint" aria-invalid={bad("fx_rate") || undefined}
                    onChange={(e) => { setRate(e.target.value); setRateTyped(true); reprice(currency, plain(e.target.value.trim())); }} />
                  <span className="num shrink-0 text-sm">{options.baseCurrency}</span>
                </div>
                <p id="fx_rate_hint" className={`mt-1.5 text-[13px] ${!rateTyped && rateFound?.key === rateKey && !rateFound.rate ? "text-bad" : "text-muted"}`}>
                  {rateTyped
                    ? "Your rate for this document. Product prices are converted at it."
                    : rateFound?.key === rateKey && rateFound.rate
                      ? `${rateOrigin(rateFound, (iso) => written(iso))}${isOfficial(rateFound) ? " Type another to use your own." : ""} Product prices in ${options.baseCurrency} are converted at it.`
                      : rateFound?.key === rateKey
                        ? `No ${currency} rate for this date or the week before: enter one, or add it under Currencies.`
                        : `The rate for the date. Product prices in ${options.baseCurrency} are converted at it.`}
                </p>
              </div>
            )}
            <div>
              <label className="field-label" htmlFor="tax_mode">Amounts are</label>
              <select className={`field ${bad("tax_mode") ? "!border-bad" : ""}`} id="tax_mode" name="tax_mode" value={mode} onChange={(e) => setMode(e.target.value as TaxMode)}>
                <option value="exclusive">Exclusive of tax</option>
                <option value="inclusive">Inclusive of tax</option>
                <option value="out_of_scope">Out of scope of tax</option>
              </select>
              {untaxed && <p className="mt-1.5 text-[13px] text-muted">No tax on any line, and left off the VAT return. Zero-rated or exempt sales take their tax rate instead.</p>}
              {noVat && !untaxed && <p className="mt-1.5 text-[13px] text-muted">Not registered for VAT, so no VAT rate is offered. <Link href="/settings/accounting" className="font-semibold text-brand hover:underline">VAT registration</Link></p>}
            </div>
            {customFields.map((f, i) => (
              <div key={f.name}>
                <label className="field-label" htmlFor={`custom_field_${i}`}>{f.name}</label>
                <input className="field" id={`custom_field_${i}`} name={`custom_fields.${f.name}`} maxLength={100} defaultValue={draft?.custom_fields?.[f.name] ?? ""} />
              </div>
            ))}
            {/* Tracking last in the header too: class, then location. */}
            {classesBy === "transaction" && (
              <DimensionSelect id="class_id" name="class_id" kind="class" options={classes} defaultValue={draft?.class_id ?? ""}
                canAdd={canAdd} invalid={bad("class_id")} onAdded={(d) => setClasses((cs) => withDimension(cs, d))} />
            )}
            {locationsBy === "transaction" && (
              <DimensionSelect id="location_id" name="location_id" kind="location" options={locations} defaultValue={draft?.location_id ?? ""}
                canAdd={canAdd} invalid={bad("location_id")} onAdded={(d) => setLocations((ls) => withDimension(ls, d))} />
            )}
          </div>
        </Card>

        {tables.map((t) => (
          <LineCard key={t.key} form={kind} name={t.key} title={t.title} summary={cardSays(t.mode)} problem={cardProblem(t.mode)}>
            <LineTable>
              <table className="tbl tbl-tight line-cards">
                <thead>
                  <tr>
                    {/* The figures, the tax, the tracking and the buttons keep a set width; the product or account
                        and the description share the rest of the window, the description most (28 Dec 2026). With
                        tracking columns the product takes less, so a line still fits on one row on a laptop. */}
                    {show.service_date && <th scope="col" className="w-[10rem]">Service date</th>}
                    {t.mode === "category" && <th scope="col" className={tracked ? "w-[22%]" : "w-[26%]"}>Category</th>}
                    {t.mode !== "category" && itemsShown && <th scope="col" className={tracked ? "w-[18%]" : "w-[22%]"}>Product/service</th>}
                    {t.mode !== "category" && show.sku && itemsShown && <th scope="col" className="w-[7rem]">SKU</th>}
                    <th scope="col">Description</th>
                    {t.mode !== "category" && <th scope="col" className="w-[5.5rem]">Qty</th>}
                    {t.mode !== "category" && withUnits && <th scope="col" className="w-[9rem]">Unit</th>}
                    {t.mode !== "category" && <th scope="col" className="w-[8.5rem]">{t.mode === "item" ? "Rate" : "Unit price"}{cur}</th>}
                    {t.mode === "category" && <th scope="col" className="w-[9.5rem] !text-right">{inclusive ? "Amount (incl. tax)" : "Amount"}{cur}</th>}
                    {!untaxed && <th scope="col" className="w-[11rem]">Tax</th>}
                    {t.mode === "sale" && accountColumn && <th scope="col" className="w-[18%]">{words.account}</th>}
                    {classesBy === "line" && <th scope="col" className="w-[9.5rem]">Class</th>}
                    {projects.length > 0 && <th scope="col" className="w-[9.5rem]">Project</th>}
                    {locationsBy === "line" && <th scope="col" className="w-[9.5rem]">Location</th>}
                    {t.mode !== "category" && <th scope="col" className="w-[9rem] !text-right">{inclusive ? "Amount (incl. tax)" : "Amount"}{cur}</th>}
                    <th scope="col" className="w-12"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.filter((l) => t.mode === "sale" || l.section === t.mode).map((l, i) => {
                    const ok = isSignedDecimal(l.quantity) && isSignedDecimal(l.unitPrice);
                    const amt = ok ? lineAmounts({ quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), taxRate: rateOf(taxOf(l)) }, currency, inclusive) : null;
                    const accountCell = (
                      <td data-label={t.mode === "category" ? "Category" : words.account} className="line-wide">
                        <select aria-label={t.mode === "category" ? "Category" : words.account} className="field min-w-[220px]" value={l.accountId}
                          onChange={(e) => (e.target.value === ADD_NEW ? setAdding({ what: "account", line: l.key }) : update(l.key, { accountId: e.target.value }))}>
                          {l.accountId === "" && <option value="">—</option>}
                          {canAdd && <option value={ADD_NEW}>+ Add new</option>}
                          {purchase_ ? <PurchaseLineOptions accounts={accounts} all={options.accountsAbove} /> : <AccountOptions accounts={accounts} all={options.accountsAbove} />}
                        </select>
                        {t.mode === "category" && <LineBalance account={accounts.find((a) => a.id === l.accountId)} />}
                      </td>
                    );
                    return (
                      <tr key={l.key} className={lineError(l) ? "bg-bad-tint" : undefined}>
                        {show.service_date && (
                          <td data-label="Service date"><DateInput className="field w-[140px]" aria-label="Service date" value={l.serviceDate ?? ""} onValue={(v) => update(l.key, { serviceDate: v })} /></td>
                        )}
                        {t.mode === "category" ? accountCell : (
                          <>
                            {itemsShown && (
                              <td data-label="Product/service" className="line-wide">
                                <select aria-label="Product/service" className="field min-w-[160px]" value={l.itemId}
                                  onChange={(e) => (e.target.value === ADD_NEW ? setAdding({ what: "item", line: l.key }) : pickItem(l.key, e.target.value))}>
                                  <option value="">—</option>
                                  {canAdd && <option value={ADD_NEW}>+ Add new</option>}
                                  {items.map((it) => <option key={it.id} value={it.id}>{it.name}{it.type === "inventory" ? " (stock)" : ""}</option>)}
                                </select>
                              </td>
                            )}
                            {show.sku && itemsShown && <td data-label="SKU" className="num text-[13px] text-muted">{items.find((it) => it.id === l.itemId)?.sku ?? "—"}</td>}
                          </>
                        )}
                        <td data-label="Description" className="line-wide">
                          <LineText aria-label="Description" className="w-full min-w-[160px]" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} />
                          {t.mode === "item" && l.itemId && <span className="mt-1 block text-[12px] text-muted">Posts to {postsTo(l)}</span>}
                          {t.mode === "sale" && !accountColumn && l.itemId && <span className="mt-1 block text-[12px] text-muted">{accountName(l.accountId)}</span>}
                          {onHand[l.itemId] && !requisition && (
                            <OnHandHint on={onHand[l.itemId]} unit={items.find((it) => it.id === l.itemId)?.unit} warehouse={options.warehouses?.find((w) => w.id === warehouseId)?.name ?? ""}
                              need={selling && !l.sourceLineId ? needs[l.itemId] : undefined} />
                          )}
                          {items.find((it) => it.id === l.itemId)?.tracking === "serial" && (
                            // 096: a serialised item lists the serial number of each unit (going out, empty takes the oldest).
                            <input aria-label="Serial numbers" className="field mt-1 text-[13px]" placeholder="Serial numbers, one per unit, by commas"
                              value={l.batchNumber ?? ""} onChange={(e) => update(l.key, { batchNumber: e.target.value })} />
                          )}
                          {(kind === "bill" || kind === "expense") && items.find((it) => it.id === l.itemId)?.tracking === "batch" && (
                            // 074: a tracked item comes in with its batch, and its expiry when it has one.
                            <div className="mt-1 flex gap-1">
                              <input aria-label="Batch" className="field !w-[110px] text-[13px]" placeholder="Batch" value={l.batchNumber ?? ""} onChange={(e) => update(l.key, { batchNumber: e.target.value })} />
                              <DateInput aria-label="Expires on" className="field !w-[150px] text-[13px]" value={l.batchExpires ?? ""} onValue={(v) => update(l.key, { batchExpires: v })} />
                            </div>
                          )}
                        </td>
                        {t.mode === "category" ? (
                          <td data-label="Amount" className="text-right"><input aria-label="Amount" inputMode="decimal" className="field num w-[120px] text-right" value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: e.target.value, quantity: "1", auto: false })} />{lineNote(l, amt)}</td>
                        ) : (
                          <>
                            <td data-label="Qty"><input aria-label="Quantity" inputMode="decimal" className="field num w-[72px] text-right" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} /></td>
                            {withUnits && (() => {
                              const item = items.find((it) => it.id === l.itemId);
                              const units = item?.units ?? [];
                              // A line made from an order line stays in that line's unit (072): no choice then.
                              return (
                                <td data-label="Unit">
                                  {item && units.length > 0 && !l.sourceLineId ? (
                                    <select aria-label="Unit" className="field min-w-[120px]" value={l.unitId ?? ""} onChange={(e) => pickUnit(l.key, e.target.value)}>
                                      <option value="">{item.unit}</option>
                                      {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({Number(u.factor)} {item.unit})</option>)}
                                    </select>
                                  ) : <span className="text-[13px] text-muted">{(l.unitId && units.find((u) => u.id === l.unitId)?.name) || draft?.lines.find((d) => d.unit_id === l.unitId && l.unitId)?.unit_name || item?.unit || ""}</span>}
                                </td>
                              );
                            })()}
                            <td data-label={`${t.mode === "item" ? "Rate" : "Unit price"}${cur}`}><input aria-label={t.mode === "item" ? "Rate" : "Unit price"} inputMode="decimal" className="field num w-[110px] text-right" value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: e.target.value, auto: false })} /></td>
                          </>
                        )}
                        {!untaxed && (
                          <td data-label="Tax">
                            <select aria-label="Tax" className="field min-w-[136px]" value={taxOf(l)} disabled={taxFree(l) || undefined} onChange={(e) => update(l.key, { taxRateId: e.target.value, taxTyped: true })}
                              aria-describedby={exemptRate && l.taxRateId === exemptRate ? "exempt-why" : undefined}>
                              <option value="">No tax</option>
                              {offeredRates.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                            </select>
                            {exemptRate && l.taxRateId === exemptRate && <span className="mt-1 block text-[12px] text-muted">Customer exempt</span>}
                            {taxFree(l) && <span className="mt-1 block text-[12px] text-muted">Not a purchase: no tax</span>}
                          </td>
                        )}
                        {t.mode === "sale" && accountColumn && accountCell}
                        {/* Tracking (class, project, location): columns of the line, so a line is one row (28 Dec 2026). */}
                        {classesBy === "line" && (
                          <td data-label="Class">
                            <select aria-label="Class" className="field min-w-[8.5rem]" value={l.classId ?? ""}
                              onChange={(e) => (e.target.value === ADD_NEW ? setAdding({ what: "class", line: l.key }) : update(l.key, { classId: e.target.value }))}>
                              <option value="">—</option>
                              {canAdd && <option value={ADD_NEW}>+ Add new</option>}
                              {classes.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
                            </select>
                          </td>
                        )}
                        {projects.length > 0 && (
                          <td data-label="Project">
                            <select aria-label="Project" className="field min-w-[8.5rem]" value={l.projectId ?? ""} onChange={(e) => update(l.key, { projectId: e.target.value })}>
                              <option value="">—</option>
                              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
                            </select>
                          </td>
                        )}
                        {locationsBy === "line" && (
                          <td data-label="Location">
                            <select aria-label="Location" className="field min-w-[8.5rem]" value={l.locationId ?? ""}
                              onChange={(e) => (e.target.value === ADD_NEW ? setAdding({ what: "location", line: l.key }) : update(l.key, { locationId: e.target.value }))}>
                              <option value="">—</option>
                              {canAdd && <option value={ADD_NEW}>+ Add new</option>}
                              {locations.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
                            </select>
                          </td>
                        )}
                        {t.mode !== "category" && <td data-label={`Amount${cur}`} className="num text-right font-semibold">{amt ? <>{formatAmount(inclusive ? amt.total : amt.subtotal, currency)}{lineNote(l, amt)}</> : <><span className="text-muted">—</span>{lineNote(l, null)}</>}</td>}
                        <td className="line-remove !pl-0"><button type="button" className="btn !px-3" aria-label={`Remove ${t.noun} line ${i + 1}`} onClick={() => removeLine(l.key)}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </LineTable>
            <div className="flex flex-wrap items-center gap-2 px-3 pb-2 pt-3">
              <button type="button" data-assist="add-line" className="btn" onClick={() => addLine(t.mode === "sale" ? undefined : t.mode)}>+ Add line</button>
              {/* 179: tax withheld is a line of its own, in the Withholding card under these. */}
              {held && <button type="button" data-assist="add-withholding" className="btn" disabled={withholdings.length >= MAX_LINES} onClick={addWithholding}>+ Add withholding</button>}
              {t.mode !== "sale" && <button type="button" className="btn" onClick={() => clearLines(t.mode as Line["section"])}>Clear all lines</button>}
              {/* The same class or location on every line at once. */}
              {classesBy === "line" && (
                <select aria-label={`Set the class for all ${t.noun || ""} lines`.replace("  ", " ")} className="field !w-auto max-w-full text-[13px]" value=""
                  onChange={(e) => e.target.value && setAll(t.mode === "sale" ? undefined : t.mode, { classId: e.target.value })}>
                  <option value="">Class for every line…</option>
                  {classes.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
                </select>
              )}
              {locationsBy === "line" && (
                <select aria-label={`Set the location for all ${t.noun || ""} lines`.replace("  ", " ")} className="field !w-auto max-w-full text-[13px]" value=""
                  onChange={(e) => e.target.value && setAll(t.mode === "sale" ? undefined : t.mode, { locationId: e.target.value })}>
                  <option value="">Location for every line…</option>
                  {locations.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
                </select>
              )}
            </div>
            {t.mode === "category" && typedLines.length > 0 && withholdings.length === 0 && certificateField && <div className="flex px-3 pb-2">{certificateField}</div>}
          </LineCard>
        ))}

        {/* 179: the tax withheld, a line for each tax: taken off what is paid or received, the total as it is. */}
        {held && withheldWork && withholdings.length > 0 && (
          <LineCard form={kind} name="withholding" title="Withholding" summary={cardSummary(withheldWork.kept.filter((w) => !w.typed).length,
            formatMoney(withheldWork.kept.reduce((t, w) => (w.typed || w.problem !== null ? t : t + w.amount), 0n), currency))}
            problem={withheldWork.wrong || bad("withholding") || withholdings.some((l) => withholdingErrors(l.key).length > 0)}>
            <p className="px-3 pb-2 text-[13px] text-muted">
              {WITHHELD[held].label}. {WITHHELD[held].says} The total stays as it is.
            </p>
            <LineTable>
              <table className="tbl tbl-tight line-cards" data-withholding-lines="">
                <thead>
                  <tr>
                    <th scope="col">Withholding tax</th>
                    <th scope="col" className="w-[12rem] !text-right">On (before tax){cur}</th>
                    <th scope="col" className="w-[6rem] !text-right">Rate</th>
                    <th scope="col" className="w-[12rem] !text-right">Tax withheld{cur}</th>
                    <th scope="col" className="w-12"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {withholdings.map((l, i) => {
                    const w = withheldWork.lines[i];
                    const shown = (typed: string | null, worked: bigint | null) => typed ?? (worked !== null && worked > 0n ? groupAmount(toString(worked)) : "");
                    const alert = (at: "base" | "amount") => (w.problem && w.at === at
                      ? <span role="alert" data-sign-problem="" className="mt-0.5 block whitespace-normal text-left text-[12px] font-semibold text-bad">{w.problem}</span> : null);
                    const refused = withholdingErrors(l.key);
                    return (
                      <tr key={l.key} className={refused.length > 0 ? "bg-bad-tint" : undefined}>
                        <td data-label="Withholding tax" className="line-wide">
                          {withholdingTaxes.length > 0 ? (
                            <select aria-label={`Withholding tax of line ${i + 1}`} className="field min-w-[220px]" value={l.taxRateId}
                              onChange={(e) => updateWithholding(l.key, { taxRateId: e.target.value })}>
                              {withholdingTaxes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                              <option value="">Another rate: type the amount</option>
                            </select>
                          ) : <span className="block py-2">Tax withheld</span>}
                        </td>
                        <td data-label={`On (before tax)${cur}`}>
                          <input className={`field num text-right ${w.at === "base" ? "!border-bad" : ""}`} inputMode="decimal" autoComplete="off" aria-label={`What withholding line ${i + 1} is worked out on`}
                            value={shown(l.base, w.base)} placeholder={w.taxRateId === null ? "Not needed" : "0.00"} aria-invalid={w.at === "base" || undefined}
                            onChange={(e) => updateWithholding(l.key, { base: e.target.value })}
                            onBlur={(e) => { if (e.target.value.trim() === "") updateWithholding(l.key, { base: null }); }} />
                          {alert("base")}
                        </td>
                        <td data-label="Rate" className="num text-right">{w.rate !== null ? percentOf(w.rate) : w.base !== null && w.amount > 0n ? `${withholdingRate(w.amount, w.base)}%` : <span className="text-muted">—</span>}</td>
                        <td data-label={`Tax withheld${cur}`} className="text-right">
                          <input className={`field num text-right ${w.at === "amount" ? "!border-bad" : ""}`} inputMode="decimal" autoComplete="off" aria-label={`Tax withheld on line ${i + 1}`}
                            value={shown(l.amount, w.usual)} placeholder="0.00" aria-invalid={w.at === "amount" || undefined}
                            onChange={(e) => updateWithholding(l.key, { amount: e.target.value })}
                            onBlur={(e) => { if (e.target.value.trim() === "") updateWithholding(l.key, { amount: null }); }} />
                          {/* Another amount typed than the rate gives (the certificate's): the rate's own is one click back. */}
                          {w.problem === null && l.amount !== null && w.usual !== null && w.usual > 0n && w.amount !== w.usual && (
                            <span className="mt-0.5 block whitespace-normal text-[12px] text-muted">
                              {percentOf(w.rate)} is {formatAmount(w.usual, currency)}.{" "}
                              <button type="button" className="font-semibold text-primary hover:underline" onClick={() => updateWithholding(l.key, { amount: null })}>Use it</button>
                            </span>
                          )}
                          {alert("amount")}
                          {w.problem === null && refused.map((said) => <span key={said} role="alert" className="mt-0.5 block whitespace-normal text-left text-[12px] font-semibold text-bad">{said}</span>)}
                        </td>
                        <td className="line-remove !pl-0"><button type="button" className="btn !px-3" aria-label={`Remove withholding line ${i + 1}`} onClick={() => setWithholdings((ls) => ls.filter((x) => x.key !== l.key))}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </LineTable>
            {/* The whole of it refused (not less than the total, an exempt supplier): as typed, or as the server said. */}
            {withheldRefusal && (
              <p role="alert" {...(withheldWrong ? { "data-sign-problem": "" } : {})} className="mx-3 mt-2 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{withheldRefusal}</p>
            )}
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2 px-3 pb-2 pt-3">
              <button type="button" className="btn" disabled={withholdings.length >= MAX_LINES} onClick={addWithholding}>+ Add withholding</button>
              {certificateField}
            </div>
          </LineCard>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
        <div className="flex min-w-0 flex-col gap-4">
        {items.some((i) => i.barcode || (i.units ?? []).some((u) => u.barcode)) && (
          <Card label="Scan">
            <div>
              <label className="field-label" htmlFor="scan">Scan or type a barcode</label>
              <input className="field num w-[220px]" id="scan" inputMode="numeric" autoComplete="off"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scan(e.currentTarget.value); e.currentTarget.value = ""; } }} />
              {scanned && <p role="alert" className="mt-1 text-[13px] text-bad">{scanned}</p>}
            </div>
          </Card>
        )}
        <Card label="Notes">
          <label className="field-label" htmlFor="notes">{sale && kind !== "sales_receipt" ? `Message on ${words.noun}` : words.notes}</label>
          <textarea className="field min-h-[72px]" id="notes" name="notes" maxLength={2000} defaultValue={draft?.notes ?? ""} />
          {sale && show.message_on_statement && (
            <>
              <label className="field-label mt-3" htmlFor="message_on_statement">Message on statement</label>
              <textarea className="field min-h-[56px]" id="message_on_statement" name="message_on_statement" maxLength={500} defaultValue={draft?.message_on_statement ?? ""}
                aria-describedby="message_on_statement_hint" />
              <p id="message_on_statement_hint" className="mt-1.5 text-[13px] text-muted">What the customer&apos;s statement says for this {words.noun}.</p>
            </>
          )}
          {tags.length > 0 && (
            <fieldset className="mt-3">
              <legend className="field-label">Tags</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {tags.map((t) => <label key={t.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="tag_ids" value={t.id} className="size-4" />{t.name}</label>)}
              </div>
            </fieldset>
          )}
          {attachable && show.attachments !== false && !sending && (
            <div className="mt-3" data-assist="attachments">
              <label className="field-label" htmlFor="new_files">Attachments</label>
              <FilePicker id="new_files" name="new_files" multiple accept={ATTACH_ACCEPT} hint={`${ATTACH_HINT} Sent once the ${words.noun} is saved.`} />
            </div>
          )}
          {/* A draft, or a posted one being edited, is already there to keep files: each goes as it is chosen. */}
          {draft && fileKind && attachments && show.attachments !== false && (
            <div className="mt-3">
              <div className="field-label">Attachments</div>
              <AttachFiles kind={fileKind} documentId={draft.id} files={attachments.files} canAdd={attachments.canAdd} refresh={false} inputId="form-files" />
            </div>
          )}
          {sending && (
            <div className="mt-3">
              <p role="status" className="text-[13px] font-semibold text-muted">Saved. Sending the files…</p>
              {uploads.length > 0 && (
                <ul className="mt-2 grid gap-1.5" aria-label="Files being sent">
                  {uploads.map((u) => <FileChip key={u.key} name={u.name} size={u.progress === 1 ? `${fileSize(u.size)} · sent` : fileSize(u.size)} picture={u.picture} problem={u.problem} progress={u.problem || u.progress === 1 ? null : u.progress} />)}
                </ul>
              )}
            </div>
          )}
        </Card>
        {quote ? (
          <Card label="What happens next">
            <h2 className="text-[15px] font-bold">{kind === "quote" ? "A quote posts nothing" : requisition ? "A requisition posts nothing" : "An order posts nothing"}</h2>
            <p className="mt-1.5 text-[13px] text-muted">
              {manual ? "The number is the one you type. " : `It is numbered when it is saved: the next in the sequence, or your own. `}
              {requisition
                ? "Save a draft to finish later, or submit it: someone who approves bills approves or rejects it, and an approved one becomes a purchase order to the supplier, each line as you asked."
                : kind === "quote"
                ? "Send it to the customer. When they accept, turn it into a sales order or an invoice. Unanswered after its date, it expires."
                : purchase
                  ? "Issue it to the supplier, and turn it into a bill as their invoices come in, in as many bills as it takes."
                  : "Confirm it, and turn it into an invoice when the goods or the work are delivered."}
            </p>
          </Card>
        ) : (
          <Card label="Posting preview" className="!p-0">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <span>
                  <span className="block text-[15px] font-bold">{correcting ? "The books after this change" : "What this posts to the books"}</span>
                  <span className="block text-[13px] text-muted">{correcting ? "The entry as it will read once saved." : onTheSpot ? "Recorded and posted at once." : "Nothing posts until it is approved."}</span>
                </span>
                <span className="shrink-0 text-[13px] font-semibold text-primary"><span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span></span>
              </summary>
              <div className="border-t border-line px-5 pb-4 pt-3">
                <dl className="num text-[13px]">
                  {words.posting.map(([label, amount]) => {
                    // 172: the money account takes what moved; the tax withheld goes to its own account beside it.
                    const control = held !== null && withheldNow > 0n && amount === "total";
                    const value = control ? totals.total - withheldNow : totals[amount];
                    return (
                      <Fragment key={label}>
                        <div className="flex justify-between gap-3 py-1"><dt>{label}</dt><dd className="text-right">{formatAmount(value, currency)}{inBased(value)}</dd></div>
                        {control && held && (
                          <div className="flex justify-between gap-3 py-1"><dt>{WITHHELD[held].posting}</dt><dd className="text-right">{formatAmount(withheldNow, currency)}{inBased(withheldNow)}</dd></div>
                        )}
                      </Fragment>
                    );
                  })}
                </dl>
                {byAccount.length > 0 && (
                  <>
                    <h3 className="mt-3 text-[13px] font-semibold text-muted">{sale ? "Income by account" : "Cost by account"}</h3>
                    <dl className="num mt-1 text-[13px]">
                      {byAccount.map(([name, amount]) => (
                        <div key={name} className="flex justify-between gap-3 py-0.5"><dt className="font-sans">{name}</dt><dd className="text-right">{formatAmount(amount, currency)}</dd></div>
                      ))}
                    </dl>
                  </>
                )}
                <p className="mt-3 text-[13px] text-muted">
                  {kind === "bill" ? "The Bill no. is the supplier's; Our no. is the next in the sequence, or your own."
                    : kind === "expense" && correcting ? "The expense keeps its number unless you type another."
                    : kind === "sales_receipt" && correcting ? "The cash sale keeps its number unless you type another."
                    : manual ? "The number is the one you type." : `The ${words.noun} is numbered when it is saved: the next in the sequence, or your own.`}{" "}
                  {kind === "invoice"
                    ? "Where e-invoicing applies, posting also queues it for the tax authority."
                    : kind === "sales_receipt" && correcting
                      ? "Its goods go back and leave again at the quantities saved. Where e-invoicing applies, it is sent again with the new figures."
                    : kind === "sales_receipt"
                      ? "Posted, it records money already in, and stock products leave at their cost. A draft posts nothing until it is posted."
                      : `VAT is reclaimable only when the company is VAT-registered; otherwise it is part of the cost.${kind === "expense" && !correcting ? " A draft posts nothing until it is posted." : ""}`}
                </p>
              </div>
            </details>
          </Card>
        )}
        </div>
        <Card className="order-first lg:order-none" label="Totals">
            {/* The same rows as the saved page (components/DocumentTotals): what this says before Save, the page says after. */}
            <DocumentTotals figures={{
              currency, inclusive, outOfScope: untaxed, subtotal: totals.subtotal, discount: totals.discount, taxes: byRate, tax: totals.tax, total: totals.total,
              inBase: foreign ? { currency: options.baseCurrency, total: inBase(totals.total), balance: depositable ? inBase(balanceDue) : null } : undefined,
              balance: depositable ? { label: "Balance due", amount: balanceDue } : null,
              withheld: held && withheldWork && !withheldWrong ? withheldRows(held, withheldWork.kept.filter((w) => w.problem === null), totals.total) : null,
            }}
              withheldNote={held ? (
                <>
                  {/* What the country's rule says of this supplier or sale, and the line it would add. */}
                  {withheldHint && (
                    <div className="pb-1 text-[12px] text-muted">
                      <dt className="sr-only">About the tax withheld</dt>
                      <dd id="withholding-hint">
                        {withheldHint}{" "}
                        {offerUsual && (
                          <button type="button" data-use-withholding="" className="font-semibold text-primary hover:underline" onClick={useUsual}>
                            {withheldWork && withheldWork.kept.length > 0 ? "Use" : "Add withholding of"} {formatAmount(usualWithheld, currency)}
                          </button>
                        )}
                      </dd>
                    </div>
                  )}
                </>
              ) : undefined}
              discountControl={discountable ? (
                <>
                  <label htmlFor="discount_type" className="sr-only">Discount as</label>
                  <select className="field !w-auto !py-1 text-[13px]" id="discount_type" name="discount_type" value={discountType} onChange={(e) => setDiscountType(e.target.value as "percent" | "amount")}>
                    <option value="percent">Discount percent</option>
                    <option value="amount">Discount value</option>
                  </select>
                  <label htmlFor="discount_value" className="sr-only">Discount</label>
                  <input className={`field num !w-[90px] !py-1 text-right ${bad("discount_value") ? "!border-bad" : ""}`} id="discount_value" name="discount_value" inputMode="decimal"
                    data-format={discountType === "percent" ? "off" : undefined}
                    value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} placeholder={discountType === "percent" ? "%" : "0.00"} />
                </>
              ) : undefined}
              discountNote={totals.discount > 0n && someBelowZero
                ? `On the lines above zero, ${formatAmount(discountBase, currency)}: a line below zero takes no discount.` : undefined}
              depositControl={depositable ? (
                <>
                  <div className="mt-2 flex items-center justify-between gap-2 py-1.5">
                    <dt><label htmlFor="deposit_amount">Deposit</label></dt>
                    <dd><input className={`field num !w-[120px] !py-1 text-right ${bad("deposit_amount") ? "!border-bad" : ""}`} id="deposit_amount" name="deposit_amount" inputMode="decimal"
                      value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0.00" /></dd>
                  </div>
                  {deposit.trim() !== "" && Number(plain(deposit)) > 0 && (
                    <div className="py-1.5">
                      <label className="field-label" htmlFor="deposit_account_id">Deposit received into</label>
                      <select className={`field ${bad("deposit_account_id") ? "!border-bad" : ""}`} id="deposit_account_id" name="deposit_account_id" defaultValue={draft?.deposit_account_id ?? ""}>
                        <option value="">Choose an account</option>
                        <AccountOptions accounts={moneyAccounts} refused={depositRefused} all={options.accountsAbove} label={inOther} />
                      </select>
                    </div>
                  )}
                </>
              ) : undefined}>
              {totalWrong && <p role="alert" data-sign-problem="" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{totalWrong}</p>}
            </DocumentTotals>
        </Card>
        </div>
      </div>

      {checking && (
        <ThingsToCheck form={checking} values={changed && customerId && /^\d{4}-\d{2}-\d{2}$/.test(issueDate) ? {
          contact_id: customerId, date: issueDate, total: toString(totals.total), currency, fx_rate: foreign && rateOk ? plain(rate.trim()) : null,
          document_id: draft?.id ?? null,
          // A bill's or expense's category line says its amount before tax, so a line on an accrual can be checked
          // against what is owed on it (the API's settlement_line check). Only in the company's own currency.
          // Tax withheld typed as a line is no line of the bill once saved: it pays nothing off and is not checked as one.
          lines: sent.filter((l) => !isWithheldLine(l)).map((l) => ({ account_id: l.accountId || null, tax_rate_id: untaxed ? null : taxOf(l) || null, item_id: l.itemId || null, ...lineDebit(l) })),
        } : null} />
      )}
      {/* The save bar, fixed to the foot of the window (components/entry): the total, then the buttons (Close on a phone). */}
      <EntryBar info={<p><span className="text-muted">{footerLabel}</span>{" "}<strong className="num text-[18px]">{formatMoney(footerAmount, currency)}</strong></p>}>
        {options.demo ? (
            <p className="text-sm text-muted">Saving is not available in the demo.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {revision && !correcting ? (
                <button type="submit" name="intent" value="draft" data-entry-main="" className="btn btn-primary" disabled={pending || signBlocked}>{pending ? "Saving…" : "Save the revision"}</button>
              ) : (
                // Save draft, Save and new, Save and close, as on every entry form; a posted one being edited has
                // Save and close alone. An expense or a cash sale needs the account the money moved through, a draft too.
                <SaveButtons intent={saves.intent} says={saves.says} pending={pending} disabled={signBlocked || (onTheSpot && moneyAccounts.length === 0)}
                  draft={correcting ? false : "checked"} andNew={!correcting} />
              )}
            </div>
          )}
      </EntryBar>
      {addingBank && (
        <AddBankAccount currency={currency} onClose={() => setAddingBank(false)}
          onAdded={(b) => {
            setAddedBanks((l) => withBank(l, moneyLine(b)));
            setPaidFromPick((p) => ({ key: (p?.key ?? 0) + 1, id: b.id }));
            setAddingBank(false);
          }} />
      )}
    </form>
  );
}

/**
 * The supplier's bill number (Bill no.): required, and used once per supplier (118). Checked as it is
 * typed; when the supplier already has a bill with it, the number to use instead ("1234-2") is one click away. Kept
 * uncontrolled, so the browser's saved draft (useFormDraft) can put it back; saving checks again on the server.
 */
function BillNumberField({ supplierId, billId, defaultValue, invalid }: { supplierId: string; billId?: string; defaultValue: string; invalid?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(defaultValue);
  const [answer, setAnswer] = useState<{ key: string; message: string; suggestion: string } | null>(null);
  const key = `${supplierId}|${typed.trim().toLowerCase()}`;
  useEffect(() => {
    const reference = typed.trim();
    if (!supplierId || reference === "") return;
    let gone = false;
    const timer = setTimeout(async () => {
      const check = await checkBillNumber(supplierId, reference, billId);
      if (gone) return;
      setAnswer(check && !check.free && check.suggestion ? { key, message: check.message ?? "", suggestion: check.suggestion } : null);
    }, 400);
    return () => { gone = true; clearTimeout(timer); };
  }, [supplierId, typed, billId, key]);
  const clash = answer?.key === key ? answer : null;
  const use = (n: string) => {
    if (input.current) { input.current.value = n; input.current.focus(); }
    setTyped(n);
  };
  const flagged = invalid || clash !== null;

  return (
    <div>
      <label className="field-label" htmlFor="reference">Bill no.</label>
      <input ref={input} className={`field ${flagged ? "!border-bad" : ""}`} id="reference" name="reference" defaultValue={defaultValue} required maxLength={60}
        aria-invalid={flagged || undefined} aria-describedby="reference-hint"
        onInput={(e) => setTyped(e.currentTarget.value)} onBlur={(e) => setTyped(e.currentTarget.value)} />
      {clash ? (
        <div id="reference-hint" role="alert" className="mt-1.5 text-[13px] text-bad">
          <p>{clash.message}</p>
          <button type="button" className="btn mt-1.5" onClick={() => use(clash.suggestion)}>Use {clash.suggestion}</button>
        </div>
      ) : (
        <p id="reference-hint" className="mt-1.5 text-[13px] text-muted">The supplier&apos;s invoice number, as printed on it. Each is entered once per supplier.</p>
      )}
    </div>
  );
}

function Field({ name, label, type = "text", defaultValue = "", invalid, hint }: { name: string; label: string; type?: string; defaultValue?: string; invalid?: boolean; hint?: string }) {
  return (
    <div>
      <label className="field-label" htmlFor={name}>{label}</label>
      {type === "date" ? <DateInput className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} defaultValue={defaultValue} aria-invalid={invalid || undefined} aria-describedby={hint ? `${name}-hint` : undefined} /> : (
        <input className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} type={type} defaultValue={defaultValue} aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${name}-hint` : undefined} />)}
      {hint && <p id={`${name}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

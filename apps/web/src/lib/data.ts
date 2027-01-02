import "server-only";
import { customerOption, purchaseItemOption, saleItemOption, supplierOption, type AccountOption } from "@/lib/options";
import { ancestorsOf, ancestorsOfLists, type AccountLine } from "./accountTree";
import { isMoneyAccount, payingAccounts } from "./payingAccounts";
import { mayUse, type PurchaseUse } from "./purchaseAccounts";
import type { DocumentHistory } from "./history";
import { cache } from "react";
import { warehouseChoices } from "./warehouses";
import type { OpeningStockChoices } from "./openingStock";
import type { DimChoice } from "./dims";
import { parse, toBase, toString } from "./decimal";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { headers } from "next/headers";
import { ApiError, isDemoMode, ledgerly, type Account, type BankRule, type RecurringInvoice, type CashForecast, type Kpis, type ArAgeing, type BankAccount, type BankRegister, type StatementLines, type FiscalYear, type RevaluationPreview, type RevaluationRun, type CloseChecklist, type GeneralLedger, type PnlColumnsBy, type ProfitAndLossColumns, type JournalReport, type TrialBalanceRow, type JournalRequest, type RecurringJournal, type ReviewQueue, type TaxWorksheet, type TaxReturn, type TaxCalendar, type TaxRate, type BalanceSheet, type AuditLog, type ProfitByDimension, type DocumentAnalysis, type CashFlowStatement, type ChangesInEquity, type FinancialHealth, type Project, type ProjectDetail, type TimeEntry, type FixedAssetRegister, type FixedAssetDetail, type AdjustedTrialBalance, type JournalDetail, type JournalRow, type ChartAccount, type ChartRules, type CashCount, type ChequeRegister, type Reconciliation, type Reconciliations, type BinCard, type Item, type StockOnHand, type Warehouse, type Bill, type Expense, type WithholdingAdvice, type BillDetail, type Supplier, type Company, type CompanySettings, type Currencies, type Customer, type CustomerStatement, type DemoOptions, type Dimension, type Invoice, type InvoiceDetail, type QuoteDetail, type BackOrders, type PurchaseOrderDetail, type PurchaseOrderSummary, type GoodsReceipt, type GoodsReceiptSummary, type UnbilledGoods, type SalesReceipt, type DeliveryNote, type DeliveryNoteSummary, type UninvoicedGoods, type QuoteKind, type LandedCosts, type TaxDepreciationYear, type PostDatedCheques, type Attachment, type AttachmentKind, type QuoteSummary, type Numbering, type ContactStatements, type StatementsQuery, type PaymentTerm, type PaymentMethodList, type TaxMode, type FormContent, type Address, type OpeningBalances, type PaymentReceived, type ProfitAndLoss } from "./api";
import { paged, type ListQuery, type Paged } from "./lists";
import { refusalOf } from "./tax";
import { keptInBase } from "./moneyPair";
import type { FilterChoices, ListAgreement, MoveOffer, PayablesReceivablesCheck, RealizedGains, UnrealizedGains, TransactionReportData, BankPaymentFile, Bin, LeaseDetail, LeaseRegister, Tag, TagKind, TagReport, TransactionTags, DonorReport, IndustryTemplates, StandardChart, DirectCashFlow, FinancialNotes, ItemAssembly, ExpenseClaim, ExpenseClaimList, PurchaseRequisition, RequisitionList, RequisitionOptions, InvoiceWriteOffs, LateInterestPreview, PriceList, PriceListDetail, ScheduledPayments, ScheduledPaymentDetail, Budget, BudgetSummary, BudgetVsActuals, FiscalYearOption, DraftKind, TransactionDraft, TransactionDraftDetail, Insight, Collections } from "./api";
import { demoCompany, demoCompanySettings, demoCurrencies, demoCustomers, demoDimensions, demoTaxRates, demoNumbering, demoPaymentTerms, demoInvoices, demoProfitAndLoss } from "./demo";
import { getSession } from "./session";
import { AT_ONCE, healthOfError, limited, type CompanyHealth } from "./practice";
import { api } from "./api";
import type { PartyOpenItems } from "./applications";
import { nameOpenFromDocuments, nameOpenFromItems, type NameOpen } from "./depositNames";
import { openAmounts, otherCurrencies, type OtherCurrency } from "./payments";
import type { IssueGroup, IssueReport, IssueReportList, IssueStatusSummary } from "./issues";
import { DEFAULT_DATE_PREFS, formatDate, formatDateTime, pickDateFormat, todayIn, type DatePrefs } from "@/lib/dates";
import type { AsOfPreset, PeriodContext, RangePreset } from "./periods";
import { apiDates, pickAsOf, pickRange, type PickedAsOf, type PickedRange } from "./periodParams";
import { sortSessions, type SignedInSession } from "./sessions";
import type { Subscription } from "./subscription";

/**
 * Server-side data access. In demo mode returns sample data; otherwise calls the API with the session's
 * token and selected company (HttpOnly cookies set by the sign-in flow, src/app/(auth)/actions.ts).
 *
 * connection() first: whether this is demo mode is decided per request, so one built image can run either
 * way. Callers render inside a <Suspense> boundary (src/app/(app)/layout.tsx).
 */
/**
 * Lookups that several parts of one page make (the company menu, the user menu, the printed header, the subscription
 * notice, the report period, the page itself): asked of the API once per request, not once per part. React's cache()
 * lasts for one server request, so a change shows on the next page. The overview alone asked for the company list
 * three times and the settings twice.
 */
const companiesOf = cache((token: string) => ledgerly.companies(token));
const settingsOf = cache((token: string, companyId: string) => ledgerly.companySettings({ token, companyId }));
const fiscalYearsOf = cache((token: string, companyId: string) => ledgerly.fiscalYears({ token, companyId }));
const subscriptionOf = cache((token: string, companyId: string) => ledgerly.subscription({ token, companyId }));

/**
 * The lists every form and many pages read (accounts, currencies, taxes, names, items ...): asked of the API once per
 * page, however many parts of it need them. A form asked for the accounts twice and a detail page for the dimensions
 * twice, each an API call of its own (speed, 21 Dec 2026). Like the lookups above, this lasts one server request: a
 * change shows on the next page, and nothing is kept between people, companies or requests.
 */
const lookup = <T,>(get: (ctx: { token: string; companyId: string }) => Promise<T>) => {
  const once = cache((token: string, companyId: string) => get({ token, companyId }));
  return (ctx: { token: string; companyId: string }) => once(ctx.token, ctx.companyId);
};
const shared = {
  accounts: lookup((c) => ledgerly.accounts(c)),
  currencies: lookup((c) => ledgerly.currencies(c)),
  dimensions: lookup((c) => ledgerly.dimensions(c)),
  taxRates: lookup((c) => ledgerly.taxRates(c)),
  numbering: lookup((c) => ledgerly.numbering(c)),
  warehouses: lookup((c) => ledgerly.warehouses(c)),
  paymentTerms: lookup((c) => ledgerly.paymentTerms(c)),
  paymentMethods: lookup((c) => ledgerly.paymentMethods(c)),
  people: lookup((c) => ledgerly.people(c)),
  tags: lookup((c) => ledgerly.tags(c)),
  items: lookup((c) => ledgerly.items({}, c)),
  customers: lookup((c) => ledgerly.customers({}, c)),
  suppliers: lookup((c) => ledgerly.suppliers({}, c)),
};

/** The API's answer for an owner or admin who has not set up an authenticator app yet (SECURITY.md S2). */
export function isMfaEnrolment(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && (error.body as { type?: string } | null)?.type === "MfaEnrolmentRequired";
}

/**
 * Sends the person to another page, never to the one being shown: the address of a page request is passed on by
 * src/proxy.ts. A page whose own data sent it back to itself reloaded without end (a new owner on Sign-in security,
 * 30 Nov 2026, seen as a flickering page); now it fails once, with a reference, and the error page offers a way out.
 */
async function go(to: string): Promise<never> {
  const here = (await headers()).get(PATH_HEADER);
  if (here !== null && here === to.split("?")[0]) throw new Error(`This page sends to itself (${to})`);
  redirect(to);
}
const PATH_HEADER = "x-evenbooks-path";

/**
 * Calls the API for the chosen company and turns its refusals into the right page: sign-in, choosing a company,
 * the authenticator set-up, or "not in your role". `frame` is for what the app's frame shows around every page
 * (date format, notices): it never sends anyone to the security page or "not in your role", which are pages in
 * that same frame; the refusal comes back as an error for the caller to fall back on.
 */
async function withApi<T>(call: (ctx: { token: string; companyId: string }) => Promise<T>, { frame = false }: { frame?: boolean } = {}): Promise<T> {
  const { token, companyId } = await getSession();
  if (!token) return go("/sign-in");
  // No company chosen (its cookie expired or was cleared): pick one again, never company setup (app/company/resume).
  if (!companyId) return go("/company/resume");
  try {
    return await call({ token, companyId });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return go("/sign-in?reason=ended"); // token expired, idle or signed out elsewhere
    // No usable company: not chosen, or not a member (any more). Another of the person's companies is chosen, or
    // company setup if they have none (app/company/resume).
    if (error instanceof ApiError && (error.status === 400 || (error.status === 403 && (error.body as { type?: string } | null)?.type === "NotAMember"))) {
      return go("/company/resume");
    }
    if (frame) throw error;
    // Owners and admins work in a company only with an authenticator app set up (SECURITY.md S2).
    if (isMfaEnrolment(error)) return go("/security");
    // A member whose role does not include this page.
    if (error instanceof ApiError && error.status === 403) return go("/no-access");
    throw error;
  }
}

/** Which of the company's rules asks this person for an authenticator app (AuthenticatorPolicy in the API). */
export type MfaRule = "owners_admins" | "everyone";

/**
 * Whether the chosen company is waiting for this person to set up an authenticator app (an owner or admin without
 * one), and under which rule, so the page can say why: null when it is not. The same request as the frame's date
 * settings, so it costs nothing extra.
 */
export async function getMfaRequired(): Promise<MfaRule | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    await withApi((ctx) => settingsOf(ctx.token, ctx.companyId), { frame: true });
    return null;
  } catch (error) {
    // The default rule when an older API does not name it.
    if (isMfaEnrolment(error)) return ((error as ApiError).body as { policy?: string } | null)?.policy === "everyone" ? "everyone" : "owners_admins";
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/**
 * Whether the signed-in person has an authenticator app set up. `demo` also for a shared demo account (demo sign-in):
 * its password, authenticator and sessions belong to every visitor, and the API refuses to change them.
 */
export async function getSecurityStatus(): Promise<{ mfaEnabled: boolean; demo: boolean; requiredBy: string[] }> {
  await connection();
  if (isDemoMode()) return { mfaEnabled: false, demo: true, requiredBy: [] };
  const { demo } = await getSession();
  const { user, authenticator_required_by } = await withApi(({ token }) => ledgerly.me(token));
  // The companies where it must stay on (their choice in Settings); while there are any it cannot be turned off.
  return { mfaEnabled: user.mfa_enabled, demo: Boolean(demo), requiredBy: authenticator_required_by ?? [] };
}

/**
 * The devices the signed-in person is signed in on, this one first. Null in demo mode and for the shared demo
 * accounts, whose sessions belong to every visitor.
 */
export async function getDeviceSessions(): Promise<SignedInSession[] | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(({ token }) => ledgerly.sessions(token).then((r) => sortSessions(r.data)).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 403 && (error.body as { type?: string } | null)?.type === "DemoAccount") return null;
    throw error;
  }));
}

/** The profile and fiscal settings of the company being worked in. In the demo nothing can be changed. */
export async function getCompanySettings(): Promise<CompanySettings & { demo: boolean }> {
  await connection();
  if (isDemoMode()) return { ...demoCompanySettings, demo: true };
  return { ...(await withApi((ctx) => settingsOf(ctx.token, ctx.companyId))), demo: false };
}

export async function getCurrencies(): Promise<Currencies> {
  await connection();
  if (isDemoMode()) return demoCurrencies;
  return withApi((ctx) => shared.currencies(ctx));
}

/** Entries of the books, newest first, 50 a page. */
export async function getJournal(q: { from?: string; to?: string; source?: string; search?: string; page?: string; versions?: string }): Promise<{ data: JournalRow[]; page: number; more: boolean; can: { create: boolean }; demo: boolean }> {
  await connection();
  if (isDemoMode()) return { data: [], page: 1, more: false, can: { create: false }, demo: true };
  return { ...(await withApi((ctx) => ledgerly.journal(q, ctx))), demo: false };
}

/** Manual journals waiting for approval (or decided, when asked). */
export async function getJournalRequests(status = "pending"): Promise<{ data: JournalRequest[]; pending: number }> {
  await connection();
  if (isDemoMode()) return { data: [], pending: 0 };
  return withApi((ctx) => ledgerly.journalRequests(status, ctx));
}

/** Module 9c: the fixed asset register, and what the next depreciation run would post; null in the demo or for a role that does not see it. */
export async function getFixedAssets(periodEnd?: string): Promise<{ register: FixedAssetRegister; preview: { period_end: string; lines: { asset_id: string; code: string; name: string; amount: string }[]; total: string } | null } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi(async (ctx) => {
      const register = await ledgerly.fixedAssets(ctx);
      const preview = await ledgerly.depreciationPreview(periodEnd ?? register.next_period_end, ctx).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 422) return null;
        throw error;
      });
      return { register, preview };
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

export async function getFixedAsset(id: string): Promise<FixedAssetDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.fixedAsset(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
    throw error;
  }
}

/** The accounts and locations an asset form offers. */
export async function getAssetOptions(): Promise<{ assetAccounts: Account[]; depreciationAccounts: Account[]; expenseAccounts: Account[]; above: AccountLine[]; locations: Dimension[] } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const [accounts, dimensions, currencies] = await Promise.all([shared.accounts(ctx), shared.dimensions(ctx), shared.currencies(ctx)]);
    // 137: an asset is kept at its cost in the company's currency, so are its accounts.
    const active = accounts.data.filter((a) => a.is_active && keptInBase(a, currencies.base_currency));
    const lists = {
      assetAccounts: active.filter((a) => a.type === "asset" && a.subtype === "fixed_asset"),
      depreciationAccounts: active.filter((a) => a.type === "asset" && a.subtype === "contra_asset" && a.system_key !== "doubtful_debts_allowance"),
      expenseAccounts: active.filter((a) => a.type === "expense"),
    };
    return { ...lists, above: ancestorsOfLists(Object.values(lists), accounts.data), locations: dimensions.data.filter((d) => d.kind === "location" && d.is_active) };
  });
}

/** Module 9a: the projects with their profit; null in the demo or for a role that does not see projects. */
export async function getProjects(): Promise<{ data: Project[]; can: { manage: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.projects(ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

/** Hours: one's own, or everyone's for whoever manages projects; null in the demo or for a role that logs no time. */
export async function getTimeEntries(q: { project_id?: string; from?: string; to?: string }): Promise<{ data: TimeEntry[]; can: { manage: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.timeEntries(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 422)) return null;
    throw error;
  }
}

/** An account in a form's list, with the account it sits under so the list shows it there (lib/accountTree.ts). */
/** Step 9: an account's balance, when the API gave it (a role that may see the books or the bank). */
const balanceOf = (a: Account): Pick<AccountLine, "balance" | "balance_currency" | "money"> =>
  a.balance === undefined ? {} : { balance: a.balance, balance_currency: a.balance_currency, money: ["bank", "cash", "mobile_money"].includes(a.subtype ?? "") };
const accountLine = (a: Account): AccountLine => ({ id: a.id, code: a.code, name: a.name, parent_id: a.parent_id ?? null, ...balanceOf(a) });

/** Active projects to issue stock to, and the cost accounts to charge it to; null in the demo or without the projects. */
export async function getIssueOptions(): Promise<{ projects: { id: string; code: string; name: string }[]; costAccounts: AccountLine[]; above: AccountLine[] } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi(async (ctx) => {
      const [dimensions, accounts] = await Promise.all([shared.dimensions(ctx), shared.accounts(ctx)]);
      const costAccounts = accounts.data.filter((a) => a.is_active && a.type === "expense").map(accountLine);
      return {
        projects: dimensions.data.filter((d) => d.kind === "project" && d.is_active).map((d) => ({ id: d.id, code: d.code, name: d.name })),
        costAccounts, above: ancestorsOf(costAccounts, accounts.data),
      };
    });
  } catch {
    return null;
  }
}

/** Active projects to log hours against, and income accounts to bill them to. */
export async function getTimeOptions(): Promise<{ projects: { id: string; code: string; name: string }[]; incomeAccounts: AccountLine[]; above: AccountLine[] } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const [dimensions, accounts] = await Promise.all([shared.dimensions(ctx), shared.accounts(ctx)]);
    const incomeAccounts = accounts.data.filter((a) => a.type === "income" && a.is_active).map(accountLine);
    return {
      projects: dimensions.data.filter((d) => d.kind === "project" && d.is_active).map((d) => ({ id: d.id, code: d.code, name: d.name })),
      incomeAccounts, above: ancestorsOf(incomeAccounts, accounts.data),
    };
  });
}

export async function getProject(id: string, q: { from?: string; to?: string }): Promise<ProjectDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.project(id, q, ctx));
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 422].includes(error.status)) return null;
    throw error;
  }
}

/**
 * Module 7: a tax worksheet and the filed returns; null in the demo, or for a role that does not see tax. A worksheet
 * the API refuses (a period over a year, a turnover tax the company does not have) comes back as its reason, and the
 * field it is about.
 */
export async function getTaxCentre(q: { kind?: string; from?: string; to?: string }): Promise<{ sheet: TaxWorksheet; returns: TaxReturn[]; calendar: TaxCalendar } | { refused: string; field: string | null } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi(async (ctx) => {
      const [sheet, returns, calendar] = await Promise.all([ledgerly.taxWorksheet(q, ctx), ledgerly.taxReturns(ctx), ledgerly.taxCalendar(ctx)]);
      return { sheet, returns: returns.data, calendar };
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return refusalOf(error.body);
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

/**
 * The names of the company's tax codes, for a saved document's totals ("VAT 15% on 1,000.00", components/DocumentTotals).
 * Never in the way: without them the totals show one Tax row.
 */
export async function getTaxRateNames(): Promise<{ id: string; name: string }[] | null> {
  await connection();
  if (isDemoMode()) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return (await shared.taxRates({ token, companyId })).data.map((r) => ({ id: r.id, name: r.name }));
  } catch {
    return null;
  }
}

/** Tax › Tax rates: the company's rates, newest version first, and whether this person may add one (tax.manage). */
export async function getTaxRates(): Promise<{ rates: TaxRate[]; can: { manage: boolean; reverse_charge: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const r = await shared.taxRates(ctx);
    return { rates: r.data, can: { manage: r.can?.manage ?? false, reverse_charge: r.can?.reverse_charge ?? false } };
  });
}

export async function getTaxReturn(id: string): Promise<TaxReturn | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.taxReturn(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

/** The review queue of unusual entries for a period; null in the demo. */
export async function getReviewQueue(q: { from?: string; to?: string; reviewed?: string }): Promise<ReviewQueue | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.reviewQueue(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return null;
    throw error;
  }
}

export async function getRecurringJournals(): Promise<{ data: RecurringJournal[]; due: number; can: { create: boolean }; demo: boolean }> {
  await connection();
  if (isDemoMode()) return { data: [], due: 0, can: { create: false }, demo: true };
  return { ...(await withApi((ctx) => ledgerly.recurringJournals(ctx))), demo: false };
}

export async function getRecurringJournal(id: string): Promise<RecurringJournal | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.recurringJournal(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getJournalRequest(id: string): Promise<JournalRequest | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.journalRequest(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** The journal number to suggest for a new journal (the one after the last), or null in the demo or when it cannot be read. */
export async function getNextJournalReference(): Promise<string | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return (await withApi((ctx) => ledgerly.journalReference({}, ctx))).next;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

export async function getJournalEntry(id: string): Promise<JournalDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.journalEntry(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/**
 * A document's figures in the company's currency: whether it is in another currency, the company's currency, and its
 * total as booked (the receivable or payable line of its entry, which is the first; else the total at its rate), with
 * its entry for the Transaction journal when the member may see the books.
 */
export async function getDocumentBooks(doc: { currency: string; fx_rate: string; total: string; journal_entry_id?: string | null }): Promise<{
  foreign: boolean; baseCurrency: string; baseTotal: string | null; journal: { entry: JournalDetail; baseCurrency: string } | null;
}> {
  const journal = await getDocumentJournal(doc.journal_entry_id);
  const baseCurrency = journal?.baseCurrency ?? (await getCurrencies()).base_currency;
  const foreign = doc.currency !== baseCurrency;
  const control = journal?.entry.lines.find((l) => l.line_no === 1);
  const booked = control ? (control.debit !== "0.00" ? control.debit : control.credit) : null;
  const atRate = foreign ? toBase(parse(doc.total), doc.fx_rate) : null;
  return { foreign, baseCurrency, journal, baseTotal: foreign ? booked ?? (atRate === null ? null : toString(atRate)) : null };
}

/**
 * A posted document's own entry, for its "Transaction journal" (More → Transaction journal), with the
 * company's currency. Null in the demo, without the right to see the books (accounting.view), or when there is none.
 */
export async function getDocumentJournal(entryId: string | null | undefined): Promise<{ entry: JournalDetail; baseCurrency: string } | null> {
  await connection();
  if (!entryId || isDemoMode()) return null;
  try {
    const [entry, currencies] = await withApi((ctx) => Promise.all([ledgerly.journalEntry(entryId, ctx), shared.currencies(ctx)]));
    return { entry, baseCurrency: currencies.base_currency };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

/** What the manual journal form needs: the accounts it may use, the active dimensions, and the company's currency. */
export async function getJournalOptions(): Promise<{ accounts: Account[]; dimensions: Dimension[]; baseCurrency: string; currencies: string[];
  names: { id: string; name: string; customer?: boolean; supplier?: boolean }[]; taxRates: TaxRate[] } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const [accounts, dimensions, currencies, customers, suppliers, rates] = await Promise.all([shared.accounts(ctx), shared.dimensions(ctx), shared.currencies(ctx),
      shared.customers(ctx).catch(() => ({ data: [] as { id: string; name: string; is_active?: boolean }[] })),
      shared.suppliers(ctx).catch(() => ({ data: [] as { id: string; name: string; is_active?: boolean }[] })),
      // Step 12: the Tax column. Withholding is recorded on payments, never on a journal.
      shared.taxRates(ctx).catch(() => ({ data: [] as TaxRate[] }))]);
    // The Name column: every active customer and supplier once (a company can be both), by name, with which it is: a
    // line on Accounts receivable names a customer, one on Accounts payable a supplier.
    const names = new Map<string, { name: string; customer?: boolean; supplier?: boolean }>();
    for (const c of customers.data) if (c.is_active !== false) names.set(c.id, { name: c.name, customer: true });
    for (const s of suppliers.data) if (s.is_active !== false) names.set(s.id, { ...names.get(s.id), name: s.name, supplier: true });
    return {
      accounts: accounts.data, dimensions: dimensions.data.filter((d) => d.is_active), baseCurrency: currencies.base_currency,
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled && c.currency !== currencies.base_currency).map((c) => c.currency)],
      names: [...names].map(([id, n]) => ({ id, ...n })).sort((a, b) => a.name.localeCompare(b.name)),
      taxRates: rates.data.filter((r) => r.kind !== "withholding" && !r.reverse_charge),   // 164: accounted for from the bill
    };
  });
}

/** The chart of accounts with balances (archived accounts too, when asked). */
export async function getChart(archived = false): Promise<{ data: ChartAccount[]; kinds: Record<string, string[]>; chart_start?: "own" | "standard"; can: { manage: boolean; pays_bills?: boolean; banking?: boolean; revalue?: boolean; journals?: boolean }; demo: boolean } & ChartRules> {
  await connection();
  if (isDemoMode()) return { data: [], kinds: {}, can: { manage: false }, demo: true };
  return { ...(await withApi((ctx) => ledgerly.chart(archived, ctx))), demo: false };
}

/**
 * What moving a sub-account's balance onto accounts receivable or payable would do, with the customers or suppliers to
 * choose from. null when the account is not one this moves (or in the demo); "forbidden" for a role that writes no journals.
 */
export async function getMoveOffer(id: string): Promise<{ offer: MoveOffer; people: { id: string; name: string }[]; today: string } | "forbidden" | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi(async (ctx) => {
      const offer = await ledgerly.moveOffer(id, ctx);
      const [people, settings] = await Promise.all([
        offer.side === "payable" ? shared.suppliers(ctx) : shared.customers(ctx),
        getCompanyDay(),
      ]);
      return { offer, people: people.data.map((p) => ({ id: p.id, name: p.name })), today: settings.today };
    });
  } catch (error) {
    // 422: the account is there but has nothing to move, so there is no such page for it either.
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    if (error instanceof ApiError && error.status === 403) return "forbidden";
    throw error;
  }
}

/** The standard chart and what it would add, for a company that began with its own. null in the demo. */
export async function getStandardChart(): Promise<StandardChart | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.standardChart(ctx));
}

/** Module 1: the industry templates and what each would add to the chart. null in the demo, which has no chart to change. */
export async function getIndustryTemplates(): Promise<IndustryTemplates | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.industryTemplates(ctx));
}

/** The opening balances and the accounts they can be entered on. null in the demo, which has no ledger to change. */
export async function getOpeningBalances(): Promise<{
  opening: OpeningBalances; accounts: Account[]; customers: { id: string; name: string }[]; suppliers: { id: string; name: string }[]; currencies: string[];
} | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const [opening, accounts, customers, suppliers, currencies] = await Promise.all([
      ledgerly.openingBalances(ctx), shared.accounts(ctx), shared.customers(ctx), shared.suppliers(ctx), shared.currencies(ctx),
    ]);
    return {
      opening, accounts: accounts.data,
      customers: customers.data.map((c) => ({ id: c.id, name: c.name })),
      suppliers: suppliers.data.map((s) => ({ id: s.id, name: s.name })),
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)],
    };
  });
}

/** Step 8: the company's classes and locations for naming each line on a read-only page; none for a role that may not list them. */
export async function getLineDimensions(): Promise<Dimension[]> {
  try {
    return await getDimensions();
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return [];
    throw error;
  }
}

export async function getDimensions(): Promise<Dimension[]> {
  await connection();
  if (isDemoMode()) return demoDimensions;
  return (await withApi((ctx) => shared.dimensions(ctx))).data;
}

/** Numbering of the document types in use so far (invoices, credit notes, bills, expenses). */
/** The Terms list (109): the active terms for the forms, or every term (turned-off ones too) for Settings. */
export async function getPaymentTerms(all = false): Promise<PaymentTerm[]> {
  await connection();
  if (isDemoMode()) return demoPaymentTerms;
  return (await withApi((ctx) => ledgerly.paymentTerms(ctx, all))).data;
}

/**
 * 173: the company's payment methods, every one (switched off too, so a row made with one still reads by its name), and
 * whether this member adds one from a form or renames and switches off in Settings. Without them (the demo, or a role
 * that cannot read the list) the forms offer the six kinds as before.
 */
export async function getPaymentMethods(): Promise<PaymentMethodList> {
  await connection();
  const none: PaymentMethodList = { data: [], can: { add: false, manage: false } };
  if (isDemoMode()) return none;
  try {
    return await withApi((ctx) => shared.paymentMethods(ctx), { frame: true });
  } catch (error) {
    if (error instanceof ApiError) return none;
    throw error;
  }
}

export async function getNumbering(): Promise<Numbering[]> {
  await connection();
  const types = ["invoice", "credit_note", "sales_receipt", "quote", "sales_order", "bill", "vendor_credit", "purchase_order", "expense"];
  if (isDemoMode()) return demoNumbering;
  return (await withApi((ctx) => shared.numbering(ctx))).data.filter((n) => types.includes(n.doc_type));
}

export async function getCustomers(q: { search?: string; archived?: boolean }): Promise<{ data: Customer[]; can: { create: boolean; edit: boolean }; demo: boolean; agreement?: ListAgreement | null }> {
  await connection();
  if (isDemoMode()) {
    const s = q.search?.toLowerCase();
    return { data: demoCustomers.filter((c) => !s || c.name.toLowerCase().includes(s)), can: { create: false, edit: false }, demo: true };
  }
  const result = await withApi((ctx) => ledgerly.customers({ search: q.search || undefined, include_archived: q.archived ? "1" : undefined }, ctx));
  return { ...result, demo: false };
}

/** One customer, or null when it is not one of this company's customers. */
export async function getCustomer(id: string): Promise<(Customer & { demo: boolean }) | null> {
  await connection();
  if (isDemoMode()) {
    const c = demoCustomers.find((d) => d.id === id);
    return c ? { ...c, recent_invoices: [], can: { create: false, edit: false }, demo: true } : null;
  }
  try {
    return { ...(await withApi((ctx) => ledgerly.customer(id, ctx))), demo: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export interface InvoiceOptions {
  /** The customers for an invoice, the suppliers for a bill. */
  customers: { id: string; name: string; tax_id: string | null; currency: string | null; payment_terms_days: number; payment_terms_id?: string | null; default_account_id?: string | null; price_list_id?: string | null;
    /** 112: what a new document is filled from: their email, billing (or mailing) and delivery addresses. */
    email?: string | null; address?: Address | null; delivery_address?: Address | null;
    /** A customer exempt from VAT, and why: their new lines start on the VAT exempt rate. */
    tax_exempt?: boolean; tax_exempt_reason?: string | null }[];
  /** 112: the company's tags in use, to tag a new invoice, bill or expense with. */
  tags?: { id: string; name: string }[];
  /** 109: the Terms list (active terms) and the company's calendar, so the form sets the due date. */
  terms?: PaymentTerm[];
  calendar?: "gregorian" | "ethiopian";
  /** 110: the company's default Amounts are for a new document. */
  amountsAre?: TaxMode;
  /** 111: what the form shows (Customize), and the active classes and locations to choose from. */
  formContent?: FormContent;
  classes?: { id: string; code: string; name: string }[];
  locations?: { id: string; code: string; name: string }[];
  /** 080: the active price lists, each in its currency, with a price per item it lists. */
  priceLists?: { id: string; currency: string; prices: Record<string, string> }[];
  accounts: AccountOption[];
  /** The main accounts above those of accounts and moneyAccounts that the lists leave out: headings in the lists. */
  accountsAbove?: AccountLine[];
  taxRates: { id: string; code: string; name: string; rate: string; kind?: string }[];
  /** 120: false when the company is not registered for VAT: its sales offer no VAT rate. */
  vatRegistered?: boolean;
  /** False when the member may not approve (post) invoices (or bills, on the bill form): it is saved and sent for approval instead. */
  canApprove?: boolean;
  currencies: string[];
  baseCurrency: string;
  /** The company's country (ISO code): a contact added on the form is from there until another is picked. */
  country?: string;
  /** Manual numbering: the number is typed from the invoice book. */
  manualNumbers: boolean;
  /** Each kind's numbering: the next number in the sequence, and whether a person may type their own (108). */
  numbers?: Numbering[];
  /** For an expense: the bank, cash and wallet accounts it can be paid from. */
  moneyAccounts?: (AccountLine & { currency: string | null })[];
  /** 172: on a cash sale, and (180) on an invoice, what a customer usually withholds (the country pack's rule), suggested with the totals. */
  withholding?: WithholdingAdvice | null;
  /** 179: on an expense and a cash sale, and (180) on a bill and an invoice, the company's withholding taxes in force: what a withholding line names. */
  withholdingTaxes?: { id: string; code: string; name: string; rate: string }[];
  /** 173: on an expense and a cash sale, the company's payment methods (none: the six kinds) and whether one may be added. */
  paymentMethods?: PaymentMethodList;
  /** Items to pick on a line, and the warehouses stock lines use. */
  items?: { id: string; name: string; type: string; unit: string; price: string | null; account_id: string | null; sku?: string | null; units?: { id: string; name: string; factor: string; barcode?: string | null }[]; tracking?: string; barcode?: string | null }[];
  warehouses?: { id: string; name: string; main?: boolean }[];
  /** On a sales form: what a stock product added on a line asks for what is on hand with, for a person who may record stock. */
  openingStock?: OpeningStockChoices;
  /** Active projects a line can be tagged with (job costing). */
  projects?: { id: string; code: string; name: string }[];
  /** The company's active members, for the salesperson on an invoice. */
  people?: { id: string; name: string }[];
  demo: boolean;
}

/** The company's tags in use (112); none for a role that cannot read them. */
const activeTags = async (ctx: { token: string; companyId: string }) =>
  shared.tags(ctx).then((r) => r.data.filter((t) => t.is_active).map((t) => ({ id: t.id, name: t.name })), (error) => {
    if (error instanceof ApiError && error.status === 403) return [];
    throw error;
  });

/** Active projects, classes and locations, for tagging documents and their lines. */
const activeDimensions = async (ctx: { token: string; companyId: string }) => {
  const all = (await shared.dimensions(ctx)).data.filter((d) => d.is_active);
  const of = (kind: string) => all.filter((d) => d.kind === kind).map((d) => ({ id: d.id, code: d.code, name: d.name }));
  return { projects: of("project"), classes: of("class"), locations: of("location") };
};

/** What the new-invoice screen offers: active customers, income accounts, sales tax rates in force, currencies. */
/** What the invoice form offers; a quote or sales order uses the same, with its own numbering mode. */
export async function getInvoiceOptions(numberedAs: "invoice" | "quote" | "sales_order" = "invoice"): Promise<InvoiceOptions> {
  await connection();
  if (isDemoMode()) {
    return {
      customers: demoCustomers.map((c) => ({ id: c.id, name: c.name, tax_id: c.tax_id, currency: c.currency, payment_terms_days: c.payment_terms_days })),
      accounts: [{ id: "sales", code: "4000", name: "Sales", parent_id: null }],
      taxRates: demoTaxRates,
      currencies: ["ETB", "USD"],
      baseCurrency: "ETB",
      manualNumbers: false,
      terms: demoPaymentTerms,
      calendar: demoCompanySettings.calendar,
      demo: true,
    };
  }
  return withApi(async (ctx) => {
    // Every call at once: one round, not five (speed, 21 Dec 2026).
    const [day, customers, accounts, rates, currencies, numbering, items, warehouses, people, terms, tags, priceLists, dimensions, country, withholding] = await Promise.all([
      getCompanyDay(), shared.customers(ctx), shared.accounts(ctx), shared.taxRates(ctx), shared.currencies(ctx), shared.numbering(ctx),
      shared.items(ctx), shared.warehouses(ctx), shared.people(ctx), shared.paymentTerms(ctx), activeTags(ctx),
      ledgerly.priceListPrices(ctx).then((r) => r.data, (error) => {
        if (error instanceof ApiError && error.status === 403) return [];
        throw error;
      }),
      activeDimensions(ctx), getCompanyCountry(),
      // 180: what a customer usually withholds (the country's rule), for the invoice's suggestion; none for a quote or an
      // order, which carry no withholding, or for a role that may not record invoices.
      numberedAs === "invoice" ? ledgerly.invoiceWithholdingAdvice(ctx).catch(() => null) : Promise.resolve(null),
    ]);
    const { today, calendar, amountsAre, formContent, vatRegistered, canApproveInvoices, canAdjustStock } = day;
    const income = accounts.data.filter((a) => a.type === "income" && a.is_active).map(accountLine);
    const money = accounts.data.filter((a) => a.is_active && ["bank", "cash", "mobile_money"].includes(a.subtype ?? ""))
      .map((a) => ({ ...accountLine(a), currency: a.currency }));
    return {
      people: people.data,
      terms: terms.data,
      calendar,
      amountsAre,
      formContent,
      tags,
      customers: customers.data.map(customerOption),
      priceLists,
      accounts: income,
      // 113: where a deposit is received.
      moneyAccounts: money,
      accountsAbove: ancestorsOfLists([income, money], accounts.data),
      taxRates: rates.data   // 164: a reverse-charge rate is for purchases only
        .filter((r) => r.kind !== "withholding" && !r.reverse_charge && r.effective_from <= today && (r.effective_to === null || r.effective_to >= today))
        .map((r) => ({ id: r.id, code: r.code, name: r.name, rate: r.rate, kind: r.kind })),
      withholding,
      withholdingTaxes: withholdingTaxesIn(rates.data, today),
      vatRegistered,
      canApprove: canApproveInvoices,
      openingStock: canAdjustStock ? { today, warehouses: warehouseChoices(warehouses.data), locked: day.openingLocked } : undefined,
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)],
      baseCurrency: currencies.base_currency,
      country,
      manualNumbers: numbering.data.find((n) => n.doc_type === numberedAs)?.mode === "manual",
      numbers: numbering.data,
      items: items.data.map(saleItemOption),
      warehouses: warehouseChoices(warehouses.data),
      ...dimensions,
      demo: false,
    };
  });
}

/**
 * What the new-bill screen offers: active suppliers, the accounts a line may use (lib/purchaseAccounts: a bill's,
 * a supplier credit's, or an order's costs only), VAT and TOT in force.
 */
export async function getBillOptions(use: Exclude<PurchaseUse, "supplier"> = "bill"): Promise<InvoiceOptions> {
  await connection();
  if (isDemoMode()) {
    return { customers: [], accounts: [], taxRates: demoTaxRates, currencies: ["ETB"], baseCurrency: "ETB", manualNumbers: false, demo: true };
  }
  return withApi(async (ctx) => {
    // Every call at once: one round, not four (speed, 21 Dec 2026).
    const [day, suppliers, accounts, rates, currencies, numbering, items, warehouses, terms, tags, dimensions, country] = await Promise.all([
      getCompanyDay(), shared.suppliers(ctx), shared.accounts(ctx), shared.taxRates(ctx), shared.currencies(ctx), shared.numbering(ctx),
      shared.items(ctx), shared.warehouses(ctx), shared.paymentTerms(ctx), activeTags(ctx), activeDimensions(ctx), getCompanyCountry(),
    ]);
    const { today, calendar, amountsAre, formContent, canApproveBills } = day;
    // As saving takes them: kept in the company's currency (137), none the documents, money or tax returns keep. Each
    // with its type and kind, for the Category list's groups and notes.
    const cost = accounts.data
      .filter((a) => mayUse(a, use, currencies.base_currency))
      .map((a) => ({ ...accountLine(a), type: a.type, subtype: a.subtype ?? null, system_key: a.system_key ?? null }));
    return {
      terms: terms.data,
      calendar,
      amountsAre,
      formContent,
      tags,
      customers: suppliers.data.map(supplierOption),
      canApprove: canApproveBills,
      accounts: cost,
      accountsAbove: ancestorsOf(cost, accounts.data),
      taxRates: rates.data
        .filter((r) => (r.kind === "vat" || r.kind === "tot") && r.effective_from <= today && (r.effective_to === null || r.effective_to >= today))
        // 164: a reverse-charge rate charges the bill no tax (the company accounts for the VAT when it is posted).
        .map((r) => ({ id: r.id, code: r.code, name: r.reverse_charge ? `${r.name} (reverse charge)` : r.name, rate: r.reverse_charge ? "0" : r.rate })),
      withholdingTaxes: withholdingTaxesIn(rates.data, today),
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)],
      baseCurrency: currencies.base_currency,
      country,
      manualNumbers: numbering.data.find((n) => n.doc_type === "bill")?.mode === "manual",
      numbers: numbering.data,
      items: items.data.map(purchaseItemOption),
      warehouses: warehouseChoices(warehouses.data),
      ...dimensions,
      demo: false,
    };
  });
}

/** The new-expense screen: what a bill offers, plus the accounts the money can come from. */
export async function getExpenseOptions(): Promise<InvoiceOptions> {
  const options = await getBillOptions();
  if (options.demo) return options;
  const [{ data }, paymentMethods] = await Promise.all([withApi((ctx) => shared.accounts(ctx)), getPaymentMethods()]);
  const money = data.filter((a) => a.is_active && ["bank", "cash", "mobile_money"].includes(a.subtype ?? "")).map((a) => ({ ...accountLine(a), currency: a.currency }));
  return { ...options, moneyAccounts: money, accountsAbove: ancestorsOfLists([options.accounts, money], data), paymentMethods };
}

/**
 * 179: the company's withholding taxes in force today, for the withholding lines of an expense or a cash sale, and
 * (180) of a bill or an invoice: every form that carries them offers the same.
 */
function withholdingTaxesIn(rates: TaxRate[], today: string): NonNullable<InvoiceOptions["withholdingTaxes"]> {
  return rates
    .filter((r) => r.kind === "withholding" && r.effective_from <= today && (r.effective_to === null || r.effective_to >= today))
    .map((r) => ({ id: r.id, code: r.code, name: r.name, rate: r.rate }));
}

/** The delivery notes, newest first (071). */
/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getDeliveryNotes(q: ListQuery = {}): Promise<Paged<DeliveryNoteSummary>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.deliveryNotes(ctx, q)));
}

/** One delivery note, or null when it is not one of this company's (071). */
export async function getDeliveryNote(id: string): Promise<DeliveryNote | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.deliveryNote(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Goods delivered not invoiced, line by line (071). */
export async function getUninvoicedGoods(): Promise<UninvoicedGoods | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.uninvoicedGoods(ctx));
}

/** What the cash sale screen offers (070): the invoice form's customers, income accounts, items and taxes, and the money accounts. */
export async function getSalesReceiptOptions(): Promise<InvoiceOptions> {
  const options = await getInvoiceOptions();
  if (options.demo) return options;
  // 172: the tax a customer usually withholds, for the suggestion; none for a role that may not receive payments.
  const [[{ data }, withholding], paymentMethods] = await Promise.all([
    withApi((ctx) => Promise.all([shared.accounts(ctx), ledgerly.receivedWithholdingAdvice(ctx).catch(() => null)])), getPaymentMethods()]);
  const money = data.filter((a) => a.is_active && ["bank", "cash", "mobile_money"].includes(a.subtype ?? "")).map((a) => ({ ...accountLine(a), currency: a.currency }));
  return { ...options, moneyAccounts: money, withholding: withholding ?? options.withholding ?? null, accountsAbove: ancestorsOfLists([options.accounts, money], data), paymentMethods };
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getSalesReceipts(q: ListQuery = {}): Promise<Paged<SalesReceipt>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.salesReceipts(ctx, q)));
}

/** One cash sale, or null when it is not one of this company's (070). */
export async function getSalesReceipt(id: string): Promise<SalesReceipt | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.salesReceipt(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getExpenses(q: ListQuery = {}): Promise<Paged<Expense>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.expenses(ctx, q)));
}

export async function getExpense(id: string): Promise<Expense | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.expense(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Module 3: the bank payment file for a day (a preview: not audited); null when the role cannot make it. */
export async function getBankPaymentFile(q: { date: string; account_id: string; method: string }): Promise<BankPaymentFile | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.bankPaymentFile(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

export async function getBankAccounts(): Promise<{ data: BankAccount[]; next_codes?: Record<string, string | null>; currency_codes?: string[];
  can: { manage: boolean; transfer: boolean; deposit: boolean; turn_on_currencies?: boolean }; demo: boolean }> {
  await connection();
  if (isDemoMode()) return { data: [], can: { manage: false, transfer: false, deposit: false }, demo: true };
  return { ...(await withApi((ctx) => ledgerly.bankAccounts(ctx))), demo: false };
}

/** Bank deposits (131), newest first, with what is waiting to be deposited; null in the demo. */
export async function getBankDeposits(q: { from?: string; to?: string; bank_account_id?: string; status?: string; search?: string }) {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.bankDeposits(q, ctx));
}

/**
 * Drafts of journals, deposits, payments, refunds and transfers (138, E2) this member may see, newest first; of one kind
 * when given. None in the demo, or for a role that posts none of the six.
 */
export async function getTransactionDrafts(kind?: DraftKind): Promise<TransactionDraft[]> {
  await connection();
  if (isDemoMode()) return [];
  try {
    return (await withApi((ctx) => ledgerly.transactionDrafts(kind, ctx))).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return [];
    throw error;
  }
}

/** One draft with the form's values, to open it again; null when it is gone or not this member's to see. */
export async function getTransactionDraft(id: string): Promise<TransactionDraftDetail | null> {
  await connection();
  if (isDemoMode() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    return await withApi((ctx) => ledgerly.transactionDraft(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

/**
 * A refund draft (?draft=) for the refund form on this page: only one saved for the same side and the same credit or
 * payment, else null (the form opens empty).
 */
export async function getRefundDraft(id: unknown, side: "customer" | "supplier", from: { credit_id: string } | { payment_id: string }): Promise<TransactionDraftDetail | null> {
  if (typeof id !== "string") return null;
  const draft = await getTransactionDraft(id);
  if (!draft || draft.kind !== "refund" || (draft.payload.side === "supplier" ? "supplier" : "customer") !== side) return null;
  const [key, value] = Object.entries(from)[0];
  return draft.payload[key] === value ? draft : null;
}

/** What the deposit form offers; for an edit, that deposit's own payments are among those waiting. */
export async function getBankDepositOptions(depositId?: string) {
  await connection();
  if (isDemoMode()) return null;
  // 173: with the company's payment methods, for the other money's lines and the waiting payments' names.
  const [options, paymentMethods] = await Promise.all([withApi((ctx) => ledgerly.bankDepositOptions(depositId, ctx)), getPaymentMethods()]);
  return { ...options, paymentMethods };
}

/** Transfers between accounts (148), newest first, 50 a page; null in the demo. */
export async function getTransfers(q: { from?: string; to?: string; account_id?: string; status?: string; search?: string; page?: string }) {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.transfers(q, ctx));
}

/** One transfer (a version of it), or null when it is not one of this company's. */
export async function getTransfer(id: string) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.transfer(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getBankDeposit(id: string) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.bankDeposit(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getBankRegister(id: string, q: { from?: string; to?: string } & Record<string, string | undefined>): Promise<BankRegister | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.bankRegister(id, q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** A money account's statement lines on one tab, and the accounts a line can be categorised to (only for those who review). */
/** 077: the recurring invoices. */
export async function getRecurringInvoices(): Promise<{ data: RecurringInvoice[]; can: { manage: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.recurringInvoices(ctx));
}

/**
 * 076: the bank rules, with the accounts and money accounts a rule may name, and (for those who keep the rules) the
 * customers and suppliers a rule may name as its contact.
 */
export async function getBankRules(): Promise<{ rules: BankRule[]; can: { manage: boolean }; accounts: Account[]; contacts: { id: string; name: string }[] } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const [rules, accounts] = await Promise.all([ledgerly.bankRules(ctx), shared.accounts(ctx)]);
    // A role that cannot see contacts still keeps the rules, without naming one.
    const list = <T,>(call: Promise<{ data: T[] }>) => call.then((r) => r.data).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 403) return [] as T[];
      throw error;
    });
    const [customers, suppliers] = rules.can.manage
      ? await Promise.all([list(shared.customers(ctx)), list(shared.suppliers(ctx))])
      : [[], []];
    const contacts = new Map<string, string>();
    for (const c of [...customers, ...suppliers]) contacts.set(c.id, c.name);
    return {
      rules: rules.data, can: rules.can, accounts: accounts.data,
      contacts: [...contacts].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

export async function getStatement(id: string, status: string): Promise<{ lines: StatementLines; accounts: Account[] } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi(async (ctx) => {
      const lines = await ledgerly.statementLines(id, status, ctx);
      return { lines, accounts: lines.can.review ? (await shared.accounts(ctx)).data : [] };
    });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** A money account's reconciliations: the one in progress, the history, and where the last one ended. */
export async function getReconciliations(accountId: string): Promise<Reconciliations | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.reconciliations(accountId, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** Every account's reconciliations, newest first (the list reports are found in); null in the demo or when refused. */
/** 150: changes to reconciled transactions, across accounts (null when the role cannot see banking or a filter is not this company's). */
export async function getReconciliationChanges(q: { bank_account_id?: string; kind?: string; from?: string; to?: string; page?: string }) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.reconciliationChanges(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export async function getAllReconciliations(q: { bank_account_id?: string; status?: string; from?: string; to?: string; page?: string }) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.allReconciliations(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export async function getReconciliation(id: string): Promise<Reconciliation | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.reconciliation(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** A cash box's counts, newest first. */
export async function getCashCounts(accountId: string): Promise<{ data: CashCount[]; can: { count: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.cashCounts(accountId, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** A bank account's cheques written (out) or received (in). */
export async function getCheques(accountId: string, direction: "out" | "in"): Promise<ChequeRegister | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.cheques(accountId, direction, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export async function getItems(q: { search?: string; archived?: boolean }): Promise<{ data: Item[]; can: { edit: boolean; adjust: boolean }; demo: boolean }> {
  await connection();
  if (isDemoMode()) return { data: [], can: { edit: false, adjust: false }, demo: true };
  return { ...(await withApi((ctx) => ledgerly.items({ search: q.search || undefined, include_archived: q.archived ? "1" : undefined }, ctx))), demo: false };
}

export async function getItem(id: string): Promise<Item | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.item(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** What a new stock product asks for what is on hand with; undefined for a person who may not record stock. */
export async function getOpeningStockChoices(): Promise<OpeningStockChoices | undefined> {
  const { today, canAdjustStock, openingLocked } = await getCompanyDay();
  return canAdjustStock ? { today, warehouses: warehouseChoices(await getWarehouses()), locked: openingLocked } : undefined;
}

export async function getWarehouses(): Promise<Warehouse[]> {
  await connection();
  if (isDemoMode()) return [];
  return (await withApi((ctx) => shared.warehouses(ctx))).data;
}

export async function getStock(): Promise<StockOnHand | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.stock(ctx));
}

/** 074: stock on hand by batch, the first to expire first; within_days keeps only what expires by then. */
export async function getStockBatches(withinDays?: number) {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.stockBatches({ within_days: withinDays }, ctx));
}

export async function getReorder() {
  await connection();
  if (isDemoMode()) return [];
  return (await withApi((ctx) => ledgerly.reorder(ctx))).data;
}

export async function getInventoryValuation(asOf?: string, filters: Record<string, string | undefined> = {}) {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.inventoryValuation(asOf, ctx, filters));
}

export async function getBinCard(q: { item_id: string; warehouse_id: string; from: string; to: string }): Promise<BinCard | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.binCard(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/**
 * The suppliers a form offers to choose from (an item's preferred supplier, 075), or none for a role that may not read
 * contacts: the form still opens, and the API checks again on save.
 */
/** Active customers to choose from, or none for a role that cannot list them (a 403 never breaks the page). */
/** 087: an item's parts list and builds; null in the demo or for a role that cannot see stock. */
export async function getItemAssembly(id: string): Promise<ItemAssembly | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.itemAssembly(id, ctx);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    }
  });
}

/** 084: the member's own requisitions (everyone's for those who decide or order); null for a role that cannot ask. */
export async function getRequisitions(q: ListQuery = {}): Promise<RequisitionList | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.requisitions(ctx, q);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return null;
      throw error;
    }
  });
}

/**
 * What the requisition form offers (132), from the requisitions' own options: a member who may ask is not always one
 * who may read the supplier list, the chart or the items. No "+ Add new" there for the same reason. Null for a role that
 * cannot ask.
 */
export async function getRequisitionOptions(): Promise<InvoiceOptions | null> {
  await connection();
  if (isDemoMode()) return null;
  const { calendar, amountsAre, formContent } = await getCompanyDay();
  return withApi(async (ctx) => {
    let o: RequisitionOptions;
    try {
      o = await ledgerly.requisitionOptions(ctx);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return null;
      throw error;
    }
    return {
      calendar,
      amountsAre,
      formContent,
      customers: o.suppliers,
      accounts: o.accounts,
      accountsAbove: o.accounts_above ?? [],
      taxRates: o.tax_rates,
      currencies: o.currencies,
      baseCurrency: o.base_currency,
      manualNumbers: o.numbering.mode === "manual",
      numbers: [o.numbering],
      items: o.items.map((i) => ({ ...i, units: [], tracking: "none" })),
      projects: o.projects,
      classes: o.classes,
      locations: o.locations,
      demo: false,
    };
  });
}

/** One requisition, or null when it is not found for this member. */
export async function getRequisition(id: string): Promise<PurchaseRequisition | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.requisition(id, ctx);
    } catch (error) {
      // Someone else's is a 404 (not found for this member); a 403 is a role without the page (/no-access, by withApi).
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  });
}

/** 083: the member's own expense claims (everyone's for someone who sees bills); null for a role that cannot claim. */
export async function getExpenseClaims(q: ListQuery = {}): Promise<ExpenseClaimList | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.expenseClaims(ctx, q);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return null;
      throw error;
    }
  });
}

/** One expense claim, or null when it is not found for this member. */
export async function getExpenseClaim(id: string): Promise<ExpenseClaim | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.expenseClaim(id, ctx);
    } catch (error) {
      // Someone else's is a 404 (not found for this member); a 403 is a role without the page (/no-access, by withApi).
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  });
}

/** The price lists (080); none in the demo. */
export async function getPriceLists(): Promise<{ data: PriceList[]; can: { manage: boolean } }> {
  await connection();
  if (isDemoMode()) return { data: [], can: { manage: false } };
  return withApi((ctx) => ledgerly.priceLists(ctx));
}

/** One price list, or null when it is not one of this company's. */
export async function getPriceList(id: string): Promise<PriceListDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.priceList(id, ctx);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  });
}

/** Price lists in use to put a customer on, or none for a role that cannot see them (a 403 never breaks the page). */
export async function getPriceListChoices(): Promise<{ id: string; name: string; currency: string }[]> {
  await connection();
  if (isDemoMode()) return [];
  return withApi(async (ctx) => {
    try {
      return (await ledgerly.priceLists(ctx)).data.filter((l) => l.is_active).map((l) => ({ id: l.id, name: l.name, currency: l.currency }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return [];
      throw error;
    }
  });
}

export async function getCustomerChoices(): Promise<{ id: string; name: string }[]> {
  await connection();
  if (isDemoMode()) return [];
  return withApi(async (ctx) => {
    try {
      return (await shared.customers(ctx)).data.map((c) => ({ id: c.id, name: c.name }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return [];
      throw error;
    }
  });
}

export async function getSupplierChoices(): Promise<{ id: string; name: string }[]> {
  await connection();
  if (isDemoMode()) return [];
  return withApi(async (ctx) => {
    try {
      return (await shared.suppliers(ctx)).data.map((s) => ({ id: s.id, name: s.name }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return [];
      throw error;
    }
  });
}

export async function getSuppliers(q: { search?: string; archived?: boolean }): Promise<{ data: Supplier[]; can: { create: boolean; edit: boolean; bill: boolean }; demo: boolean; agreement?: ListAgreement | null }> {
  await connection();
  if (isDemoMode()) return { data: [], can: { create: false, edit: false, bill: false }, demo: true };
  const result = await withApi((ctx) => ledgerly.suppliers({ search: q.search || undefined, include_archived: q.archived ? "1" : undefined }, ctx));
  return { ...result, demo: false };
}

/** One supplier, or null when it is not one of this company's. */
export async function getSupplier(id: string): Promise<(Supplier & { demo: boolean }) | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return { ...(await withApi((ctx) => ledgerly.supplier(id, ctx))), demo: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** 093: the expense accounts a grant's budget lines can be on, and the main accounts above them the list leaves out. */
export async function getExpenseAccounts(): Promise<{ accounts: AccountLine[]; above: AccountLine[] }> {
  await connection();
  if (isDemoMode()) return { accounts: [], above: [] };
  const { data } = await withApi((ctx) => shared.accounts(ctx));
  const accounts = data.filter((a) => a.is_active && a.type === "expense").map(accountLine);
  return { accounts, above: ancestorsOf(accounts, data) };
}

/** 093: a grant's donor report; null when the project is not a grant, or not this company's. */
export async function getDonorReport(id: string, q: { from?: string; to?: string }): Promise<DonorReport | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.donorReport(id, q, ctx));
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 422].includes(error.status)) return null;
    throw error;
  }
}

/**
 * The accounts a supplier's bills may default to (any a bill's line may use, and stock; never income:
 * lib/purchaseAccounts), and the main accounts above them the list leaves out. `keep` is the one the supplier has now:
 * an account chosen before the list changed, or archived since, stays listed.
 */
export async function getCostAccounts(keep?: string | null): Promise<{ accounts: AccountLine[]; above: AccountLine[] }> {
  await connection();
  if (isDemoMode()) return { accounts: [], above: [] };
  const [{ data }, currencies] = await withApi((ctx) => Promise.all([shared.accounts(ctx), shared.currencies(ctx)]));
  const accounts = data.filter((a) => a.id === keep || mayUse(a, "supplier", currencies.base_currency)).map(accountLine);
  return { accounts, above: ancestorsOf(accounts, data) };
}

/**
 * A product or service's accounts (Income account and Expense account): income accounts for its sales,
 * and the expense, cost of sales and asset accounts for its purchases. An archived one it still names stays listed.
 * In the demo there are none, and nothing to add one to.
 */
export async function getItemAccounts(keep: (string | null | undefined)[] = []): Promise<{
  income: AccountLine[]; cost: AccountLine[]; above: AccountLine[]; canAdd: boolean;
}> {
  await connection();
  if (isDemoMode()) return { income: [], cost: [], above: [], canAdd: false };
  const [{ data }, currencies] = await withApi((ctx) => Promise.all([shared.accounts(ctx), shared.currencies(ctx)]));
  const listed = data.filter((a) => a.is_active || keep.includes(a.id));
  const income = listed.filter((a) => a.type === "income").map(accountLine);
  const cost = listed.filter((a) => (keptInBase(a, currencies.base_currency) || keep.includes(a.id))
    && (a.type === "expense" || (a.type === "asset" && ["fixed_asset", "prepayment"].includes(a.subtype ?? "")))).map(accountLine);
  return { income, cost, above: ancestorsOfLists([income, cost], data), canAdd: true };
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getSupplierCredits(q: ListQuery = {}) {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.supplierCredits(ctx, q)));
}

/**
 * A supplier's open bills in one currency, by due date: what a supplier credit (or an advance) can be applied to; and,
 * counted per currency, those open in any other, where it cannot go.
 */
export async function getOpenBills(contactId: string, currency: string): Promise<{ open: Bill[]; elsewhere: OtherCurrency[] }> {
  await connection();
  if (isDemoMode()) return { open: [], elsewhere: [] };
  const all = await withApi((ctx) => everyPage((cursor) => ledgerly.openBills(contactId, ctx, cursor)));
  return { open: all.filter((b) => b.currency === currency), elsewhere: otherCurrencies(openAmounts(all), currency) };
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getBills(q: ListQuery = {}): Promise<Paged<Bill>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.bills(ctx, q)));
}

/** One bill, or null when it is not one of this company's. */
/** 095: the lease register; null in the demo without an API, or when the role cannot see it. */
export async function getLeases(): Promise<LeaseRegister | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.leases(ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

/** 095: one lease with its schedule; null when it is not one of this company's. */
export async function getLease(id: string): Promise<LeaseDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.lease(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
    throw error;
  }
}

type Choice = AccountLine;
/**
 * 095: what a lease is set up and paid with: the accounts by kind, the suppliers (lessors) and the bank accounts in the
 * base currency; above, the main accounts over them that the lists leave out (headings).
 */
export async function getLeaseOptions(): Promise<{ liability: Choice[]; expense: Choice[]; fixedAsset: Choice[]; accumulated: Choice[]; banks: Choice[]; above: Choice[]; lessors: { id: string; name: string }[] }> {
  await connection();
  if (isDemoMode()) return { liability: [], expense: [], fixedAsset: [], accumulated: [], banks: [], above: [], lessors: [] };
  const [{ data }, currencies, suppliers] = await withApi((ctx) => Promise.all([shared.accounts(ctx), shared.currencies(ctx), shared.suppliers(ctx)]));
  // 137: a lease is in the company's currency, and so are its accounts.
  const live = data.filter((a) => a.is_active && keptInBase(a, currencies.base_currency));
  const pick = (f: (a: (typeof live)[number]) => boolean) => live.filter(f).map(accountLine);
  const lists = {
    liability: pick((a) => a.type === "liability" && !a.system_key), expense: pick((a) => a.type === "expense"),
    fixedAsset: pick((a) => a.type === "asset" && a.subtype === "fixed_asset"), accumulated: pick((a) => a.type === "asset" && a.subtype === "contra_asset" && a.system_key !== "doubtful_debts_allowance"),
    banks: pick((a) => ["bank", "cash", "mobile_money"].includes(a.subtype ?? "") && (a.currency ?? currencies.base_currency) === currencies.base_currency),
  };
  return { ...lists, above: ancestorsOfLists(Object.values(lists), data), lessors: suppliers.data.map((s) => ({ id: s.id, name: s.name })) };
}

/** 094: the company's tags; null in the demo without an API. */
/** 098: the bins of every warehouse, with the items kept in each; null in the demo. */
export async function getBins(): Promise<{ data: Bin[]; can: { manage: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.bins(ctx));
}

export async function getTags(): Promise<{ data: Tag[]; can: { manage: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => shared.tags(ctx));
}

/** 094: a transaction's tags and the ones it can have; null in the demo, or when the role cannot see them. */
export async function getTransactionTags(kind: TagKind, id: string): Promise<TransactionTags | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.transactionTags(kind, id, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

/** 094: profit by tag for a period; null in the demo, or when the role cannot see reports. */
export async function getTagReport(from: string, to: string, filters: Record<string, string | undefined> = {}): Promise<TagReport | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.tagReport(from, to, ctx, filters));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

/** The files kept with a document (063); null in the demo without an API, or when the role cannot see them. */
export async function getAttachments(kind: AttachmentKind, id: string): Promise<{ data: Attachment[]; can: { add: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.attachments(kind, id, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

/** The post-dated cheque register (062) with what its form offers; null in the demo without an API. */
export async function getPostDatedCheques(): Promise<{
  cheques: PostDatedCheques; customers: { id: string; name: string }[]; suppliers: { id: string; name: string }[];
  banks: { id: string; code: string; name: string; parent_id?: string | null }[]; currencies: string[];
} | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const [cheques, customers, suppliers, accounts, currencies] = await Promise.all([
      ledgerly.postDatedCheques(ctx), shared.customers(ctx), shared.suppliers(ctx), shared.accounts(ctx), shared.currencies(ctx),
    ]);
    return {
      cheques,
      customers: customers.data.map((c) => ({ id: c.id, name: c.name })),
      suppliers: suppliers.data.map((s) => ({ id: s.id, name: s.name })),
      banks: accounts.data.filter((a) => a.is_active && a.subtype === "bank").map((a) => ({ id: a.id, code: a.code, name: a.name, parent_id: a.parent_id ?? null })),
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)],
    };
  });
}

/** A fiscal year's tax depreciation beside the books (061); null in the demo without an API. */
export async function getTaxDepreciation(yearEnd?: string): Promise<TaxDepreciationYear | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.taxDepreciation(yearEnd, ctx));
  } catch (error) {
    // A date that is not a month end: the current fiscal year instead.
    if (error instanceof ApiError && error.status === 422) return withApi((ctx) => ledgerly.taxDepreciation(undefined, ctx));
    throw error;
  }
}

/** Landed costs of a bill (060); null in the demo without an API. */
export async function getLandedCosts(billId: string): Promise<LandedCosts | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.landedCosts(billId, ctx));
}

/** Who created, changed, posted and corrected a document, and what changed; null where the role cannot see it. */
export async function getDocumentHistory(kind: "invoice" | "bill", id: string): Promise<DocumentHistory | null> {
  return getRecordHistory(kind, id);
}

/** Each kind of transaction and the API collection its history is under. */
export const HISTORY_PATHS = {
  invoice: "invoices", bill: "bills", quote: "quotes", sales_order: "sales-orders", purchase_order: "purchase-orders",
  sales_receipt: "sales-receipts", expense: "expenses", expense_claim: "expense-claims", payment: "payments-received",
  payment_made: "payments-made", refund: "refunds", journal_entry: "journal-entries", delivery_note: "delivery-notes",
  goods_receipt: "goods-receipts", transfer: "banking/transfers",
} as const;
export type HistoryKind = keyof typeof HISTORY_PATHS;

/**
 * Any transaction's history (created by, last modified by, every change), once per request however many parts of
 * the page show it; null in the demo or where the role cannot see it.
 */
export const getRecordHistory = cache(async (kind: HistoryKind, id: string): Promise<DocumentHistory | null> => {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.recordHistory(HISTORY_PATHS[kind], id, ctx));
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
    throw error;
  }
});

export async function getBill(id: string): Promise<(BillDetail & { demo: boolean }) | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return { ...(await withApi((ctx) => ledgerly.bill(id, ctx))), demo: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** One invoice, or null when it is not one of this company's. */
export async function getInvoice(id: string): Promise<(InvoiceDetail & { demo: boolean }) | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return { ...(await withApi((ctx) => ledgerly.invoice(id, ctx))), demo: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Every page of a list the API pages by cursor (open invoices, open bills): all of them, not the first 50. */
async function everyPage<T>(page: (cursor?: string) => Promise<{ data: T[]; next_cursor?: string | null }>): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < 200; n++) {
    const got = await page(cursor);
    all.push(...got.data);
    if (!got.next_cursor) break;
    cursor = got.next_cursor;
  }
  return all;
}

/** 141: what the customer or supplier owes and the credits they hold; null when this member may not apply on that side. */
async function partyOpenItems(side: "customer" | "supplier", id: string, ctx: Parameters<typeof ledgerly.customerOpenItems>[1]): Promise<PartyOpenItems | null> {
  try {
    return await (side === "customer" ? ledgerly.customerOpenItems(id, ctx) : ledgerly.supplierOpenItems(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
    throw error;
  }
}

/**
 * Step 8: what is open for a name chosen on a deposit's other-money line, read once it is chosen (a server action of the
 * deposit form). The customer's or supplier's open items (141): their open invoices, or the bills owed to them and the
 * supplier credits and advances of ours they hold. A role that may not use those (payments.receive on a customer,
 * payments.pay on a supplier) is given the open invoices or bills alone, from their lists (invoices.view, bills.view);
 * null when it may see neither, and in the demo. Read only.
 */
export async function getOpenForName(side: "customer" | "supplier", contactId: string): Promise<NameOpen | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const items = await partyOpenItems(side, contactId, ctx);
    if (items) return nameOpenFromItems(side, items);
    try {
      return side === "customer"
        ? nameOpenFromDocuments(side, await everyPage((cursor) => ledgerly.openInvoices(contactId, ctx, cursor)))
        : nameOpenFromDocuments(side, await everyPage((cursor) => ledgerly.openBills(contactId, ctx, cursor)));
    } catch (error) {
      if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
      throw error;
    }
  }, { frame: true });
}

export interface ReceiveOptions {
  customers: { id: string; name: string }[];
  customer: { id: string; name: string; currency: string | null } | null;
  /** The chosen customer's open invoices, oldest first: every one of them. */
  invoices: Invoice[];
  /** 141: the customer's credits (credit notes, payments not applied, credits by journal) and all they owe, journals' amounts too. */
  openItems?: PartyOpenItems | null;
  accounts: (AccountLine & { currency: string | null })[];
  currencies: string[];
  baseCurrency: string;
  /** 172: what a customer usually withholds (the country pack's rule), suggested under Tax withheld. */
  advice?: WithholdingAdvice | null;
  /** 173: the company's payment methods (none: the six kinds) and whether one may be added. */
  paymentMethods?: PaymentMethodList;
  demo: boolean;
}

/** What the receive-payment screen offers: customers, the chosen one's open invoices, accounts money can go into. */
export async function getReceiveOptions(customerId: string | null): Promise<ReceiveOptions> {
  await connection();
  if (isDemoMode()) {
    return { customers: demoCustomers.map((c) => ({ id: c.id, name: c.name })), customer: null, invoices: [], accounts: [], currencies: ["ETB"], baseCurrency: "ETB", demo: true };
  }
  return withApi(async (ctx) => {
    const [customers, accounts, currencies, paymentMethods] = await Promise.all([shared.customers(ctx), shared.accounts(ctx), shared.currencies(ctx), getPaymentMethods()]);
    const customer = customers.data.find((c) => c.id === customerId) ?? null;
    const [invoices, openItems, advice] = customer
      ? await Promise.all([everyPage((cursor) => ledgerly.openInvoices(customer.id, ctx, cursor)), partyOpenItems("customer", customer.id, ctx), ledgerly.receivedWithholdingAdvice(ctx).catch(() => null)])
      : [[] as Invoice[], null, null];
    return {
      customers: customers.data.map((c) => ({ id: c.id, name: c.name })),
      customer: customer ? { id: customer.id, name: customer.name, currency: customer.currency } : null,
      invoices,
      openItems,
      accounts: accounts.data
        .filter((a) => a.is_active && (a.system_key === "undeposited_funds" || ["bank", "cash", "mobile_money"].includes(a.subtype ?? "")))
        .map((a) => ({ id: a.id, code: a.code, name: a.name, currency: a.currency, parent_id: a.parent_id ?? null, ...balanceOf(a) })),
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)],
      baseCurrency: currencies.base_currency,
      country: await getCompanyCountry(),
      advice,
      paymentMethods,
      demo: false,
    };
  });
}

export interface PayOptions {
  suppliers: { id: string; name: string }[];
  supplier: { id: string; name: string; currency: string | null; tax_id: string | null } | null;
  /** The chosen supplier's open bills, by due date: every one of them. */
  bills: Bill[];
  /** 141: the credits held with the supplier (supplier credits, advances, credits by journal) and all that is owed, journals' amounts too. */
  openItems?: PartyOpenItems | null;
  /** The bank, wallet and cash accounts first, then (bank: false) the others an owner or admin marked as able to pay bills (152). */
  accounts: (AccountLine & { currency: string | null; bank: boolean })[];
  /** The main accounts above the listed ones that the list leaves out. */
  above?: AccountLine[];
  currencies: string[];
  baseCurrency: string;
  advice: WithholdingAdvice | null;
  /** 173: the company's payment methods (none: the six kinds) and whether one may be added. */
  paymentMethods?: PaymentMethodList;
  demo: boolean;
}

/** What the pay-bills screen offers: suppliers, the chosen one's open bills and withholding advice, accounts to pay from. */
export async function getPayOptions(supplierId: string | null): Promise<PayOptions> {
  await connection();
  if (isDemoMode()) {
    return { suppliers: [], supplier: null, bills: [], accounts: [], currencies: ["ETB"], baseCurrency: "ETB", advice: null, demo: true };
  }
  return withApi(async (ctx) => {
    const [suppliers, accounts, currencies, paymentMethods] = await Promise.all([shared.suppliers(ctx), shared.accounts(ctx), shared.currencies(ctx), getPaymentMethods()]);
    const supplier = suppliers.data.find((s) => s.id === supplierId) ?? null;
    const paying = payingAccounts(accounts.data);
    const [bills, advice, openItems] = supplier
      ? await Promise.all([everyPage((cursor) => ledgerly.openBills(supplier.id, ctx, cursor)), ledgerly.withholdingAdvice(supplier.id, ctx), partyOpenItems("supplier", supplier.id, ctx)])
      : [[] as Bill[], null, null];
    return {
      suppliers: suppliers.data.map((s) => ({ id: s.id, name: s.name })),
      supplier: supplier ? { id: supplier.id, name: supplier.name, currency: supplier.currency, tax_id: supplier.tax_id } : null,
      bills,
      openItems,
      accounts: paying.map((a) => ({ ...accountLine(a), currency: a.currency, bank: isMoneyAccount(a) })),
      above: ancestorsOf(paying, accounts.data),
      currencies: [currencies.base_currency, ...currencies.data.filter((c) => c.is_enabled).map((c) => c.currency)],
      baseCurrency: currencies.base_currency,
      country: await getCompanyCountry(),
      advice,
      paymentMethods,
      demo: false,
    };
  });
}

/** Bank, cash and wallet accounts in one currency: where a refund is paid from or into. */
export async function getMoneyAccounts(currency: string): Promise<(AccountLine & { currency: string; base: string; subtype: string })[]> {
  await connection();
  if (isDemoMode()) return [];
  const [{ data }, currencies] = await withApi((ctx) => Promise.all([shared.accounts(ctx), shared.currencies(ctx)]));
  const base = currencies.base_currency;
  // In the currency asked for, or the company's (a dollar refund through a birr account), the first ones first.
  return data.filter((a) => a.is_active && ["bank", "cash", "mobile_money"].includes(a.subtype ?? "") && [currency, base].includes(a.currency ?? base))
    .map((a) => ({ id: a.id, code: a.code, name: a.name, currency: a.currency ?? base, base, subtype: a.subtype ?? "", parent_id: a.parent_id ?? null, ...balanceOf(a) }))
    .sort((x, y) => Number(y.currency === currency) - Number(x.currency === currency));
}

/** Where a pay run is paid from: the money accounts, then the others marked as able to pay bills (152), in any currency. */
export async function getPayingAccounts(): Promise<{ accounts: (AccountLine & { subtype?: string; bank: boolean; currency: string })[]; above: AccountLine[] }> {
  await connection();
  if (isDemoMode()) return { accounts: [], above: [] };
  const [{ data }, currencies] = await withApi((ctx) => Promise.all([shared.accounts(ctx), shared.currencies(ctx)]));
  // Every account that may pay, each with its currency: a form takes those in its payment's currency or the company's,
  // as the other payment forms do, and lists the rest greyed with why (27 Dec 2026).
  const paying = payingAccounts(data);
  return {
    accounts: paying.map((a) => ({ ...accountLine(a), subtype: a.subtype ?? undefined, bank: isMoneyAccount(a), currency: a.currency ?? currencies.base_currency })),
    above: ancestorsOf(paying, data),
  };
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getRefunds(q: ListQuery = {}) {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.refunds(ctx, q)));
}

export async function getRefund(id: string) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.refund(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getPaymentsMade(q: ListQuery = {}): Promise<Paged<PaymentReceived>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.paymentsMade(ctx, q)));
}

/** Module 3: scheduled supplier payments (103), those still to pay first. */
export async function getScheduledPayments(status?: "scheduled" | "paid" | "cancelled"): Promise<ScheduledPayments | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.scheduledPayments({ status }, ctx));
}

/** For confirming a scheduled payment: what the country's rules say about withholding on it, and the base currency. */
export async function getConfirmContext(supplierId: string): Promise<{ advice: WithholdingAdvice | null; baseCurrency: string }> {
  await connection();
  if (isDemoMode()) return { advice: null, baseCurrency: "ETB" };
  return withApi(async (ctx) => {
    const [advice, currencies] = await Promise.all([ledgerly.withholdingAdvice(supplierId, ctx).catch(() => null), shared.currencies(ctx)]);
    return { advice, baseCurrency: currencies.base_currency };
  });
}

/** For the pay run: what the country's rules say about withholding on a payment to each supplier (null where it cannot say). */
export async function getWithholdingAdvices(supplierIds: string[]): Promise<Record<string, WithholdingAdvice | null>> {
  await connection();
  if (isDemoMode() || supplierIds.length === 0) return {};
  return withApi(async (ctx) => Object.fromEntries(await Promise.all(
    [...new Set(supplierIds)].map(async (id) => [id, await ledgerly.withholdingAdvice(id, ctx).catch(() => null)] as const),
  )));
}

export async function getScheduledPayment(id: string): Promise<ScheduledPaymentDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.scheduledPayment(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getPaymentMade(id: string) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.paymentMade(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getApAgeing(asOf?: string, periods: { interval?: number; periods?: number } = {}, dims: Record<string, string | undefined> = {}): Promise<ArAgeing | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.apAgeing(asOf, ctx, periods, dims));
}

export async function getSupplierStatement(id: string, q: { from?: string; to?: string } & Record<string, string | undefined>) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.supplierStatement(id, q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getCreditNotes(q: ListQuery = {}): Promise<Paged<(Invoice & { original?: { id: string; number: string | null } | null })>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.creditNotes(ctx, q)));
}

/**
 * A customer's open invoices in one currency, oldest first: where a credit note's leftover credit (or a payment's) can
 * go; and, counted per currency, those open in any other, where it cannot.
 */
export async function getOpenInvoices(contactId: string, currency: string): Promise<{ open: Invoice[]; elsewhere: OtherCurrency[] }> {
  await connection();
  if (isDemoMode()) return { open: [], elsewhere: [] };
  const all = await withApi((ctx) => everyPage((cursor) => ledgerly.openInvoices(contactId, ctx, cursor)));
  return { open: all.filter((i) => i.currency === currency), elsewhere: otherCurrencies(openAmounts(all), currency) };
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getPaymentsReceived(q: ListQuery = {}): Promise<Paged<PaymentReceived>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.paymentsReceived(ctx, q)));
}

/**
 * 147: the account a payment is in, active or not, for its edit form (which always offers it). bank: a bank, wallet or
 * cash account, not one only marked as able to pay bills (152), so the form offers a cheque and a bank fee as for a new one.
 */
export async function getPaymentAccount(id: string): Promise<{ id: string; code: string; name: string; currency: string | null; parent_id: null; is_active: boolean; bank: boolean } | null> {
  await connection();
  if (isDemoMode()) return null;
  const a = (await withApi((ctx) => shared.accounts(ctx))).data.find((x) => x.id === id);
  return a ? { id: a.id, code: a.code, name: a.name, currency: a.currency, parent_id: null, is_active: a.is_active, bank: isMoneyAccount(a) } : null;
}

export async function getPaymentReceived(id: string): Promise<(PaymentReceived & { unallocated: string; can: { allocate: boolean; reverse: boolean; refund: boolean; correct?: boolean } }) | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.paymentReceived(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** The demo sign-in buttons, or null when demo sign-in is off. Never breaks the sign-in page. */
export async function getDemoOptions(): Promise<DemoOptions | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    const options = await ledgerly.demoOptions();
    return options.roles.length > 0 ? options : null;
  } catch {
    return null;
  }
}

export async function getArAgeing(asOf?: string, periods: { interval?: number; periods?: number } = {}, dims: Record<string, string | undefined> = {}): Promise<ArAgeing | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.arAgeing(asOf, ctx, periods, dims));
}

/** Create statements: every statement asked for (100 at most); none in the demo. */
export async function getContactStatements(side: "customer" | "supplier", q: StatementsQuery): Promise<ContactStatements | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.contactStatements(side, q, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return null;
    throw error;
  }
}

export async function getCustomerStatement(id: string, q: { from?: string; to?: string } & Record<string, string | undefined>): Promise<CustomerStatement | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.customerStatement(id, q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** Quotes or sales orders, newest first; none in the demo without an API. */
export async function getQuotes(kind: QuoteKind, q: ListQuery = {}): Promise<Paged<QuoteSummary>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.quotes(kind, ctx, q)));
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getPurchaseOrders(q: ListQuery = {}): Promise<Paged<PurchaseOrderSummary>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.purchaseOrders(ctx, q)));
}

/** One purchase order, or null when it is not one of this company's (068). */
export async function getPurchaseOrder(id: string): Promise<PurchaseOrderDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.purchaseOrder(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** The goods received notes, newest first (069). */
/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getGoodsReceipts(q: ListQuery = {}): Promise<Paged<GoodsReceiptSummary>> {
  await connection();
  return paged(isDemoMode() ? { data: [] } : await withApi((ctx) => ledgerly.goodsReceipts(ctx, q)));
}

/** One goods received note, or null when it is not one of this company's (069). */
export async function getGoodsReceipt(id: string): Promise<GoodsReceipt | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.goodsReceipt(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

/** Goods received not invoiced, line by line (069). */
export async function getUnbilledGoods(): Promise<UnbilledGoods | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.unbilledGoods(ctx));
}

/** What the issued purchase orders still wait for, and the stock their items have (068). */
export async function getOpenPurchaseOrders(): Promise<BackOrders | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.openPurchaseOrders(ctx));
}

/** What the confirmed sales orders still owe, and the stock their items have (067). */
export async function getBackOrders(): Promise<BackOrders | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.backOrders(ctx));
}

export async function getQuote(kind: QuoteKind, id: string): Promise<QuoteDetail | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.quote(kind, id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** A page of the list for a period (lib/lists.ts); every row, newest first, when none is given. */
export async function getInvoices(q: ListQuery = {}): Promise<Paged<Invoice>> {
  await connection();
  // The demo narrows its own rows as the API would (one customer's, in one currency, open only, by number or name).
  const found = (q.search ?? "").toLowerCase();
  const demo = () => demoInvoices.filter((i) => (!q.contact_id || i.contact.id === q.contact_id) && (!q.currency || i.currency === q.currency)
    && (!q.open || i.status === "posted" || i.status === "part_paid")
    && (!found || [i.number, i.contact.name].some((v) => typeof v === "string" && v.toLowerCase().includes(found))));
  return paged(isDemoMode() ? { data: demo() } : await withApi((ctx) => ledgerly.invoices(ctx, q)));
}

/** The general ledger for a period (one account, or all; optionally one location, class or project). null in the demo. */
/** The Journal report for a period (open ends for All dates); null in the demo or for a period that ends before it starts. */
export async function getJournalReport(q: { from?: string; to?: string } & Record<string, string | undefined>): Promise<JournalReport | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.journalReport(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return null;
    throw error;
  }
}

export async function getGeneralLedger(q: Record<string, string | undefined>): Promise<GeneralLedger | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.generalLedger(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return null;
    throw error;
  }
}

/** Revaluation runs, newest first. */
export async function getRevaluations(): Promise<{ data: RevaluationRun[]; can: { revalue: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.revaluations(ctx));
}

/** The realized exchange gains and losses of a period; null in the demo or for a role without reports. */
export const getRealizedGains = (q: { from: string; to: string } & Record<string, string | undefined>): Promise<RealizedGains | null> => statement((ctx) => ledgerly.realizedGains(q, ctx));

/** The unrealized exchange gains and losses at a date. */
export const getUnrealizedGains = (asOf: string): Promise<UnrealizedGains | null> => statement((ctx) => ledgerly.unrealizedGains(asOf, ctx));

/** What a revaluation at a date would restate, or the API's message (a missing rate, a date not before today). */
export async function getRevaluationPreview(asOf: string, rates: Record<string, string>): Promise<{ preview?: RevaluationPreview; error?: string; missing?: string[] }> {
  await connection();
  if (isDemoMode()) return {};
  try {
    return { preview: await withApi((ctx) => ledgerly.revaluationPreview(asOf, rates, ctx)) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      const errors = ((error.body ?? {}) as { errors?: Record<string, string[]> }).errors ?? {};
      return { error: Object.values(errors)[0]?.[0] ?? error.message, missing: Object.keys(errors).filter((k) => k.startsWith("rates.")).map((k) => k.slice(6)) };
    }
    throw error;
  }
}

/** The auditor's worksheet for a fiscal year; null in the demo or when it is not this company's. */
export async function getAdjustedTrialBalance(id: string): Promise<AdjustedTrialBalance | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.adjustedTrialBalance(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** The fiscal years, and (for the one that can be closed now) what closing it moves to retained earnings. */
export async function getYearEnd(): Promise<{ years: FiscalYear[]; closing: { year: FiscalYear; net_profit: string; lines: { code: string; name: string; type: string; balance: string }[] } | null } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    const years = (await ledgerly.fiscalYears(ctx)).data;
    const closable = years.find((y) => y.can_close);
    if (!closable) return { years, closing: null };
    try {
      const preview = await ledgerly.yearClosing(closable.id, ctx);
      return { years, closing: { year: closable, ...preview } };
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return { years, closing: null };
      throw error;
    }
  });
}

/** The payables and receivables check at a date; none in the demo. */
export async function getPayablesReceivablesCheck(asOf?: string): Promise<PayablesReceivablesCheck | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.payablesReceivablesCheck(asOf, ctx));
}

/** The close checklist for a period end; null in the demo or for roles that do not close periods. */
export async function getCloseChecklist(periodEnd?: string): Promise<CloseChecklist | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.closeChecklist(periodEnd, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 422)) return null;
    throw error;
  }
}

export async function getTrialBalance(asOf: string, dims: Record<string, string | undefined> = {}, rows?: "all" | "active" | "non_zero"): Promise<TrialBalanceRow[] | null> {
  await connection();
  if (isDemoMode()) return null;
  return (await withApi((ctx) => ledgerly.trialBalance(asOf, ctx, dims, rows))).data;
}

/** The trial balance for a period: opening balance, debits, credits and closing balance of each account. */
export async function getTrialBalancePeriod(period: { from: string; to: string }, dims: Record<string, string | undefined> = {}, rows?: "all" | "active" | "non_zero"): Promise<TrialBalanceRow[] | null> {
  await connection();
  if (isDemoMode()) return null;
  return (await withApi((ctx) => ledgerly.trialBalancePeriod(period, ctx, dims, rows))).data;
}

/**
 * What report periods are worked out from: the company's today (its time zone), its calendar, its fiscal year start
 * and fiscal years. One settings request; a role that may not read the settings gets the fiscal years alone.
 */
/** The company's today, calendar, fiscal year and date format; read once per request (the page and its filters). */
export const getPeriodContext = cache(async (): Promise<PeriodContext> => {
  await connection();
  if (isDemoMode()) return { today: todayIn(demoCompanySettings.timezone), calendar: demoCompanySettings.calendar, fiscalStartMonth: demoCompanySettings.fiscal_year_start_month, fiscalYears: demoCompanySettings.fiscal_years, dateFormat: pickDateFormat(demoCompanySettings.date_format) };
  try {
    const s = await withApi((ctx) => settingsOf(ctx.token, ctx.companyId));
    return { today: todayIn(s.timezone), calendar: s.calendar, fiscalStartMonth: s.fiscal_year_start_month, fiscalYears: s.fiscal_years, dateFormat: pickDateFormat(s.date_format) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const years = await withApi((ctx) => fiscalYearsOf(ctx.token, ctx.companyId)).catch(() => ({ data: [] as FiscalYear[] }));
    const first = years.data[0]?.starts_on;
    return { today: todayIn(), calendar: "gregorian", fiscalStartMonth: first ? Number(first.slice(5, 7)) : 1, fiscalYears: years.data, dateFormat: DEFAULT_DATE_PREFS.dateFormat };
  }
});

type Query = Record<string, string | string[] | undefined>;

/**
 * The period a report shows (lib/periodParams.ts): the preset or dates in its URL, else `fallback` (by default the
 * current fiscal year to date). `from`/`to` are what the API is sent (open ends widened); `picked` is what the page and
 * its header say ("All dates", "Last month").
 */
export async function getReportPeriod(q: Query, fallback: RangePreset = "this_fiscal_year_to_date", allowed?: readonly RangePreset[]):
  Promise<{ from: string; to: string; picked: PickedRange; ctx: PeriodContext }> {
  const ctx = await getPeriodContext();
  const picked = pickRange(q, ctx, fallback, allowed);
  return { ...apiDates(picked), picked, ctx };
}

/** The date a report "as of" shows: the preset or date in its URL, else `fallback` (today). */
/** A transaction report (TransactionReport in the API); null in the demo, or when the role may not see it. */
export async function getTransactionReport(q: { report: string; from?: string; to?: string; status?: string } & Record<string, string | undefined>): Promise<TransactionReportData | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.transactionReport(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 422)) return null;
    throw error;
  }
}

export async function getReportAsOf(q: Query, fallback: AsOfPreset = "today"): Promise<{ asOf: string; picked: PickedAsOf; ctx: PeriodContext }> {
  const ctx = await getPeriodContext();
  const picked = pickAsOf(q, ctx, fallback);
  return { asOf: picked.asOf, picked, ctx };
}

/** Module 10 statements; null in the demo, or when the period is refused. */
async function statement<T>(call: (ctx: { token: string; companyId: string }) => Promise<T>): Promise<T | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi(call);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 422 || error.status === 403)) return null;
    throw error;
  }
}

/** What needs attention, for the Overview (null: the assistant is off for this person, or their role has no reports). */
/** Who to chase first (step 10); null in the demo, for a role without it, or with the assistant off. */
export const getCollections = (): Promise<Collections | null> => statement((ctx) => ledgerly.assistCollections(ctx));
export const getInsights = (): Promise<Insight[] | null> => statement((ctx) => ledgerly.assistInsights(ctx)).then((r) => r?.data ?? null);

export const getBalanceSheet = (asOf: string, dims: Record<string, string | undefined> = {}, rows?: "all" | "active" | "non_zero"): Promise<BalanceSheet | null> =>
  statement((ctx) => ledgerly.balanceSheet(asOf, ctx, dims, rows));
export const getCashFlow = (q: { from: string; to: string } & Record<string, string | undefined>): Promise<CashFlowStatement | null> => statement((ctx) => ledgerly.cashFlow(q, ctx));

/** The active classes and locations a report may be filtered by (Filter); none in the demo. */
/**
 * Step 11: what the reports' Filter bar offers: the accounts, customers and suppliers, kinds of entry come from their own
 * lists; locations, classes and projects in use; tags, the people who enter transactions, currencies and methods. Empty in
 * the demo, and for whatever the role may not read.
 */
export async function getFilterChoices(): Promise<ReportFilterChoices> {
  await connection();
  const none: ReportFilterChoices = { accounts: [], names: [], namesTruncated: false, tags: [], people: [], currencies: [], methods: [], paymentMethods: [], dimensions: [], items: [], warehouses: [] };
  if (isDemoMode()) return none;
  return withApi(async (ctx) => {
    const [accounts, choices, dimensions] = await Promise.all([
      shared.accounts(ctx).then((r) => r.data).catch(() => [] as Account[]),
      ledgerly.filterChoices(ctx).catch((error: unknown) => { if (error instanceof ApiError) return null; throw error; }),
      shared.dimensions(ctx).then((r) => r.data).catch(() => [] as Dimension[])]);
    return { ...none, accounts: accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, parent_id: a.parent_id ?? null })),
      names: choices?.names ?? [], namesTruncated: choices?.names_truncated ?? false, tags: choices?.tags ?? [], people: choices?.people ?? [],
      currencies: choices?.currencies ?? [], methods: choices?.methods ?? [], paymentMethods: choices?.payment_methods ?? [], items: choices?.items ?? [], warehouses: choices?.warehouses ?? [],
      dimensions: dimensions.map((d) => ({ id: d.id, kind: d.kind, code: d.code, name: d.name, active: d.is_active })) };
  });
}

export type ReportFilterChoices = {
  accounts: { id: string; code: string; name: string; parent_id: string | null }[];
  names: FilterChoices["names"];
  namesTruncated: boolean;
  tags: FilterChoices["tags"];
  people: FilterChoices["people"];
  currencies: string[];
  methods: string[];
  /** 173: the company's payment methods, the Filter's Payment method. */
  paymentMethods: NonNullable<FilterChoices["payment_methods"]>;
  dimensions: { id: string; kind: Dimension["kind"]; code: string; name: string; active: boolean }[];
  /** Step 12: the stock reports' and the sales and purchases' Item, the stock reports' Warehouse. */
  items: NonNullable<FilterChoices["items"]>;
  warehouses: NonNullable<FilterChoices["warehouses"]>;
};

export async function getReportDimensions(): Promise<{ classes: DimChoice[]; locations: DimChoice[] }> {
  const all = await getDimensions().catch((error: unknown) => { if (error instanceof ApiError) return [] as Dimension[]; throw error; });
  const of = (kind: Dimension["kind"]) => all.filter((d) => d.kind === kind && d.is_active).map((d) => ({ id: d.id, code: d.code, name: d.name }));
  return isDemoMode() ? { classes: [], locations: [] } : { classes: of("class"), locations: of("location") };
}
/** Module 10: the notes to the financial statements for a period. */
export const getNotes = (q: { from: string; to: string }): Promise<FinancialNotes | null> => statement((ctx) => ledgerly.notes(q, ctx));
/** Module 10: the same period by the direct method. */
export const getDirectCashFlow = (q: { from: string; to: string } & Record<string, string | undefined>): Promise<DirectCashFlow | null> => statement((ctx) => ledgerly.directCashFlow(q, ctx));
/** The home page's key figures, or none for a role that may not read reports (the tiles are left out). */
/** An invoice's bad-debt write-offs (078); null in the demo or for a role that cannot see them. */
export async function getWriteOffs(invoiceId: string): Promise<InvoiceWriteOffs | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.writeOffs(invoiceId, ctx);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    }
  });
}

/** Interest on late payment for an invoice (079); null in the demo or for a role that cannot see it. */
export async function getLateInterest(invoiceId: string): Promise<LateInterestPreview | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.lateInterest(invoiceId, ctx);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    }
  });
}

export async function getKpis(): Promise<Kpis | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi(async (ctx) => {
    try {
      return await ledgerly.kpis(ctx);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return null;
      throw error;
    }
  });
}

export const getCashForecast = (weeks: number): Promise<CashForecast | null> => statement((ctx) => ledgerly.cashForecast(weeks, ctx));
export const getChangesInEquity = (q: { from: string; to: string } & Record<string, string | undefined>): Promise<ChangesInEquity | null> => statement((ctx) => ledgerly.changesInEquity(q, ctx));
export const getProfitByDimension = (q: { kind: string; from: string; to: string } & Record<string, string | undefined>): Promise<ProfitByDimension | null> => statement((ctx) => ledgerly.profitByDimension(q, ctx));
/** 119: Budget vs Actuals; null in the demo, or when the choices are refused. */
export const getBudgetVsActuals = (q: { budget_id?: string; from_period?: string; to_period?: string; dimension_id?: string; months?: string } & Record<string, string | undefined>): Promise<BudgetVsActuals | null> =>
  statement((ctx) => ledgerly.budgetVsActuals(q, ctx));
export const getCustomReport = (q: Record<string, string | undefined>) => statement((ctx) => ledgerly.customReport(q, ctx));

/**
 * The subscription, for the notice across the app and Settings. Never redirects and never fails a page: anything
 * unexpected (signed out, no company, the demo without an API) is simply no subscription to show.
 */
export async function getSubscription(): Promise<Subscription | null> {
  await connection();
  if (isDemoMode()) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  return subscriptionOf(token, companyId).catch(() => null);
}
export const getDocumentAnalysis = (side: "sales" | "purchases", q: { group: string; from: string; to: string; row?: string } & Record<string, string | undefined>): Promise<DocumentAnalysis | null> =>
  statement((ctx) => ledgerly.documentAnalysis(side, q, ctx));
export const getAuditLog = (q: Record<string, string | undefined>): Promise<AuditLog | null> => statement((ctx) => ledgerly.auditLog(q, ctx));
export const verifyAuditLog = () => statement((ctx) => ledgerly.verifyAuditLog(ctx));
export const getStockMovement = (q: { from: string; to: string; warehouse_id?: string } & Record<string, string | undefined>) => statement((ctx) => ledgerly.stockMovement(q, ctx));
export const getStockAgeing = (q: { as_of?: string; warehouse_id?: string } & Record<string, string | undefined>) => statement((ctx) => ledgerly.stockAgeing(q, ctx));
export const getSavedReports = () => statement(async (ctx) => (await ledgerly.savedReports(ctx)).data);
export async function getSavedReport(id: string) {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.savedReport(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
export const getMembers = () => statement((ctx) => ledgerly.members(ctx));

/**
 * Whether the person is still alone in the company (nobody else active or invited), for the overview's "Invite your
 * team". Null for a role that does not manage the team (the API refuses it the list): the overview then says nothing,
 * and never sends anyone to "not in your role" for it.
 */
export async function getWorksAlone(): Promise<boolean | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    const { data } = await withApi((ctx) => ledgerly.members(ctx), { frame: true });
    return !data.some((m) => !m.me && m.status !== "deactivated");
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}
export const getFinancialHealth = (q: { from: string; to: string }): Promise<FinancialHealth | null> => statement((ctx) => ledgerly.financialHealth(q, ctx));

/** The profit and loss in columns (by period, customer or tag); null in the demo or when there would be too many columns. */
export async function getProfitAndLossColumns(q: { from: string; to: string; by: PnlColumnsBy; starts?: string; source?: string } & Record<string, string | undefined>): Promise<ProfitAndLossColumns | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    return await withApi((ctx) => ledgerly.profitAndLossColumns(q, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return null;
    throw error;
  }
}

export async function getProfitAndLoss(q: { from: string; to: string; compare_from?: string; compare_to?: string; basis?: "accrual" | "cash"; source?: string } & Record<string, string | undefined>): Promise<ProfitAndLoss> {
  await connection();
  if (isDemoMode()) return demoProfitAndLoss;
  return withApi((ctx) => ledgerly.profitAndLoss(q, ctx));
}

export interface ShellContext {
  companyName: string;
  companyNote: string;
  userName: string;
  /** Demo mode: sample data, no API. */
  demo: boolean;
  /** Signed in with a shared demo account (demo sign-in): what belongs to an account, such as adding a company, is refused. */
  demoSession: boolean;
  /** Every company the person can switch to, the current one included; archived ones are read-only. */
  companies: { id: string; name: string; archived?: boolean }[];
  companyId: string;
  organisationId: string | null;
}

/** The company being worked on, and who is signed in, for the app shell. */
/** Today in the company's time zone: the same date the API takes as today (CurrentCompany::today()). */
/**
 * The company's country (ISO code), for forms: a new customer's or supplier's country until another is picked, and the
 * phone's calling code. From the company list every member can read; undefined when it cannot be had.
 */
export async function getCompanyCountry(): Promise<string | undefined> {
  await connection();
  if (isDemoMode()) return demoCompanySettings.country_code;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return undefined;
  try {
    return (await companiesOf(token)).data.find((c) => c.id === companyId)?.country_code;
  } catch {
    return undefined;
  }
}

/**
 * Getting started on the Overview: whether this person is shown it (the assistant is offered to them, and the list is
 * on for the company), the steps marked as not needed, and what the steps read from the settings. From the settings
 * request every page already makes, so it costs nothing more.
 */
export async function getStartSettings(): Promise<{ shown: boolean; skipped: string[]; canManage: boolean; taxOnFile: boolean; may: string[]; assistant: boolean }> {
  await connection();
  const none = { shown: false, skipped: [], canManage: false, taxOnFile: false, may: [], assistant: false };
  if (isDemoMode()) return none;
  try {
    const settings = await withApi((ctx) => settingsOf(ctx.token, ctx.companyId), { frame: true });
    return {
      shown: settings.can?.assistant === true && settings.assistant?.getting_started === true,
      skipped: settings.assistant?.skipped ?? [],
      canManage: settings.can?.manage === true,
      // The tax number every invoice carries, and the VAT number of a company registered for VAT.
      taxOnFile: Boolean(settings.tin) && (!settings.vat_registered || Boolean(settings.vat_number)),
      may: settings.can?.assistant_may ?? [],
      assistant: settings.can?.assistant === true,
    };
  } catch (error) {
    if (error instanceof ApiError) return none;
    throw error;
  }
}

/**
 * Whether the opening balances are in (the opening entry, or an open invoice, bill or credit brought in from the old
 * books) and whether this person may enter them; null for a role that does not see them. Asked for only while
 * Getting started is shown, and inside its own part of the page, so the Overview does not wait for it.
 */
export async function getOpeningState(): Promise<{ entered: boolean; canEnter: boolean; locked: boolean; canLock: boolean; takePart: boolean } | null> {
  await connection();
  if (isDemoMode()) return null;
  try {
    const opening = await withApi((ctx) => ledgerly.openingBalances(ctx), { frame: true });
    return { entered: opening.journal_entry !== null || (opening.documents?.length ?? 0) > 0 || (opening.credits?.length ?? 0) > 0, canEnter: opening.can.enter,
      // 168: locked for good, who may lock them now, and whether the role enters or locks them at all (locked or not).
      locked: Boolean(opening.locked), canLock: opening.can.lock === true, takePart: opening.can.take_part ?? opening.can.enter };
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

export async function getCompanyToday(): Promise<string> {
  return (await getCompanyDay()).today;
}

/** Today in the company's time zone, the calendar its dates are shown in and how it writes them, from one settings request. */
export async function getCompanyDay(): Promise<{ today: string; calendar: CompanySettings["calendar"]; dateFormat: DatePrefs["dateFormat"]; timezone: string; amountsAre?: TaxMode; formContent?: FormContent; baseCurrency?: string; vatRegistered?: boolean; canApproveInvoices?: boolean; canApproveBills?: boolean; canAdjustStock?: boolean; openingLocked?: boolean; missingContact?: boolean; deliveryNotes?: boolean; canSeeBalances?: boolean; assistant?: boolean; assistantMay?: string[]; assistantOnDevice?: boolean; assistantQuestions?: boolean }> {
  await connection();
  if (isDemoMode()) return { today: todayIn(demoCompanySettings.timezone), calendar: demoCompanySettings.calendar, dateFormat: pickDateFormat(demoCompanySettings.date_format), timezone: demoCompanySettings.timezone, baseCurrency: demoCompanySettings.base_currency, vatRegistered: demoCompanySettings.vat_registered, assistant: true, assistantMay: ["*"] };
  try {
    // As part of the frame: this runs on every page, the security page included, so it must never send there.
    const settings = await withApi((ctx) => settingsOf(ctx.token, ctx.companyId), { frame: true });
    return { today: todayIn(settings.timezone), calendar: settings.calendar, dateFormat: pickDateFormat(settings.date_format), timezone: settings.timezone, amountsAre: settings.amounts_are, formContent: settings.form_content, baseCurrency: settings.base_currency, vatRegistered: settings.vat_registered,
      canApproveInvoices: settings.can?.approve_invoices, canApproveBills: settings.can?.approve_bills, canAdjustStock: settings.can?.adjust_stock,
      openingLocked: Boolean(settings.opening_locked_at),   // 168: a new product's stock comes in by bill or stock count
      canSeeBalances: settings.can?.see_balances === true,   // 160: who sees an account's balance when choosing it
      deliveryNotes: settings.delivery_notes === true,   // 153: Sales › Delivery notes in the menu
      assistant: settings.can?.assistant === true,   // Help in the top bar: on for the deployment and the company, and the role has it
      assistantMay: settings.can?.assistant_may ?? [],   // what the role may do: a guided tour is offered only for those
      assistantOnDevice: settings.can?.assistant_on_device === true,   // the panel may offer the AI built into the browser
      assistantQuestions: settings.can?.assistant_questions === true,   // 166: unanswered questions are kept for the guide
      // A company from before the tax number and phone were required: Home asks for them.
      missingContact: !settings.tin || !settings.phone };
  } catch (error) {
    // Refused (a role without company.view, an owner still to set up an authenticator): the defaults (Gregorian,
    // DD/MM/YYYY); sign-in and company redirects pass through. A page's own data still sends where it must.
    if (error instanceof ApiError) return { today: todayIn(), calendar: "gregorian", dateFormat: DEFAULT_DATE_PREFS.dateFormat, timezone: "" };
    throw error;
  }
}

/** The currency the books are kept in ("ETB"), to say what a balance is in; empty when the settings cannot be read. */
export async function getBaseCurrency(): Promise<string> {
  return (await getCompanyDay()).baseCurrency ?? "";
}

/** How the company writes dates: its calendar and date format (Settings). */
export async function getDatePrefs(): Promise<DatePrefs & { timezone: string }> {
  const { calendar, dateFormat, timezone } = await getCompanyDay();
  return { calendar, dateFormat, timezone };
}

/** One date the company's way, for a notice after saving ("Reconciled to 27/11/2026"). */
export async function companyDate(iso: string | null | undefined): Promise<string> {
  return (await getDateFormatter()).date(iso);
}

/**
 * A page's date writers, in the company's format: `date("2026-11-27")` → "27/11/2026"; `at(timestamp)` → the date
 * and time in the company's time zone.
 */
export async function getDateFormatter(): Promise<{ date: (iso: string | null | undefined, empty?: string) => string; at: (ts: string | null | undefined) => string; prefs: DatePrefs }> {
  const p = await getDatePrefs();
  return { date: (iso, empty) => formatDate(iso, p, empty), at: (ts) => formatDateTime(ts, p, p.timezone), prefs: p };
}

export async function getShellContext(): Promise<ShellContext> {
  await connection();
  if (isDemoMode()) {
    return {
      companyName: demoCompany.legal_name,
      companyNote: `${demoCompany.city} · ${demoCompany.base_currency} · VAT registered`,
      userName: "Hana Bekele",
      demo: true,
      demoSession: false,
      companies: [{ id: demoCompany.id, name: demoCompany.trading_name }],
      companyId: demoCompany.id,
      organisationId: null,
    };
  }
  const { name, companyId, demo } = await getSession();
  const { data } = await withApi(({ token }) => companiesOf(token));
  const company: Company | undefined = data.find((c) => c.id === companyId);
  if (!company) redirect("/company/resume");   // the chosen company is not on the person's list any more
  // The demo was started fresh by its owner: everyone in the demo goes on in the new demo company.
  if (demo && company.status === "archived" && data.some((c) => c.status !== "archived")) redirect("/demo-company");
  return {
    companyName: company.trading_name ?? company.legal_name,
    companyNote: company.base_currency,
    userName: name ?? "",
    demo: false,
    demoSession: Boolean(demo),
    // Earlier demo companies are not listed in the demo.
    companies: data.filter((c) => !(demo && c.status === "archived")).map((c) => ({ id: c.id, name: c.trading_name ?? c.legal_name, archived: c.status === "archived" })),
    companyId: company.id,
    organisationId: company.organisation_id,
  };
}

/** 119: the company's budgets and the fiscal years one may be made for; null in the demo, which keeps none. */
export async function getBudgets(): Promise<{ data: BudgetSummary[]; years: FiscalYearOption[]; can: { manage: boolean } } | null> {
  await connection();
  if (isDemoMode()) return null;
  return withApi((ctx) => ledgerly.budgets(ctx));
}

/** 119: one budget with its amounts; null in the demo or when it is not the company's. */
export async function getBudget(id: string): Promise<Budget | null> {
  await connection();
  if (isDemoMode() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    return await withApi((ctx) => ledgerly.budget(id, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** 119: the income and expense accounts a budget is for, archived ones too (a budget may still name one), by code. */
export async function getBudgetAccounts(): Promise<Account[]> {
  await connection();
  if (isDemoMode()) return [];
  const { data } = await withApi((ctx) => shared.accounts(ctx));
  return data.filter((a) => a.type === "income" || a.type === "expense").sort((a, b) => a.code.localeCompare(b.code));
}

/*
 * Report an issue (API schema 127). Whether the button is offered here and how many of one's reports wait to be
 * checked; never for the shared demo accounts (they cannot send). Then the person's own reports (My reports).
 */
export async function getIssueStatus(): Promise<IssueStatusSummary | null> {
  await connection();
  if (isDemoMode()) return null;
  const { token, companyId, demo } = await getSession();
  if (!token || !companyId || demo) return null;
  return api<IssueStatusSummary>("issue-reports/status", { token, companyId }).catch(() => null);
}
export const getIssueReports = (group: IssueGroup): Promise<IssueReportList | null> =>
  statement((ctx) => api<IssueReportList>("issue-reports", { ...ctx, query: { group } }));
export async function getIssueReport(id: string): Promise<IssueReport | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    return await statement((ctx) => api<IssueReport>(`issue-reports/${encodeURIComponent(id)}`, ctx));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** One of the person's companies, as the company chooser lists it. */
export interface YourCompany { id: string; name: string; currency: string; country: string; role: string | null; archived: boolean; organisationId: string }

export interface YourCompanies {
  /** The company open in this browser, if one is (none just after signing in with several). */
  current: string | null;
  companies: YourCompany[];
  /** What needs attention in each company still in use, read under that company's own id. */
  health: Map<string, Promise<CompanyHealth>>;
  userName: string;
  /** A shared demo account adds no company. */
  demoSession: boolean;
}

/**
 * The company chooser (lib/practice): the person's companies, the one open in this browser, and for each company still
 * in use a promise of what needs attention there, each read by its own request under that company's id (AT_ONCE at a
 * time), so the page is drawn at once and each card fills in as its company answers. Archived companies are listed
 * without. Needs a session but no company: it is where a person with several companies chooses one, so it never sends
 * anyone to choose again (/company/resume).
 */
export async function getYourCompanies(): Promise<YourCompanies> {
  await connection();
  if (isDemoMode()) {
    const only: YourCompany = { id: demoCompany.id, name: demoCompany.trading_name ?? demoCompany.legal_name, currency: demoCompany.base_currency,
      country: demoCompany.country_code, role: "owner", archived: false, organisationId: "" };
    return { current: only.id, companies: [only], health: new Map([[only.id, Promise.resolve<CompanyHealth>({ state: "read", items: [] })]]), userName: "Hana Bekele", demoSession: false };
  }
  const { token, companyId, demo, name } = await getSession();
  if (!token) redirect("/sign-in");
  let data: Company[];
  try {
    data = (await companiesOf(token)).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in?reason=ended");
    throw error;
  }
  const companies = data.filter((c) => !(demo && c.status === "archived"))
    .map((c): YourCompany => ({ id: c.id, name: c.trading_name ?? c.legal_name, currency: c.base_currency, country: c.country_code, role: c.role ?? null,
      archived: c.status === "archived", organisationId: c.organisation_id }));
  const live = companies.filter((c) => !c.archived);
  const read = limited(live.map((c) => () => ledgerly.assistInsights({ token, companyId: c.id })
    .then((r): CompanyHealth => ({ state: "read", items: r.data }), healthOfError)), AT_ONCE);
  const current = companyId && companies.some((c) => c.id === companyId) ? companyId : null;
  return { current, companies, health: new Map(live.map((c, i) => [c.id, read[i]])), userName: name ?? "", demoSession: Boolean(demo) };
}

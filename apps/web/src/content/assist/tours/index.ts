import { stepFor, type Tour } from "@/lib/assist/tours";
import { balanceSheet } from "./balance-sheet";
import { bankDeposit } from "./bank-deposit";
import { bankRules } from "./bank-rules";
import { cashFlow } from "./cash-flow";
import { cashSale } from "./cash-sale";
import { creditNote } from "./credit-note";
import { customerRefund } from "./customer-refund";
import { customerStatements } from "./customer-statements";
import { expenseClaim } from "./expense-claim";
import { fixedAsset } from "./fixed-asset";
import { generalLedger } from "./general-ledger";
import { importStatement } from "./import-statement";
import { inviteTeam } from "./invite-team";
import { journalEntry } from "./journal-entry";
import { monthEndClose } from "./month-end-close";
import { newAccount } from "./new-account";
import { newBankAccount } from "./new-bank-account";
import { newBill } from "./new-bill";
import { newBudget } from "./new-budget";
import { newCustomer } from "./new-customer";
import { newInvoice } from "./new-invoice";
import { newProduct } from "./new-product";
import { newPurchaseOrder } from "./new-purchase-order";
import { newQuote } from "./new-quote";
import { newSalesOrder } from "./new-sales-order";
import { newSupplier } from "./new-supplier";
import { numbering } from "./numbering";
import { openingBalances } from "./opening-balances";
import { orderToInvoice } from "./order-to-invoice";
import { paySupplier } from "./pay-supplier";
import { payablesAgeing } from "./payables-ageing";
import { periodLock } from "./period-lock";
import { profitAndLoss } from "./profit-and-loss";
import { quoteToInvoice } from "./quote-to-invoice";
import { receivablesAgeing } from "./receivables-ageing";
import { receiveGoods } from "./receive-goods";
import { receivePayment } from "./receive-payment";
import { reconcileBank } from "./reconcile-bank";
import { recordExpense } from "./record-expense";
import { recurringInvoice } from "./recurring-invoice";
import { recurringJournal } from "./recurring-journal";
import { stockCount } from "./stock-count";
import { taxRates } from "./tax-rates";
import { transfer } from "./transfer";
import { trialBalance } from "./trial-balance";
import { vatReturn } from "./vat-return";

/** Every guided tour, by area, in the order they are listed. One file each; add a tour here and its test will say what it lacks. */
export const TOURS: readonly Tour[] = [
  // Sales
  newInvoice, receivePayment, newQuote, quoteToInvoice, newSalesOrder, orderToInvoice, cashSale, creditNote, customerRefund, recurringInvoice, newCustomer, customerStatements,
  // Purchases
  newBill, paySupplier, recordExpense, newPurchaseOrder, receiveGoods, expenseClaim, newSupplier,
  // Banking
  newBankAccount, importStatement, bankRules, reconcileBank, transfer, bankDeposit,
  // Inventory
  newProduct, stockCount,
  // Accounting
  journalEntry, recurringJournal, newAccount, openingBalances, fixedAsset, newBudget, periodLock, monthEndClose,
  // Tax
  taxRates, vatReturn,
  // Reports
  profitAndLoss, balanceSheet, cashFlow, trialBalance, generalLedger, receivablesAgeing, payablesAgeing,
  // Settings
  inviteTeam, numbering,
];

export const tourById = (id: string): Tour | null => TOURS.find((t) => t.id === id) ?? null;

/** The tours a person may be offered: those their role can do. */
const offered = (may: readonly string[]) => TOURS.filter((t) => may.includes(t.may) || may.includes("*"));

/** The tour that shows what a piece of the guide describes, if the person's role can do it. */
export const tourForSection = (sectionId: string, may: readonly string[]): Tour | null => offered(may).find((t) => t.section === sectionId) ?? null;

/** The tours that have a step on a page of the app: those that start there, and those that go on to it (one record's page). */
export const toursOnPage = (pathname: string, may: readonly string[]): Tour[] => offered(may).filter((t) => stepFor(t, pathname) >= 0);

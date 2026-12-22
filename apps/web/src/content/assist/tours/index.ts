import type { Tour } from "@/lib/assist/tours";
import { journalEntry } from "./journal-entry";
import { newBill } from "./new-bill";
import { newInvoice } from "./new-invoice";
import { paySupplier } from "./pay-supplier";
import { profitAndLoss } from "./profit-and-loss";
import { receivePayment } from "./receive-payment";
import { recordExpense } from "./record-expense";
import { taxRates } from "./tax-rates";
import { trialBalance } from "./trial-balance";
import { vatReturn } from "./vat-return";

/** Every guided tour, in the order they are listed. One file each; add a tour here and its test will say what it lacks. */
export const TOURS: readonly Tour[] = [
  newInvoice, receivePayment, newBill, paySupplier, recordExpense, journalEntry, profitAndLoss, trialBalance, taxRates, vatReturn,
];

export const tourById = (id: string): Tour | null => TOURS.find((t) => t.id === id) ?? null;

/** The tours a person may be offered: those their role can do. */
const offered = (may: readonly string[]) => TOURS.filter((t) => may.includes(t.may) || may.includes("*"));

/** The tour that shows what a piece of the guide describes, if the person's role can do it. */
export const tourForSection = (sectionId: string, may: readonly string[]): Tour | null => offered(may).find((t) => t.section === sectionId) ?? null;

/** The tours that start on a page of the app. */
export const toursOnPage = (pathname: string, may: readonly string[]): Tour[] => offered(may).filter((t) => t.start.split(/[?#]/)[0] === pathname);

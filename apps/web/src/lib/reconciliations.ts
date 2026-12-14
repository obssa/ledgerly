import type { Cell } from "./csv";
import type { Reconciliation, ReconciliationChange, ReconciliationChangedMark, ReconciliationLine, ReconciliationRow } from "./api";
import { parse, toString } from "./decimal";
import { entryLabel } from "./journal";
import { typeLabel } from "./transactionColumns";

/*
 * Reconciliation reports (Module 5): where they are found, what their statuses are called, and the rows a report and
 * the list of reports give a CSV or Excel file (lib/report-exports.ts) — the same figures the pages show. Amounts stay
 * the decimal strings the API gives; a total is added in whole cents.
 */

export const RECONCILIATIONS = "/banking/reconciliations";

/** 150: the report of changes to reconciled transactions, across accounts. */
export const RECONCILIATION_CHANGES = "/banking/reconciliations/changes";

/**
 * What a change did to the reconciliation. Carried: the transaction was edited and its bank side stayed as it was, so
 * the tick moved with it and the reconciliation agrees as before. Released: the bank side changed, or the transaction
 * was voided or reversed, and it came off.
 */
export const CHANGE_KIND = { carried: "Still reconciled", released: "Came off" } as const;
export type ChangeKind = keyof typeof CHANGE_KIND;
export const isChangeKind = (v: unknown): v is ChangeKind => typeof v === "string" && Object.hasOwn(CHANGE_KIND, v);

/** The report of changes, narrowed: only the fields that are set ride in the address. */
export function reconciliationChangesHref(q: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString();
  return query ? `${RECONCILIATION_CHANGES}?${query}` : RECONCILIATION_CHANGES;
}

/** "Changed after it was completed: 3 changes, 2 came off, net −35.00" as a short line for a list or a banner. */
export function changedSummary(c: ReconciliationChangedMark, amount: (v: string) => string = (v) => v): string {
  const changes = `${c.count} change${c.count === 1 ? "" : "s"}`;
  const off = c.released === 0 ? "none came off" : `${c.released} came off`;
  return `${changes}, ${off}, net difference ${amount(c.difference)}`;
}

export const RECONCILIATION_STATUS = { draft: "In progress", completed: "Reconciled", undone: "Undone" } as const;
export type ReconciliationStatus = keyof typeof RECONCILIATION_STATUS;

export const isReconciliationStatus = (v: unknown): v is ReconciliationStatus => typeof v === "string" && Object.hasOwn(RECONCILIATION_STATUS, v);

/** One reconciliation's page: the workspace while in progress, its report once finished. */
export const reconciliationHref = (accountId: string, id: string) => `/banking/${encodeURIComponent(accountId)}/reconcile/${encodeURIComponent(id)}`;

/** An account's reconcile page: where the next reconciliation is started. */
export const reconcileHref = (accountId: string) => `/banking/${encodeURIComponent(accountId)}/reconcile`;

/** The list, narrowed: only the fields that are set ride in the address. */
export function reconciliationsHref(q: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString();
  return query ? `${RECONCILIATIONS}?${query}` : RECONCILIATIONS;
}

/** A moment as PostgreSQL writes it ("2026-11-29 07:15:09.123+00") as the ISO moment it is, so a file shows it the company's way. */
export function isoMoment(v: string | null | undefined): string | null {
  if (!v) return null;
  return /^\d{4}-\d\d-\d\d \d/.test(v) ? v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00") : v;
}

const sum = (lines: readonly ReconciliationLine[]) => toString(lines.reduce((t, l) => t + parse(l.amount), 0n));

const LINE_HEAD: Cell[] = ["Date", "Type", "No.", "What", "Who", "Amount"];

const lineRow = (l: ReconciliationLine): Cell[] => [l.date, typeLabel(l.type ?? l.source_type), l.number ?? entryLabel({ number: l.entry }), l.memo, l.contact, l.amount];

/**
 * A finished reconciliation's report as rows: the summary (account, statement date, balances, who completed it and
 * when), then what was cleared, then what is in the books and not yet on the statement, each with its total.
 */
export function reconciliationReportRows(r: Reconciliation): Cell[][] {
  const cleared = r.cleared ?? [];
  const outstanding = r.outstanding ?? [];
  const pad = (label: string, value: Cell): Cell[] => [label, value, null, null, null, null];
  return [
    ["Summary", "", "", "", "", ""],
    pad("Account", `${r.account.code} ${r.account.name}`),
    pad("Currency", r.account.currency),
    pad("Statement ends", r.statement_date),
    pad("Status", RECONCILIATION_STATUS[r.status]),
    pad("Opening balance", r.opening ?? r.opening_balance),
    pad("Cleared in", r.cleared_in ?? "0.00"),
    pad("Cleared out", r.cleared_out ?? "0.00"),
    pad("Statement ending balance", r.ending ?? r.ending_balance),
    pad("Not yet on the statement", r.outstanding_total ?? "0.00"),
    pad("Balance in the books", r.book_balance ?? "0.00"),
    pad("Completed by", r.completed_by ?? null),
    pad("Completed on", isoMoment(r.completed_at)),
    ...(r.status === "undone" ? [pad("Undone on", isoMoment(r.undone_at)), pad("Why it was undone", r.undo_reason)] : []),
    [],
    [`Cleared (${cleared.length})`],
    LINE_HEAD,
    ...cleared.map(lineRow),
    ["Total cleared", null, null, null, null, sum(cleared)],
    [],
    [`In the books, not yet on the statement (${outstanding.length})`],
    LINE_HEAD,
    ...outstanding.map(lineRow),
    ["Total not yet on the statement", null, null, null, null, r.outstanding_total ?? sum(outstanding)],
    // 150: what confirmed changes did to it since it was completed; the figures above are as it was completed.
    ...(r.changes?.length ? [[], [`Changes after it was completed (${r.changes.length})`], ...reconciliationChangeRows(r.changes, false),
      ["Net difference", null, null, null, null, null, null, null, null, r.changed?.difference ?? sumChanges(r.changes)]] : []),
  ];
}

const sumChanges = (changes: readonly ReconciliationChange[]) => toString(changes.reduce((t, c) => t + parse(c.difference), 0n));

/**
 * Changes as rows, oldest or newest first as given: when, the transaction, what it did to the reconciliation, the
 * date and amount it was reconciled with, what they are now, the difference, who and why. Across accounts the account
 * and the reconciliation's statement date lead each row.
 */
export function reconciliationChangeRows(changes: readonly ReconciliationChange[], acrossAccounts: boolean): Cell[][] {
  const head: Cell[] = ["Changed on", "Type", "No.", "What", "Effect", "Was dated", "Was", "Now dated", "Now", "Difference", "By", "Why"];
  const row = (c: ReconciliationChange): Cell[] => [isoMoment(c.at), typeLabel(c.source?.type ?? "manual"), c.number, c.memo, CHANGE_KIND[c.kind],
    c.old.date, c.old.amount, c.new?.date ?? null, c.new?.amount ?? null, c.difference, c.by, c.reason];
  if (!acrossAccounts) return [head, ...changes.map(row)];
  return [["Account code", "Account", "Currency", "Statement ends", ...head],
    ...changes.map((c): Cell[] => [c.account.code, c.account.name, c.account.currency, c.reconciliation.statement_date, ...row(c)])];
}

/** The list of reconciliations as rows, one per statement, as the page shows them. */
export function reconciliationListRows(rows: readonly ReconciliationRow[]): Cell[][] {
  return [
    ["Account code", "Account", "Currency", "Statement ends", "Status", "Opening balance", "Cleared in", "Cleared out", "Statement ending balance",
      "Not yet on the statement", "Balance in the books", "Completed by", "Completed on", "Note", "Changes after completion", "Net difference of the changes"],
    ...rows.map((r): Cell[] => [r.account?.code ?? null, r.account?.name ?? null, r.account?.currency ?? null, r.statement_date, RECONCILIATION_STATUS[r.status],
      r.opening_balance, r.cleared_in, r.cleared_out, r.ending_balance, r.outstanding_total, r.book_balance, r.completed_by, isoMoment(r.completed_at), r.undo_reason,
      r.changed?.count ?? null, r.changed?.difference ?? null]),
  ];
}

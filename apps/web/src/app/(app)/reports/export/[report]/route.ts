import { filterChips, filterFields, filterNames, exportFilters, isFilterReport, pickFilters } from "@/lib/reportFilters";
import { pickSource } from "@/lib/journalSources";
import { COMPARE_FIELDS } from "@/lib/compare";
import { formatDate, formatDateTime, pickDateFormat } from "@/lib/dates";
import { ApiError, ledgerly } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { getFilterChoices, getReportPeriod } from "@/lib/data";
import { asOfLabel, rangeLabel } from "@/lib/periods";
import { EXPORTABLE, exportBasis, exportRows, reportTitle, type ExportableReport } from "@/lib/report-exports";
import { exportFileName, footerRows, headerRows, preparedLabel, type ReportIdentity } from "@/lib/reportHeader";
import { isDate } from "@/lib/reports";
import { getSession } from "@/lib/session";
import { toXlsx } from "@/lib/xlsx";

/*
 * Module 10: a report as a CSV file, or with ?format=xlsx as an Excel workbook (src/lib/xlsx.ts). The report is read from
 * the API under the person's own session (so their role decides what they get), and the export is recorded in the audit
 * log before the file is handed over (who, when, which report, which period, how many rows). The file opens with the
 * report's header (company, report, period, filters) and ends with its footer (basis, currency, when it was prepared;
 * who exported it is in the audit log, not on the file), as on screen and on paper (lib/reportHeader.ts). A UTF-8 byte order mark lets spreadsheets read Amharic names.
 */

export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }): Promise<Response> {
  const { report } = await params;
  if (!(EXPORTABLE as readonly string[]).includes(report)) return new Response("No such report.", { status: 404 });
  const { token, companyId } = await getSession();
  if (!token || !companyId) return new Response("Sign in to export reports.", { status: 401 });
  const ctx = { token, companyId };
  const q = new URL(request.url).searchParams;
  const word = (n: string) => (/^[a-z_]{1,20}$/.test(q.get(n) ?? "") ? (q.get(n) as string) : undefined);
  const uuid = (n: string) => (/^[0-9a-f-]{36}$/.test(q.get(n) ?? "") ? (q.get(n) as string) : undefined);
  const id = uuid("account_id");
  const format = q.get("format") === "xlsx" ? "xlsx" : "csv";

  try {
    // The period as the page had it: a preset ("All dates", "Last month") or dates (lib/periodParams.ts).
    const [period, settings] = await Promise.all([getReportPeriod(Object.fromEntries(q.entries())), ledgerly.companySettings(ctx).catch(() => null)]);
    // The basis of the figures and of the footer alike: the one asked for, else the company's default (lib/report-exports.ts).
    const basis = exportBasis(report as ExportableReport, q.get("basis"), q.get("by"), settings?.accounting_basis);
    // The trial balance for a period (mode=period) is a report of a period, like the general ledger.
    const tbPeriod = report === "trial-balance" && q.get("mode") === "period";
    const pointInTime = !tbPeriod && ["balance-sheet", "trial-balance", "ar-ageing", "ap-ageing", "stock-ageing", "inventory-valuation", "cash-forecast", "unrealized-gains", "reconciliation", "payables-receivables-check"].includes(report);
    const asOf = isDate(q.get("as_of")) ? (q.get("as_of") as string) : (period.picked.to ?? period.ctx.today);
    const options = { kind: word("kind"), group: word("group"), account_id: id, action: word("action"), user_id: uuid("user_id"), warehouse_id: uuid("warehouse_id"),
      rows: word("rows"), columns: word("columns"), measure: word("measure"), account_type: word("account_type"),
      project_id: uuid("project_id"), location_id: uuid("location_id"), class_id: uuid("class_id"),
      // A transaction report's Customize choices (each checked against its own list in lib/transactionColumns.ts).
      cols: /^[a-z_,]{1,400}$/.test(q.get("cols") ?? "") ? (q.get("cols") as string) : undefined, sort: word("sort"), dir: word("dir"), status: word("status"),
      // The ageing's view and periods (lib/ageing.ts checks the ranges).
      view: word("view"), source: pickSource(q.get("source")), by: word("by"), pct: q.get("pct") === "1" ? "1" : undefined,
      // The profit and loss as the page had it: its comparison and basis; an open period ("All dates") has none to compare with.
      compare: ["year", "quarter", "month"].includes(q.get("compare") ?? "") ? (q.get("compare") as string) : undefined, basis: basis ?? undefined,
      open: period.picked.from && period.picked.to ? undefined : "1",
      // The cash flow method, the forecast's weeks, and a statement's customer or supplier (loaded by the API through the company).
      method: q.get("method") === "direct" ? "direct" : undefined, weeks: /^\d{1,2}$/.test(q.get("weeks") ?? "") ? (q.get("weeks") as string) : undefined,
      contact_id: uuid("contact_id"), reconciliation_id: uuid("reconciliation_id"), interval: /^\d{1,3}$/.test(q.get("interval") ?? "") ? (q.get("interval") as string) : undefined,
      periods: /^\d{1,2}$/.test(q.get("periods") ?? "") ? (q.get("periods") as string) : undefined,
      // The ageing detail narrowed to one column (lib/ageing.ts checks it against the ageing's own periods).
      age: /^[a-z0-9_]{1,20}$/.test(q.get("age") ?? "") ? (q.get("age") as string) : undefined,
      // Budget vs actuals (119): the budget, its periods (1 to 12), one location, class or project, by month.
      budget_id: uuid("budget_id"), dimension_id: uuid("dimension_id"), months: q.get("months") === "1" ? "1" : undefined,
      // The trial balance's account codes and folded parents (lib/trialTree.ts checks each code); a ledger with sub-accounts.
      codes: q.get("codes") === "hide" ? "hide" : undefined, collapse: /^[A-Za-z0-9._,-]{1,400}$/.test(q.get("collapse") ?? "") ? (q.get("collapse") as string) : undefined,
      subs: q.get("subs") === "1" ? "1" : undefined, mode: tbPeriod ? "period" : undefined,
      from_period: /^(?:[1-9]|1[0-2])$/.test(q.get("from_period") ?? "") ? (q.get("from_period") as string) : undefined,
      to_period: /^(?:[1-9]|1[0-2])$/.test(q.get("to_period") ?? "") ? (q.get("to_period") as string) : undefined,
      // The comparisons as the page had them (lib/compare.ts reads them; dates as stored or typed the company's way).
      ...Object.fromEntries(COMPARE_FIELDS.map((k) => [k, /^[A-Za-z0-9_./-]{1,40}$/.test(q.get(k) ?? "") ? (q.get(k) as string) : undefined])) };
    // A report with the Filter bar (lib/reportFilters.ts): exactly the filters it takes, read as its page reads them, so the
    // file is the list as seen; the export is recorded with them.
    if (isFilterReport(report)) {
      for (const k of filterFields(report)) delete (options as Record<string, unknown>)[k];
      Object.assign(options, exportFilters(report, q));
    }
    const cq = Object.fromEntries([...COMPARE_FIELDS, "compare", "pct", "fx"].flatMap((k) => (/^[A-Za-z0-9_./-]{1,40}$/.test(q.get(k) ?? "") ? [[k, q.get(k) as string]] : [])));
    const { rows, heading, period: periodText, currency: ownCurrency } = await exportRows(report as ExportableReport,
      { from: period.from, to: period.to, as_of: asOf, ...options, cq, periodCtx: period.ctx, calendar: period.ctx.calendar, dateFormat: period.ctx.dateFormat }, ctx);
    await ledgerly.recordExport({
      report, format, ...(pointInTime ? { as_of: asOf } : { from: period.from, to: period.to }),
      options: Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)), rows: Math.max(0, rows.length - 1),
    }, ctx);

    const calendar = { calendar: settings?.calendar ?? period.ctx.calendar, dateFormat: settings?.date_format ?? period.ctx.dateFormat };
    const title = heading ?? reportTitle(report as ExportableReport, options);
    // The filters in words under the period, as the page's header and its printout say them.
    const chosen = isFilterReport(report) ? pickFilters(report, Object.fromEntries([...new Set(q.keys())].map((k) => [k, q.getAll(k)]))) : {};
    const filters = Object.keys(chosen).length && isFilterReport(report) ? filterChips(chosen, filterNames(await getFilterChoices())).map((c) => c.label) : [];
    const identity: ReportIdentity = {
      company: settings?.trading_name || settings?.legal_name || "Evenbooks", legalName: settings?.legal_name ?? null,
      title,
      period: periodText ?? (pointInTime ? asOfLabel(asOf, calendar) : rangeLabel(period.picked, calendar)),
      filters,
      basis,
      currency: ownCurrency !== undefined ? ownCurrency : settings?.base_currency ?? null,
      prepared: preparedLabel(new Date(), settings?.timezone || "Africa/Addis_Ababa", calendar),
    };
    const top = headerRows(identity);
    // Dates the company's way (Settings, Date format): a moment as its date and time in the company's time zone; a
    // day as text in a CSV, and as a real date in Excel (shown in the same format) unless the calendar is Ethiopian,
    // which Excel cannot show.
    const prefs = { calendar: calendar.calendar, dateFormat: pickDateFormat(calendar.dateFormat) };
    const dated = rows.map((row) => row.map((v) => {
      if (typeof v !== "string") return v;
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return formatDateTime(v, prefs, settings?.timezone, "", true);
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return format === "xlsx" && prefs.calendar === "gregorian" ? v : formatDate(v, prefs);
      return v;
    }));
    const sheet = [...top, ...dated, ...footerRows(identity)];
    const file = exportFileName(identity, format);
    // A plain-ASCII name for old browsers, the real one (en dashes, Amharic) for the rest (RFC 6266).
    const disposition = `attachment; filename="${file.replace(/[^\x20-\x7e]/g, "-").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(file)}`;
    if (format === "xlsx") {
      const workbook = toXlsx(title, sheet, top.length, prefs.dateFormat);
      return new Response(workbook.buffer as ArrayBuffer, {
        headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": disposition, "Cache-Control": "no-store" },
      });
    }
    return new Response(`﻿${toCsv(sheet)}`, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": disposition, "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) return new Response(error.message, { status: error.status });
    throw error;
  }
}

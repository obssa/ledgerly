// Two things the books promise, clicked through in a real browser against the real API (CI job "edits"), in the demo
// company's books (php artisan ledgerly:demo-setup), signed in as its owner:
//
//   A. An edit is not a reversal. A posted journal, invoice, bill or cash sale that is edited keeps its number and shows the new
//      figures once: in its own page, the journal list, the general ledger, the statement and the bin card. Only an
//      explicit Reverse shows a reversal.
//   B. Payables as open items. A journal line on Accounts payable goes on one supplier's account, not applied; it shows
//      as such on the journal, the ageing and the supplier, is applied to a bill from Pay bills and un-applied again;
//      and the Payables and receivables check opens.
//   C. A change asked first. An expense on a reconciled bank account, and an invoice dated in closed books, edited by
//      the owner: the pop-up comes first, Cancel leaves everything as it was, "Yes, edit it" saves; the reconciliation
//      keeps its figures and lists the change, and the books are closed again after the edit.
//   D. A bill on any account. A cost accrued by journal on 2100 Accrued expenses, then billed on 2100: the account
//      offered under Liabilities, the accrual cleared in the general ledger, the cost on 6500 once.
//   E. The opening balances, finished and locked (168). A bill from the old books brought in, then the lock with
//      Opening balance equity moved to Retained earnings: the page is read-only, a journal dated on the conversion
//      date is refused with the reason, and the bill is still paid. A lock is for good: run before C, whose closed
//      books would refuse the bill and its payment, and after A, B and D, which it would not change.
//   F. Closing a form. A form opened from a list, and one opened from a customer: Close at the top right of the header
//      bar goes back to the page it was opened from, and the side menu is there at once, every time (27 Dec 2026: the
//      router keeps the pages just left in the document, hidden, and the closed form kept the menu away).
//   G. A phone nobody typed. A new customer added without a phone: the phone field is empty as the form opens, after a
//      click in it, after another country is picked, after only a country's code is typed and left, and on the saved
//      customer's page (27 Dec 2026: the field used to fill "+251 " in by itself, as if a number had been entered).
//   H. A line below zero (27 Dec 2026). An invoice with a line of −200.00: the line says what it takes off, the totals
//      follow as it is typed, a total below zero is refused on the form with Save off, and the saved invoice shows the
//      same subtotal and total as the form did.
//   I. Allocated against received (27 Dec 2026). A payment for an invoice of its own: the amount follows what is
//      settled until it is typed; more received than settled is amber and needs the tick (Keep … as a credit), which
//      clears when more is left over; more settled than received, or than the invoice owes, is red; Save and close
//      stays off until it is right, and the payment saved with the tick keeps the rest as the customer's credit. Run
//      before C, whose closed books would refuse the payment.
//   J. What is open for the name on a deposit line (28 Dec 2026). A customer with an open invoice chosen on a bank
//      deposit's other-money line: the note under it says what they owe, Receive against them opens a small payment
//      with the line's amount filled oldest first, and the payment recorded into undeposited funds is ticked on the
//      deposit in the line's place. The deposit is not saved. Run before C, whose closed books would refuse the payment.
//   K. Import lines on a journal (30 Dec 2026). A CSV file chosen in the pop-up from the title bar: its lines go on the
//      form with their accounts (by code, and by code and name), amounts, a supplier on Accounts payable and the memo;
//      an account not in the chart is left blank and said, with its line and row; then rows pasted from a spreadsheet
//      (tabs) are added after the lines kept. On a phone the button is there too. Nothing is saved.
//   L. Paying from an account in another currency (1 Jan 2027). A USD account opened, then a payment in ETB: the
//      account is greyed with the reason and a transfer link in the list, and a link under it; the transfer opens in a
//      new tab from that account, with its fields level with one another. No money moves.
//   M. The number typed is the number saved (1 Jan 2027). An expense given the person's own number: the form says it is
//      free, the expense is saved under it and the list finds it by it; the same number typed on the next expense, in
//      other letter case, is refused under the field as it is typed, and the button there puts the next in the
//      sequence back. The second expense is not saved. Run before C, whose closed books would refuse the expenses.
//      Posted, that expense then takes another number twice (M2): from More, Change number, and from its edit form
//      with the edit's reason; its page shows the new number, its Activity keeps each one it had, and the list finds
//      it by the new number and no longer by the first.
//      Another expense with a receipt number (M3) is found by either of its numbers, ours or the receipt's: from
//      the top bar's search, on the transaction list and in the general ledger, which show both.
//   N. Paying in another currency, unmistakable (2 Jan 2027). A USD bill paid from the birr bank account: Pay bills
//      opens on the dollar bills with each column naming its currency and a second Pay now column in birr; a birr
//      figure typed in the dollar column is said with the dollars it would be and a button that takes them; birr typed
//      in the birr column is turned into dollars, and that birr is what the bank pays, to the cent, with the rate
//      worked out from it. The line above the save bar says the payment in both currencies. Recorded, the bill falls
//      by the dollars, the bank by the birr typed, and the exchange loss is booked. Run before C.
//   O. Saving behaves the same on every document (2 Jan 2027). An expense dated in the locked opening balances is
//      saved, then refused when it is posted: it is kept as a draft under its number and its page says why; its date
//      put right from Edit draft, Save and close posts it under the same number. A credit note has Save draft beside
//      Save and close and no Save and new, and Save and close leaves it posted, with the invoice owing that much less.
//      Run before C.
//   P. The same three buttons on every entry form (2 Jan 2027). Each form's save bar has Save draft, Save and new and
//      Save and close, the last the main button, and says what saving does when that is more than posting. Save and
//      new posts an expense and opens the form again, empty, with the next number and a line that names the expense
//      saved and opens it. Run before C.
//   Q. The cards of lines can be minimised (2 Jan 2027). On a purchase order, Category details is minimised by its
//      title to one line with its count and amount, the other card stays as it was, what was typed is still there
//      when it is opened again, and the form remembers the choice when it is opened afresh. It saves nothing.
//   R. Tax withheld as a line (2 Jan 2027). On an expense, + Add withholding beside + Add line opens a Withholding
//      card with one line: the 3% tax chosen, the amount is 3% of the lines before tax; the totals show the line under
//      the Subtotal and end with what the supplier is paid; another amount typed stands, and Use it goes back to the
//      rate's. Saved and posted, the page shows the same rows and the entry credits withholding payable. Run before
//      C, whose closed books would refuse the expense.
//   S. A bank deposit out of scope of tax (2 Jan 2027), and the columns of its form (S2: Class taken off the deposit
//      form under Settings, Forms, and still on the journal entry; S3: a customer added from Received from). Amounts are, beside Add funds to this deposit, has the third
//      choice a document has: chosen, the Tax column goes and nothing is added to what is typed. The saved deposit
//      says it is out of scope of tax, shows no Tax column, and opens for an edit the same way. Run before C.
//   T. A currency with every amount (2 Jan 2027), also in a company with one: the code inside the deposit's cash
//      back field, in the Amount, Debit and Credit headings of the deposit, journal and invoice forms, before the
//      deposit's Total banked, and once under the title of a page whose figures are all in it. It saves nothing.
//   U. A report's toolbar (2 Jan 2027): on Profit and loss at 1280 by 800 the report's own heading is inside the
//      first screen; Period, Compare, Filter and View each open one panel, which runs the report with what was chosen
//      in all of them; on a phone no panel leaves the screen. It saves nothing.
//
// Unlike the walkthrough it writes: every step fills the forms and presses the buttons a person would. Each step stands
// on its own (a step that needs another says so and is skipped when that one failed), so one run reports everything
// that is wrong. A step that fails leaves OUT/<step>.png and OUT/<step>.html, and the run ends with exit 1.
//
//   BASE      the web app, e.g. http://localhost:3000
//   OUT       where the report and the failed steps' screenshots and pages go (default ./edits)
//   ONLY      steps to run, by the start of their name, separated by commas (e.g. "A1,B"), for a quicker run
//   WAIT_MS   how long one step of a page may take (default 60000)
//   PAUSE_MS  the pause after each page (default 1500): the API allows 300 requests a minute for one session
//
// The API must run with EINVOICE_FORCE_SANDBOX=false, as the workflow sets it: with the sandbox connector every invoice
// is registered with the tax authority the moment it is posted, and a registered invoice is corrected with a credit
// note, never edited. Without it the invoice and cash sale steps (A3, A5, A6) check that the page says so and are skipped.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "edits";
const only = (process.env.ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const WAIT = Number(process.env.WAIT_MS ?? 60_000);
const PAUSE = Number(process.env.PAUSE_MS ?? 1500);
mkdirSync(out, { recursive: true });

// What this run makes is told apart from the sample books, and from another run's, by this mark.
const stamp = Date.now().toString(36).toUpperCase();

// The sample books this leans on (apps/api/app/Domain/Identity/DemoSetup.php and the standard chart).
const BANK = /^1100 /;                       // Bank account
const PAYABLE = /^2000 /;                    // Accounts payable
const MARKETING = /^6500 /;                  // no sample entry is on it: the ledger check reads this run's lines only
const FUEL = /^6400 /;
const UTILITIES = /^6200 /;
const CUSTOMER = /^Addis Conference Centre$/;                // no credit limit, so no warning on its invoices
const STOCK_CUSTOMER = /^Tomoca Caf/;
const SERVICE = /^Coffee ceremony catering/;                 // a service at 6,500.00
const STOCK_ITEM = /^Roasted coffee, Yirgacheffe 1 kg/;      // a stock product at 1,150.00, kept in Bole roastery
const WAREHOUSE = /^Bole roastery$/;
const BILL_SUPPLIER = /^TotalEnergies Bole$/;
const OPEN_ITEM_SUPPLIER = "Ethiopian Electric Utility";     // has no bill in the sample, so what it is owed is this run's
const UUID = "[0-9a-f]{8}-[0-9a-f-]{27}";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
page.setDefaultTimeout(WAIT);
const started = Date.now();
const pathOf = () => new URL(page.url()).pathname;
// The pages opened before stay in the document, hidden, for the router to come back to (a form's fields and a list's
// rows are then there twice): only what shows counts. Buttons and links found by their role never include hidden ones.
const $ = (selector) => page.locator(`${selector} >> visible=true`);
const problems = [];
page.on("pageerror", (e) => problems.push(`page error on ${pathOf()}: ${String(e).slice(0, 200)}`));
// What the browser said and where it went, printed when a step fails.
const said = [];
page.on("console", (m) => { if (m.type() === "error") said.push(`error: ${m.text().slice(0, 200)}`); });
page.on("framenavigated", (f) => { if (f === page.mainFrame()) said.push(`at ${((Date.now() - started) / 1000).toFixed(1)}s now on ${new URL(f.url()).pathname}${new URL(f.url()).search}`); });
page.on("response", (r) => {
  const u = new URL(r.url());
  if (u.origin === new URL(base).origin && !u.pathname.startsWith("/_next/static") && r.status() >= 400) said.push(`${r.status()} ${r.request().method()} ${u.pathname}`);
});

// ---------- the pages ----------

/** A step that cannot be taken in these books: reported, not failed. */
class Skip extends Error {}

function check(ok, message) {
  if (!ok) throw new Error(message);
}

/** Waits until the page is quiet, then the pause that keeps the run under the API's rate limit. */
async function settle() {
  await page.waitForLoadState("networkidle", { timeout: 45_000 }).catch(() => {});
  await page.waitForTimeout(PAUSE);
}

/** The page is there. An error page once is the rate limit: a minute later it opens, or it is real. */
async function landed() {
  await settle();
  if (!(await page.getByText("This page didn't load").locator("visible=true").count())) return;
  await page.waitForTimeout(61_000);
  await page.reload({ waitUntil: "domcontentloaded" });
  await settle();
  check(!(await page.getByText("This page didn't load").locator("visible=true").count()), `${pathOf()} shows "This page didn't load" (twice, a minute apart)`);
}

async function open(to) {
  await page.goto(base + to, { waitUntil: "domcontentloaded" });
  await landed();
  check(!(await page.getByText("This page could not be found").locator("visible=true").count()), `${to} says the page could not be found`);
}

const tidy = (s) => s.replace(/\s+/g, " ").trim();
const textOf = async (locator) => tidy(await locator.innerText());
const mainText = () => textOf($("main").first());
/** What the page says in red, if anything: a refused save, a field that is wrong. */
const refusals = async () => (await $("main [role=alert]").allInnerTexts().catch(() => [])).map(tidy).filter(Boolean).join(" | ");

/** "ETB 1,400.00" or "−1,000.00" in cents. */
function cents(shown) {
  const m = /-?\d[\d,]*\.\d{2}/.exec(shown.replace(/−/g, "-").replace(/-\s+/g, "-"));
  if (!m) throw new Error(`no amount in "${shown}"`);
  const [whole, frac] = m[0].replace(/,/g, "").split(".");
  return Number(whole) * 100 + (whole.startsWith("-") ? -1 : 1) * Number(frac);
}
const money = (c) => `${c < 0 ? "−" : ""}${String(Math.floor(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

/** The figure beside a label in a list of figures ("Total", "Balance due", "Journal no."). */
async function figure(label) {
  const row = $("dl div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) }).first();
  check(await row.count(), `${pathOf()} shows no "${label}"`);
  return textOf(row.locator("dd").first());
}

/** The cells of every row matching a selector, as text. */
const cellsOf = (rows) => $(rows).evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((td) => td.innerText.replace(/\s+/g, " ").trim())));

/**
 * Chooses from a list by the words of the choice. The page's own <select> is the real control (the search box over it
 * writes to it the same way), and an account list's choices are indented, so the match is on the words.
 */
async function choose(select, words) {
  const list = typeof select === "string" ? $(select) : select;
  await list.waitFor();
  const found = await list.evaluate((el, source) => {
    const rx = new RegExp(source, "i");
    const say = (o) => o.text.replace(/\s+/g, " ").trim();
    const o = [...el.options].find((x) => !x.disabled && x.value !== "" && rx.test(say(x)));
    return o ? { value: o.value } : { offered: [...el.options].map(say).filter(Boolean).slice(0, 25) };
  }, words.source);
  check(found.value !== undefined, `the list ${typeof select === "string" ? select : "on the line"} on ${pathOf()} offers nothing like ${words}; it offers: ${(found.offered ?? []).join("; ")}`);
  await list.selectOption(found.value);
}

/** Presses a button that saves, and waits for the page it leads to. A refusal on the page ends the wait at once. */
async function send(button, arrived) {
  await button.click();
  const until = Date.now() + WAIT;
  let refusedAt = 0;
  for (;;) {
    if (arrived(new URL(page.url()))) break;
    const refused = await refusals();
    if (refused && !refusedAt) refusedAt = Date.now();
    if (!refused) refusedAt = 0;
    if (refusedAt && Date.now() - refusedAt > 6000) throw new Error(`the save was refused on ${pathOf()}: ${refused}`);
    if (Date.now() > until) throw new Error(`the save led nowhere: still on ${pathOf()} after ${WAIT / 1000} s`);
    await page.waitForTimeout(400);
  }
  await landed();
}
const at = (pattern) => (u) => new RegExp(`^${pattern}$`).test(u.pathname);

/** A report's Filter (step 11): its fields sit in the period form, folded until opened. */
async function openFilter() {
  await page.evaluate(() => { for (const d of document.querySelectorAll("details[data-filter]")) d.open = true; });
}

/**
 * A period form's button (Run report): the page opens again with what was chosen. In a report's toolbar every panel
 * ends with one: that of the panel now open, else the period's, opened for it.
 */
async function runReport() {
  const buttons = $('form[aria-label="Report period"] button[type="submit"], form[aria-label="As of"] button[type="submit"]');
  if (!(await buttons.count())) await $('[data-assist="report-period"] > summary').first().click();
  await buttons.first().click();
  await page.waitForURL((u) => u.searchParams.has("shown"));
  await landed();
}

const notes = [];
const note = (what) => { notes.push(what); console.log(`  note: ${what}`); };

/** A form that opens with what an earlier visit left in it is put back as new; said, because a saved form leaves nothing. */
async function discardKept(form) {
  const discard = page.getByRole("button", { name: "Discard it" });
  if (!(await discard.count())) return;
  note(`${form} opened with unfinished input kept from before, though the last one was saved; discarded it`);
  await discard.first().click();
  await page.waitForTimeout(500);
}

/** The journal list as filtered: its rows as [journal no., date, memo and pills, source, posted by, amount]. */
async function journalList({ search = "", source = "", versions = false }) {
  await open("/journal");
  const filter = $('form[aria-label="Report period"]');
  if (search) await filter.locator("#search").fill(search);
  // The type and the earlier versions are under Filter, in the list's toolbar.
  if (source || versions) await filter.locator('[data-assist="report-view"] > summary').click();
  if (source) await filter.locator("#source").selectOption(source);
  if (versions) await $('input[name="versions"]').check();
  await runReport();
  return cellsOf('section[aria-label="Entries"] tbody tr');
}

/** Fills a new manual journal and gives the number the form suggests for it. Each line: account, debit or credit, name. */
async function fillJournal({ memo, lines }) {
  await open("/journal/new");
  await discardKept("The journal form");
  for (const [i, l] of lines.entries()) {
    await choose(`#account-${i}`, l.account);
    if (l.name) await choose(`#name-${i}`, l.name);
    await $(l.debit ? `#debit-${i}` : `#credit-${i}`).fill(l.debit ?? l.credit);
  }
  await $("#memo").fill(memo);
  check(/Balanced/.test(await textOf($("table.line-cards tfoot"))), `the journal's lines do not balance: ${await textOf($("table.line-cards tfoot"))}`);
  const number = (await $("#reference").inputValue()).trim();
  check(number !== "", "the journal form suggests no Journal no.");
  return number;
}
const JOURNAL = `/journal/${UUID}`;
const saveJournal = () => send(page.getByRole("button", { name: "Save and close" }), at(JOURNAL));

/** A new invoice or bill, saved and posted (Save and close); its page is open when this returns. */
async function postDocument(kind, fill) {
  await open(`/${kind}s/new`);
  await discardKept(`The ${kind} form`);
  await fill();
  await send(page.getByRole("button", { name: "Save and close" }), at(`/${kind}s/${UUID}`));
  check(!page.url().includes("posted=0"), `the ${kind} was saved as a draft but not posted: ${await textOf($("main [role=status]").first()).catch(() => "no reason shown")}`);
  check(!/Draft|Awaiting approval/.test(await textOf($("h1").first())), `the ${kind} is not posted: its title reads "${await textOf($("h1").first())}"`);
}

/** The posted invoice or bill on screen, edited: one field changed, the reason given, saved. */
async function correctDocument(kind, field, value, reason) {
  const edit = page.getByRole("link", { name: "Edit", exact: true });
  if (!(await edit.count()) && (kind === "invoice" || kind === "sales-receipt")) {
    // Registered with the tax authority (the sandbox connector registers at once), an invoice or a cash sale is
    // corrected with a credit note: the page must say so where Edit would be. The edit itself cannot be tried on it.
    const page_ = await mainText();
    check(/registered with the tax authority: correct it with a credit note/i.test(page_), `the posted ${kind} offers no Edit and does not say why`);
    throw new Skip(`the ${kind} was registered with the tax authority as it was posted (EINVOICE_FORCE_SANDBOX is on), so it offers no Edit and says to correct it with a credit note; the edit was not exercised in these books`);
  }
  check(await edit.count(), `the posted ${kind} offers no Edit`);
  await edit.first().click();
  await page.waitForURL(at(`/${kind}s/${UUID}/edit`));
  await landed();
  check(/Editing a posted/.test(await mainText()), `the ${kind}'s edit page does not say it edits a posted ${kind}`);
  await $(field).first().fill(value);
  await $("#reason").fill(reason);
  await send(page.getByRole("button", { name: "Save and close" }), at(`/${kind}s/${UUID}`));
  check(/Changes saved/.test(await mainText()), `the ${kind} page does not say "Changes saved" after the edit`);
  const history = await textOf($('section[aria-label="History"]').first());
  check(/Edited/.test(history), `the ${kind}'s History does not show "Edited": ${history.slice(0, 200)}`);
  check(history.includes(reason), `the ${kind}'s History does not keep the reason "${reason}"`);
}

/** The statement of the customer or supplier of the document on screen: its rows. */
async function statementOf(kind) {
  const party = kind === "invoice" ? "customers" : "suppliers";
  await $(`section[aria-label="${kind === "invoice" ? "Invoice" : "Bill"}"] a[href^="/${party}/"]`).first().click();
  await page.waitForURL(at(`/${party}/${UUID}`));
  await landed();
  await page.getByRole("link", { name: "Statement", exact: true }).first().click();
  await page.waitForURL(at(`/${party}/${UUID}/statement`));
  await landed();
  return cellsOf('section[aria-label="Statement"] tbody tr');
}

/**
 * The posted document on screen, edited through the pop-up that comes first when its bank side is reconciled or its
 * date is in closed books (components/ConfirmEdit.tsx): Edit, then Cancel, which must leave the page and its total as
 * they were; Edit again, "Yes, edit it", one field changed, the reason given, saved. Gives what the pop-up said.
 */
async function editAfterPopUp({ kind, title, field, value, reason, total }) {
  const here = pathOf();
  const before = await figure(total);
  const edit = page.getByRole("link", { name: "Edit", exact: true });
  check(await edit.count(), `the posted ${kind} offers no Edit`);
  const dialog = page.getByRole("dialog");

  await edit.first().click();
  await dialog.waitFor();
  const heading = await textOf(dialog.locator("h2"));
  const told = await textOf(dialog);
  check(title.test(heading), `the pop-up's title is "${heading}", not ${title}`);
  check(await dialog.getByRole("button", { name: "Yes, edit it" }).count(), `the pop-up offers no "Yes, edit it": "${told}"`);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.waitForTimeout(800);
  check(pathOf() === here, `Cancel left the ${kind}'s page for ${pathOf()}`);
  check((await figure(total)) === before, `after Cancel the ${kind}'s ${total} is ${await figure(total)}, not ${before} as it was`);

  await edit.first().click();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Yes, edit it" }).click();
  await page.waitForURL(at(`/${kind}s/${UUID}/edit`));
  await landed();
  check(new URL(page.url()).searchParams.has("ack"), `"Yes, edit it" opened the edit page without what was confirmed: ${page.url()}`);
  await $(field).first().fill(value);
  await $("#reason").fill(reason);
  await send(page.getByRole("button", { name: "Save and close" }), at(`/${kind}s/${UUID}`));
  check(/Changes saved/.test(await mainText()), `the ${kind} page does not say "Changes saved" after the confirmed edit`);
  const history = await textOf($('section[aria-label="History"]').first());
  check(/Edited/.test(history) && history.includes(reason), `the ${kind}'s History does not show "Edited" with the reason "${reason}": ${history.slice(0, 200)}`);
  return told;
}

// ---------- the steps ----------

const results = [];
const passed = (id) => results.find((r) => r.id === id)?.state === "passed";

async function step(id, what, run, needs = []) {
  if (only.length && !only.some((o) => id.startsWith(o))) return;
  const missing = needs.filter((n) => !passed(n));
  if (missing.length) {
    results.push({ id, what, state: "skipped", detail: `needs ${missing.join(", ")}, which did not pass` });
    console.log(`- ${id} skipped: ${what} (needs ${missing.join(", ")}, which did not pass)`);
    return;
  }
  const from = said.length;
  try {
    const detail = (await run()) ?? "";
    results.push({ id, what, state: "passed", detail });
    console.log(`· ${id} ${what}${detail ? `: ${detail}` : ""}`);
  } catch (error) {
    const message = String(error?.message ?? error).split("\n")[0];
    if (error instanceof Skip) {
      results.push({ id, what, state: "skipped", detail: message });
      console.log(`- ${id} skipped: ${what} (${message})`);
      return;
    }
    const shown = await refusals();
    const detail = `on ${pathOf()}: ${message}${shown && !message.includes(shown) ? ` (the page says: ${shown.slice(0, 300)})` : ""}`;
    results.push({ id, what, state: "failed", detail });
    console.error(`\nFAILED ${id} ${what}\n  ${detail}`);
    console.error(`  The browser said, and where it went:\n    ${said.slice(from).slice(-25).join("\n    ") || "nothing"}\n`);
    await page.screenshot({ path: join(out, `${id}.png`), fullPage: true }).catch(() => {});
    writeFileSync(join(out, `${id}.html`), await page.content().catch(() => ""));
  }
}

try {
  await page.goto(`${base}/sign-in`, { waitUntil: "networkidle" });
  await $('button[name="role"][value="owner"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 90_000 });
  await landed();
  console.log(`· signed in as the demo company's owner, on ${pathOf()}`);

  // ----- A. An edit is not a reversal -----

  await step("A1", "a manual journal, edited: same number, new amount, listed once, one line in the ledger", async () => {
    const mark = `E2E A1 ${stamp}`;
    const number = await fillJournal({ memo: `${mark}: marketing paid from the bank`, lines: [{ account: MARKETING, debit: "1250" }, { account: BANK, credit: "1250" }] });
    await saveJournal();
    check((await figure("Journal no.")) === number, `the journal was posted as ${await figure("Journal no.")}, not the ${number} its form showed`);
    check((await textOf($('section[aria-label="Lines"]'))).includes("1,250.00"), "the posted journal does not show 1,250.00");

    const edit = page.getByRole("link", { name: "Edit", exact: true });
    check(await edit.count(), "the posted journal offers no Edit");
    await edit.first().click();
    await page.waitForURL(at(`${JOURNAL}/edit`));
    await landed();
    const debit = (await $("#debit-0").inputValue()).trim() !== "" ? 0 : 1;   // the line that was the debit
    await $(`#debit-${debit}`).fill("1400");
    await $(`#credit-${1 - debit}`).fill("1400");
    await $("#reason").fill("E2E: the agency billed 1,400, not 1,250");
    check(/Balanced/.test(await textOf($("table.line-cards tfoot"))), "the edited lines do not balance");
    await send(page.getByRole("button", { name: "Save and close" }), at(JOURNAL));

    const title = await textOf($("h1").first());
    check((await figure("Journal no.")) === number, `after the edit the journal is ${await figure("Journal no.")}, not ${number}`);
    check(/Edited · version 2/.test(title), `the edited journal's title does not say "Edited · version 2": "${title}"`);
    check(!/Reversed|Replaced/.test(title), `the edited journal's title says it is reversed or replaced: "${title}"`);
    const lines = await textOf($('section[aria-label="Lines"]'));
    check(lines.includes("1,400.00") && !lines.includes("1,250.00"), `the edited journal's lines do not show 1,400.00 alone: ${lines.slice(0, 300)}`);

    let rows = await journalList({ search: mark });
    check(rows.length === 1 && rows[0][0] === number, `the journal list shows ${rows.length} entries for the edited journal, not one numbered ${number}: ${JSON.stringify(rows)}`);
    check(!/Reversed|Replaced/.test(rows[0][2]) && rows[0][3] !== "Reversal", `the edited journal is listed as reversed or replaced: ${JSON.stringify(rows[0])}`);
    check(cents(rows[0][5]) === 140000, `the journal list shows ${rows[0][5]} for the edited journal, not 1,400.00`);
    rows = await journalList({ search: mark, versions: true });
    check(rows.some((r) => /Replaced/.test(r[2])), `with earlier versions shown, no entry is marked Replaced: ${JSON.stringify(rows)}`);
    check(rows.filter((r) => !/Replaced/.test(r[2])).length === 1, `with earlier versions shown, the journal as it stands is not listed exactly once: ${JSON.stringify(rows)}`);

    await open("/reports/general-ledger");
    await openFilter();
    await choose('form[aria-label="Report period"] #filter-account_ids', MARKETING);
    await runReport();
    const card = 'section[aria-label^="6500 "]';
    check(await $(card).count(), "the general ledger shows no 6500 account for the period");
    const ledger = await cellsOf(`${card} tbody tr`);
    const mine = ledger.filter((r) => r.some((c) => c === number || c.includes(mark)));
    check(mine.length === 1, `the general ledger shows ${mine.length} lines for journal ${number} on 6500, not one: ${JSON.stringify(mine)}`);
    check(mine[0].includes("1,400.00"), `the journal's line in the general ledger is not 1,400.00: ${JSON.stringify(mine[0])}`);
    check(!ledger.some((r) => r.includes("Reversal")), `the general ledger shows a Reversal line on 6500: ${JSON.stringify(ledger.filter((r) => r.includes("Reversal")))}`);
    return `journal ${number}`;
  });

  await step("A2", "Reverse on a manual journal still shows the reversal", async () => {
    const mark = `E2E A2 ${stamp}`;
    const number = await fillJournal({ memo: `${mark}: fuel entered twice`, lines: [{ account: FUEL, debit: "300" }, { account: BANK, credit: "300" }] });
    await saveJournal();
    const original = pathOf();
    // Reverse is in the More menu, and asks in a pop-up.
    await $('details[data-menu] > summary:has-text("More")').first().click();
    await page.getByRole("button", { name: "Reverse", exact: true }).click();
    await $("#reverse-reason").fill("E2E: entered twice");
    await send(page.getByRole("button", { name: "Reverse entry" }), (u) => at(JOURNAL)(u) && u.pathname !== original);
    const reversal = await figure("Journal no.");
    check((await figure("Reverses")).includes(number), `the reversal does not say it reverses ${number}: "${await figure("Reverses")}"`);

    await open(original);
    const title = await textOf($("h1").first());
    check(/Reversed/.test(title), `the reversed journal's title does not say Reversed: "${title}"`);
    check((await figure("Reversed by")).includes(reversal), `the reversed journal does not name its reversal ${reversal}`);

    let rows = await journalList({ search: mark });
    const listed = rows.filter((r) => r[0] === number);
    check(listed.length === 1 && /Reversed/.test(listed[0][2]), `the journal list does not show ${number} once with a Reversed pill: ${JSON.stringify(rows)}`);
    rows = await journalList({ source: "reversal" });
    check(rows.some((r) => r[3] === "Reversal"), `the journal list, filtered to reversals, shows none: ${JSON.stringify(rows.slice(0, 5))}`);
    if (!rows.some((r) => r[0] === reversal)) note(`A2: the reversal ${reversal} is not among the reversals listed (${rows.slice(0, 5).map((r) => r[0]).join(", ")})`);
    return `journal ${number}, reversed by ${reversal}`;
  });

  await step("A3", "an invoice, edited after posting: same number, new total, History says Edited, one line on the statement", async () => {
    await postDocument("invoice", async () => {
      await choose("#contact_id", CUSTOMER);
      await choose($('select[aria-label="Product/service"]').first(), SERVICE);
      const price = $('input[aria-label="Unit price"]').first();
      if ((await price.inputValue()).trim() === "") await price.fill("6500");
      await $('input[aria-label="Quantity"]').first().fill("2");
    });
    const number = await textOf($("h1 span.num").first());
    const before = cents(await figure("Total"));
    check(before > 0, `the posted invoice's total is ${await figure("Total")}`);

    await correctDocument("invoice", 'input[aria-label="Quantity"]', "3", `E2E A3 ${stamp}: three events, not two`);
    check((await textOf($("h1 span.num").first())) === number, `after the edit the invoice is ${await textOf($("h1 span.num").first())}, not ${number}`);
    const after = cents(await figure("Total"));
    check(after * 2 === before * 3, `the edited invoice's total is ${money(after)}; three for two of ${money(before)} is ${money(before * 3 / 2)}`);
    check(cents(await figure("Balance due")) === after, `the edited invoice's balance due is ${await figure("Balance due")}, not its total ${money(after)}`);

    const statement = await statementOf("invoice");
    const mine = statement.filter((r) => r.includes(number));
    check(mine.length === 1, `the customer's statement shows ${mine.length} lines for invoice ${number}, not one: ${JSON.stringify(mine)}`);
    check(mine[0].includes(money(after)), `the statement's line for ${number} is not ${money(after)}: ${JSON.stringify(mine[0])}`);
    check(!statement.some((r) => r.includes("Reversal")), `the customer's statement shows a Reversal line: ${JSON.stringify(statement.filter((r) => r.includes("Reversal")))}`);
    const entries = (await journalList({ source: "invoice" })).filter((r) => r[0] === number);
    check(entries.length === 1, `the journal list shows ${entries.length} entries for invoice ${number}, not one: ${JSON.stringify(entries)}`);
    check(cents(entries[0][5]) === after, `the journal list shows ${entries[0][5]} for invoice ${number}, not ${money(after)}`);
    return `invoice ${number}, ${money(before)} to ${money(after)}`;
  });

  await step("A4", "a bill, edited after posting: same number, new total, History says Edited, one line on the statement", async () => {
    const billNo = `E2E-${stamp}-A4`;
    await postDocument("bill", async () => {
      await choose("#contact_id", BILL_SUPPLIER);
      await $("#reference").fill(billNo);
      await choose($('select[aria-label="Category"]').first(), FUEL);
      await $('[aria-label="Description"]').first().fill("E2E: diesel for the delivery van");
      await $('input[aria-label="Amount"]').first().fill("2500");
    });
    check((await textOf($("h1 span.num").first())) === billNo, `the bill was posted as ${await textOf($("h1 span.num").first())}, not ${billNo}`);
    const ours = await textOf($("h1 span.num").nth(1));   // our reference (BILL-…), which its journal entry is known by
    const before = cents(await figure("Total"));

    await correctDocument("bill", 'input[aria-label="Amount"]', "3000", `E2E A4 ${stamp}: the station charged 3,000`);
    check((await textOf($("h1 span.num").first())) === billNo && (await textOf($("h1 span.num").nth(1))) === ours,
      `after the edit the bill is ${await textOf($("h1").first())}, not ${billNo} (${ours})`);
    const after = cents(await figure("Total"));
    check(after * 5 === before * 6, `the edited bill's total is ${money(after)}; 3,000 for 2,500 of ${money(before)} is ${money(before * 6 / 5)}`);

    const statement = await statementOf("bill");
    const mine = statement.filter((r) => r.includes(billNo) || r.includes(ours));
    check(mine.length === 1, `the supplier's statement shows ${mine.length} lines for bill ${billNo}, not one: ${JSON.stringify(mine)}`);
    check(mine[0].includes(money(after)), `the statement's line for ${billNo} is not ${money(after)}: ${JSON.stringify(mine[0])}`);
    check(!statement.some((r) => r.includes("Reversal")), `the supplier's statement shows a Reversal line: ${JSON.stringify(statement.filter((r) => r.includes("Reversal")))}`);
    const entries = (await journalList({ source: "bill" })).filter((r) => r[0] === ours);
    check(entries.length === 1, `the journal list shows ${entries.length} entries for bill ${ours}, not one: ${JSON.stringify(entries)}`);
    return `bill ${billNo} (${ours}), ${money(before)} to ${money(after)}`;
  });

  await step("A5", "an invoice of a stock product, edited: one movement on the bin card", async () => {
    await open("/invoices/new");
    await discardKept("The invoice form");
    const items = await $('select[aria-label="Product/service"]').first().evaluate((el) => [...el.options].map((o) => o.text));
    if (!items.some((t) => STOCK_ITEM.test(t.trim()))) throw new Skip("the sample books have no stock product called Roasted coffee, Yirgacheffe 1 kg");
    await choose("#contact_id", STOCK_CUSTOMER);
    await choose($('select[aria-label="Product/service"]').first(), STOCK_ITEM);
    await $('input[aria-label="Quantity"]').first().fill("2");
    if (!(await $("#warehouse_id").count())) throw new Skip("the invoice form asks for no warehouse for the stock product");
    await choose("#warehouse_id", WAREHOUSE);
    await send(page.getByRole("button", { name: "Save and close" }), at(`/invoices/${UUID}`));
    check(!page.url().includes("posted=0"), `the stock invoice was saved as a draft but not posted: ${await textOf($("main [role=status]").first()).catch(() => "no reason shown")}`);
    const number = await textOf($("h1 span.num").first());

    await correctDocument("invoice", 'input[aria-label="Quantity"]', "3", `E2E A5 ${stamp}: three bags, not two`);

    await open("/inventory/bin-card");
    await choose("#item", /Roasted coffee, Yirgacheffe 1 kg/);
    await choose("#warehouse", WAREHOUSE);
    await page.getByRole("button", { name: "Show bin card" }).click();
    await page.waitForURL((u) => u.searchParams.has("item") && u.searchParams.has("warehouse"));
    await landed();
    // The Document column names the invoice of each move: ticked under Customize.
    await $('[data-assist="customize-columns"] > summary').click();
    await $('input[name="col"][value="document"]').check();
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await page.waitForURL((u) => u.searchParams.get("customize") === "1");
    await landed();
    const heads = (await $('section[aria-label="Bin card"] thead th').allTextContents()).map(tidy);
    const [what, doc, sold] = ["What", "Document", "Out"].map((h) => heads.indexOf(h));
    check(what >= 0 && doc >= 0 && sold >= 0, `the bin card has no What, Document and Out columns: ${heads.join(", ")}`);
    const moves = (await cellsOf('section[aria-label="Bin card"] tbody tr')).filter((r) => r[doc] === `Invoice ${number}`);
    const sales = moves.filter((r) => r[what] === "Sold");
    check(sales.length === 1, `the bin card shows ${sales.length} Sold movements for invoice ${number}, not one: ${JSON.stringify(moves)}`);
    check(cents(sales[0][sold]) === 300, `the bin card's movement for invoice ${number} is ${sales[0][sold]} out, not 3`);
    const others = moves.filter((r) => r[what] !== "Sold" && r[what] !== "Cost changed by an edit");
    check(others.length === 0, `the bin card shows more movements for invoice ${number} than its sale: ${JSON.stringify(others)}`);
    if (moves.length > 1) note(`A5: beside the sale, the bin card lists ${moves.length - 1} "Cost changed by an edit" line(s) for invoice ${number}`);
    return `invoice ${number}, 3 out of ${heads.length} columns shown`;
  });

  await step("A6", "a cash sale, edited after posting: same number, new total, still paid, History says Edited", async () => {
    await open("/sales-receipts/new");
    await discardKept("The cash sale form");
    await choose("#contact_id", CUSTOMER);
    await choose("#paid_from_account_id", BANK);
    await $("#reference").fill(`E2E-${stamp}-A6`);
    await choose($('select[aria-label="Product/service"]').first(), SERVICE);
    const price = $('input[aria-label="Unit price"]').first();
    if ((await price.inputValue()).trim() === "") await price.fill("6500");
    await $('input[aria-label="Quantity"]').first().fill("2");
    await send(page.getByRole("button", { name: "Save and close" }), at(`/sales-receipts/${UUID}`));
    check(!/Draft/.test(await textOf($("h1").first())), `the cash sale is not posted: its title reads "${await textOf($("h1").first())}"`);
    const number = await textOf($("h1 span.num").first());
    const before = cents(await figure("Total received"));
    check(before > 0, `the posted cash sale's total is ${await figure("Total received")}`);

    await correctDocument("sales-receipt", 'input[aria-label="Quantity"]', "3", `E2E A6 ${stamp}: three ceremonies, not two`);
    check((await textOf($("h1 span.num").first())) === number, `after the edit the cash sale is ${await textOf($("h1 span.num").first())}, not ${number}`);
    check(/Paid/.test(await textOf($("h1").first())), `after the edit the cash sale's title reads "${await textOf($("h1").first())}", not Paid`);
    const after = cents(await figure("Total received"));
    check(after * 2 === before * 3, `the edited cash sale's total is ${money(after)}; three for two of ${money(before)} is ${money(before * 3 / 2)}`);
    check(await page.getByRole("link", { name: "Edit", exact: true }).count(), "the edited cash sale offers no Edit for a second change");
    return `cash sale ${number}, ${money(before)} to ${money(after)}`;
  });

  // ----- B. Payables as open items -----

  const made = {};

  await step("B1", "a payment made by journal: not applied on the journal, the ageing and the supplier", async () => {
    const mark = `E2E B1 ${stamp}`;
    await fillJournal({ memo: `${mark}: paid the utility from the bank`, lines: [{ account: PAYABLE, name: new RegExp(`^${OPEN_ITEM_SUPPLIER}$`), debit: "1000" }, { account: BANK, credit: "1000" }] })
      .then((number) => { made.journal = number; });
    const under = await textOf($("#item-note-0"));
    check(new RegExp(`This lowers what you owe ${OPEN_ITEM_SUPPLIER} by (ETB )?1,000(\\.00)?\\.`).test(under), `the note under the payable line does not say what it lowers: "${under}"`);
    check(under.includes("It is not applied to a bill yet."), `the note under the payable line does not say "It is not applied to a bill yet.": "${under}"`);
    await saveJournal();
    made.journalPath = pathOf();
    const journal = await mainText();
    check(journal.includes("Open item: 1,000.00 not applied"), `the journal does not say "Open item: 1,000.00 not applied" under ${OPEN_ITEM_SUPPLIER}`);
    const item = $('section[aria-label="Open item"]');
    check(await item.count(), "the journal has no Open item card");
    check((await textOf(item.first())).includes("Credits available") && await item.first().getByRole("link", { name: "Apply", exact: true }).count(),
      `the journal's Open item card does not lead to Credits available with an Apply link: "${await textOf(item.first())}"`);

    await open("/reports/ap-ageing");
    const heads = (await $('section[aria-label="AP ageing"] thead th').allTextContents()).map(tidy);
    const column = heads.indexOf("Not applied");
    check(column >= 0, `the payables ageing has no Not applied column: ${heads.join(", ")}`);
    const row = (await cellsOf('section[aria-label="AP ageing"] tbody tr')).find((r) => r[0] === OPEN_ITEM_SUPPLIER);
    check(row, `the payables ageing has no line for ${OPEN_ITEM_SUPPLIER}`);
    check(Math.abs(cents(row[column])) === 100000, `the payables ageing shows ${row[column]} not applied for ${OPEN_ITEM_SUPPLIER}, not 1,000.00: ${JSON.stringify(row)}`);

    await open("/suppliers");
    await $('section[aria-label="Suppliers"]').getByRole("link", { name: OPEN_ITEM_SUPPLIER, exact: true }).click();
    await page.waitForURL(at(`/suppliers/${UUID}`));
    await landed();
    made.supplierPath = pathOf();
    const balance = await textOf($('section[aria-label="Balance"]').first());
    // Paid ahead and used on no bill yet: the balance names it an advance, never a bare minus (27 Dec 2026).
    check(balance.includes("Paid in advance: not used on a bill yet"), `the supplier's balance is not headed "Paid in advance: not used on a bill yet": "${balance.slice(0, 200)}"`);
    check(/We owe 0\.00 · Not applied [−-]?1,000\.00/.test(balance), `the supplier does not show "We owe 0.00 · Not applied 1,000.00": "${balance.slice(0, 200)}"`);
    check(/1,000\.00 ?ETB advance/.test(balance) && !/[−-]\s?1,000\.00/.test(balance), `the supplier's balance does not read "1,000.00 ETB advance", with no minus: "${balance.slice(0, 200)}"`);
    return `journal ${made.journal}, 1,000.00 not applied for ${OPEN_ITEM_SUPPLIER}`;
  });

  await step("B2", "the journal's credit applied to a bill from Pay bills, then un-applied", async () => {
    const billNo = `E2E-${stamp}-B2`;
    await postDocument("bill", async () => {
      await choose("#contact_id", new RegExp(`^${OPEN_ITEM_SUPPLIER}$`));
      await $("#reference").fill(billNo);
      await choose($('select[aria-label="Category"]').first(), UTILITIES);
      await $('[aria-label="Description"]').first().fill("E2E: electricity, roastery");
      await $('input[aria-label="Amount"]').first().fill("2500");
    });
    const bill = pathOf();
    const owed = cents(await figure("Balance due"));
    check(owed > 100000, `the new bill owes ${await figure("Balance due")}: too little to take a credit of 1,000.00`);

    await page.getByRole("link", { name: "Pay this bill", exact: true }).click();
    await page.waitForURL(at("/payments-made/new"));
    await landed();
    const credits = $('section[aria-label="Credits available"]');
    check(await credits.count(), `Pay bills shows no Credits available for ${OPEN_ITEM_SUPPLIER}`);
    // Each credit's row: [what it is, date, not applied, Apply].
    const offered = await cellsOf('section[aria-label="Credits available"] tbody tr');
    let nth = offered.findIndex((r) => r[0].includes(made.journal));
    if (nth < 0) {
      check(offered.length === 1, `Credits available does not list journal ${made.journal}: ${JSON.stringify(offered)}`);
      note(`B2: the journal's credit is listed as "${offered[0][0]}", without its number ${made.journal}`);
      nth = 0;
    }
    check(cents(offered[nth][2]) === 100000, `the journal's credit is not listed with 1,000.00 not applied: ${JSON.stringify(offered[nth])}`);
    await credits.locator("tbody tr").nth(nth).getByRole("button", { name: "Apply", exact: true }).click();
    const amounts = credits.locator('input[name^="apply:bill:"]');
    await amounts.first().waitFor();
    check((await amounts.count()) === 1, `the credit is offered ${await amounts.count()} bills of ${OPEN_ITEM_SUPPLIER}, not the one this run made`);
    if (cents((await amounts.first().inputValue()) || "0.00") !== 100000) await amounts.first().fill("1000.00");
    await credits.getByRole("button", { name: "Apply credit" }).click();
    // Applied in full, the credit leaves the list, and its form and "Applied." with it: either says it is done.
    let waitedOut = false;
    for (let until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      if (!(await amounts.count()) || await page.getByText("Applied.", { exact: true }).locator("visible=true").count()) break;
      const refused = await refusals();
      // The API's limit of requests a minute, reached by the pace of this run (a page that meets it waits a minute
      // and loads again: landed()). The same here, once: wait it out and apply again.
      if (/Too Many Attempts/.test(refused) && !waitedOut) {
        waitedOut = true;
        note("B2: applying the credit met the limit of requests a minute; waited a minute and applied again");
        await page.waitForTimeout(61_000);
        await credits.getByRole("button", { name: "Apply credit" }).click();
        until = Date.now() + WAIT;
        continue;
      }
      check(!refused, `applying the credit was refused: ${refused}`);
      check(Date.now() < until, "applying the credit led nowhere");
    }
    await landed();

    await open(bill);
    check(cents(await figure("Balance due")) === owed - 100000, `after the credit the bill owes ${await figure("Balance due")}, not ${money(owed - 100000)}`);
    // What settles a bill is under the Applied tab of the panel beside it.
    await page.getByRole("tab", { name: /^Applied/ }).click();
    const applied = $('section[aria-label="Applied"]');
    check(await applied.count(), "the bill has no Applied list after the credit");
    check(/Journal/.test(await textOf(applied.first())) && (await textOf(applied.first())).includes("1,000.00"), `the bill's Applied list does not show the journal's 1,000.00: "${await textOf(applied.first())}"`);

    await applied.getByRole("button", { name: "Un-apply", exact: true }).first().click();
    await applied.getByText("What it settled owes again").waitFor();
    await applied.locator('button[type="submit"]').click();
    // Done once it says so or the settlement has left the list; while it runs, its button reads "Un-applying…".
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      if (await page.getByText("Un-applied. Both are open again.").locator("visible=true").count() || !(await applied.getByRole("button", { name: /^Un-apply/ }).count())) break;
      const refused = await refusals();
      check(!refused, `un-applying was refused: ${refused}`);
      check(Date.now() < until, "un-applying led nowhere");
    }
    await landed();
    await open(bill);
    check(cents(await figure("Balance due")) === owed, `after un-applying, the bill owes ${await figure("Balance due")}, not ${money(owed)} again`);
    await open(made.journalPath);
    check((await mainText()).includes("Open item: 1,000.00 not applied"), "after un-applying, the journal does not say its 1,000.00 is not applied again");
    return `bill ${billNo}: ${money(owed)}, ${money(owed - 100000)} with the credit, ${money(owed)} again`;
  }, ["B1"]);

  await step("B3", "Move to Accounts payable, for a balance on a sub-account under it", async () => {
    await open("/accounts");
    check(await $("#parent_id").count(), "the chart of accounts has no New account form for the owner");
    await $("#type").selectOption("liability");
    const under = await $("#parent_id").evaluate((el) => {
      const o = [...el.options].find((x) => /^2000 /.test(x.text.replace(/\s+/g, " ").trim()));
      return o ? { disabled: o.disabled, why: o.title } : null;
    });
    check(under, "the New account form does not list 2000 Accounts payable under Liabilities at all");
    if (under.disabled) {
      check(/none goes under it/.test(under.why), `Accounts payable takes no sub-account, but does not say why: "${under.why}"`);
      throw new Skip(`not reachable in these books: the New account form refuses a sub-account under Accounts payable ("${under.why}"), and a journal is not offered such an account, so no balance can come to sit on one to be moved`);
    }
    throw new Skip("the New account form still offers Accounts payable to sit under, but a journal is not offered its sub-accounts, so no balance can be put on one from the screen; the move was not driven");
  });

  await step("B4", "the Payables and receivables check opens", async () => {
    await open("/reports/payables-receivables-check");
    check((await textOf($("h1").first())) === "Payables and receivables check", `the report's title is "${await textOf($("h1").first())}"`);
    const main = await mainText();
    check(!main.includes("Not available in the demo"), "the report says it is not available in the demo");
    const result = $('section[aria-label="Result"]');
    check(await result.count(), "the report shows no Result");
    const says = await textOf(result.first());
    check(/Agree|to look at/.test(says), `the report's Result reads "${says}"`);
    for (const account of ["Accounts receivable", "Accounts payable"]) {
      const card = $(`section[aria-label="${account}"]`);
      check(await card.count(), `the report has no ${account} card`);
      check(/Balance in the ledger .* Open items .* Difference/.test(await textOf(card.first())), `the report's ${account} card does not show ledger, open items and difference`);
    }
    if (!/Agree/.test(says)) note(`B4: the check does not agree in the sample books after this run: "${says}"`);
    return says;
  });

  // Before C2, which closes the books through today: D1 posts today.
  await step("D1", "a bill on an accrual: its line clears the journal's accrual on 2100, and the cost is not posted again", async () => {
    const ACCRUED = /^2100 /;
    const mark = `E2E D1 ${stamp}`;
    const number = await fillJournal({ memo: `${mark}: the month's marketing accrued`, lines: [{ account: MARKETING, debit: "2000" }, { account: ACCRUED, credit: "2000" }] });
    await saveJournal();
    const billNo = `E2E-${stamp}-D1`;
    await postDocument("bill", async () => {
      await choose("#contact_id", BILL_SUPPLIER);
      await $("#reference").fill(billNo);
      const category = $('select[aria-label="Category"]').first();
      const group = await category.evaluate((el, source) => {
        const o = [...el.options].find((x) => new RegExp(source).test(x.text.trim()));
        return o?.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : null;
      }, ACCRUED.source);
      check(group === "Liabilities", `the bill's Category list does not offer 2100 under Liabilities (it is under ${group ?? "nothing"})`);
      await choose(category, ACCRUED);
      await $('[aria-label="Description"]').first().fill(`${mark}: the accrued marketing, billed`);
      await $('input[aria-label="Amount"]').first().fill("2000");
    });
    const ours = await textOf($("h1 span.num").nth(1));
    check(cents(await figure("Total")) >= 200000, `the bill on the accrual totals ${await figure("Total")}, less than 2,000.00`);

    const ledgerOf = async (account, code) => {
      await open("/reports/general-ledger");
      await openFilter();
      await choose('form[aria-label="Report period"] #filter-account_ids', account);
      await runReport();
      const rows = await cellsOf(`section[aria-label^="${code} "] tbody tr`);
      // A number as a whole word in a cell: BILL-0012 is not BILL-00120.
      const is = (c, id) => new RegExp(`(^|\\W)${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\W|$)`).test(c);
      return rows.filter((r) => r.some((c) => is(c, number) || is(c, ours) || c.includes(mark)));
    };
    const accrued = await ledgerOf(ACCRUED, "2100");
    check(accrued.length === 2 && accrued.every((r) => r.includes("2,000.00")),
      `2100 does not show the journal's credit and the bill's debit, 2,000.00 each: ${JSON.stringify(accrued)}`);
    const cost = await ledgerOf(MARKETING, "6500");
    check(cost.length === 1 && !cost.some((r) => r.some((c) => c.includes(ours))), `6500 shows the cost more than once (the bill posted to it as well): ${JSON.stringify(cost)}`);
    return `journal ${number} accrued 2,000.00 on 2100; bill ${billNo} (${ours}) cleared it`;
  });

  // ----- E. The opening balances, finished and locked -----
  // Before C, whose closed books would refuse the bill from the old books and its payment. Everything C does is dated
  // after the conversion date, so it also shows the work after a lock going on as before.


  let conversion = null;   // the conversion date as a date field takes it, from E1, for O1
  await step("E1", "the opening balances locked with the equity move: read-only, a journal on the conversion date refused, a bill from the old books still paid", async () => {
    await open("/opening-balances");
    const finish = page.getByRole("button", { name: "Finish and lock…" });
    if (!(await finish.count()) && /Locked on /.test(await mainText())) throw new Skip("the demo company's opening balances are locked already");
    check(await finish.count(), "the opening balances page offers the owner no Finish and lock…");

    // A bill still owed to a supplier on the conversion date, brought in before the lock and paid after it.
    await page.getByLabel("A bill still owed to a supplier").check();
    await choose("#supplier_id", new RegExp(`^${OPEN_ITEM_SUPPLIER}$`));
    await $("#reference").fill(`E2E-E1-${stamp}`);
    // The conversion date, from the lock pop-up's link to the trial balance as at it (the pop-up is in the page, closed).
    const href = await page.locator('dialog a[href*="/reports/trial-balance?as_of="]').first().getAttribute("href");
    const asAt = new URL(href ?? "/", base).searchParams.get("as_of");
    check(/^\d{4}-\d{2}-\d{2}$/.test(asAt ?? ""), `the lock pop-up links to no trial balance as at the conversion date: ${href}`);
    const [y, m, d] = asAt.split("-");
    conversion = `${d}/${m}/${y}`;
    await $("#issue_date").fill(conversion);
    await $("#amount").fill("1800");
    await page.getByRole("button", { name: "Bring in the bill" }).click();
    let bill = "";
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      bill = /Bill (\S+) brought in\./.exec(await mainText())?.[1] ?? "";
      if (bill) break;
      const refused = await refusals();
      check(!refused, `bringing in the bill was refused: ${refused}`);
      check(Date.now() < until, "bringing in the bill led nowhere");
    }

    await open("/opening-balances");
    await page.getByRole("button", { name: "Finish and lock…" }).click();
    const dialog = $("dialog[open]").first();
    await dialog.waitFor();
    check(/Lock the opening balances as at/.test(await textOf(dialog)), `the pop-up is not "Lock the opening balances as at …": ${(await textOf(dialog)).slice(0, 120)}`);
    const lock = dialog.getByRole("button", { name: "Lock opening balances" });
    check(await lock.isDisabled(), "Lock opening balances can be pressed before the tick");
    const equity = dialog.locator('[data-assist="lock-equity"]');
    check(await equity.count(), "the pop-up offers no move of Opening balance equity: the demo's opening stock leaves some on it");
    await equity.getByRole("radio", { name: /Move it to/ }).check();
    await choose(dialog.locator('select[name="move_equity_to"]'), /Retained earnings/);
    await dialog.getByRole("checkbox").check();
    await lock.click();
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      if (await $('[data-assist="opening-locked"]').count()) break;
      const refused = (await dialog.locator("[role=alert]").allInnerTexts().catch(() => [])).map(tidy).join(" ");
      check(!refused, `locking was refused: ${refused}`);
      check(Date.now() < until, "locking led nowhere");
    }
    await open("/opening-balances");
    const text = await mainText();
    check(/Locked on .+ by .+, as at /.test(text), `the page does not say when, by whom and as at when it was locked: ${text.slice(0, 300)}`);
    check(!(await page.getByRole("button", { name: /^(Post|Replace) opening balances$|^Bring in the/ }).count()), "the locked page still offers to post or bring in balances");
    check(!(await page.getByRole("button", { name: "Finish and lock…" }).count()), "the locked page still offers Finish and lock…");
    check(/How to correct a mistake now/.test(text), "the locked page does not say how to correct a mistake now");

    // Opening balance equity now reads zero on the trial balance as at the conversion date.
    await open(`/reports/trial-balance?as_of=${asAt}`);
    const obe = (await cellsOf("main tbody tr")).find((r) => r.some((c) => /Opening balance equity/.test(c)));
    // Its row's amounts only (the row also holds its name, and a fold or code when shown): none, or every one zero.
    const amounts = (obe ?? []).filter((c) => /^[−-]?[\d,]+\.\d{2}$/.test(c));
    check(amounts.every((c) => cents(c) === 0), `Opening balance equity is not zero as at the conversion date: ${JSON.stringify(obe)}`);

    // A journal dated on the conversion date is refused, with the reason.
    await fillJournal({ memo: `E2E E1 ${stamp}: dated in the old books`, lines: [{ account: MARKETING, debit: "100" }, { account: BANK, credit: "100" }] });
    await $("#date").fill(`${d}/${m}/${y}`);
    await page.getByRole("button", { name: "Save and close" }).click();
    let told = "";
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      told = await refusals();
      if (told) break;
      check(!at(JOURNAL)(new URL(page.url())), "a journal dated on the conversion date was posted after the lock");
      check(Date.now() < until, "the journal dated on the conversion date was neither posted nor refused");
    }
    check(/opening balances are locked/.test(told), `the journal was refused, but not because the opening balances are locked: ${told}`);

    // The bill from the old books is still paid as any other: opened from the table of what was brought in.
    await open("/opening-balances");
    await $("main").getByRole("link", { name: bill, exact: true }).first().click();
    await page.waitForURL(at(`/bills/${UUID}`));
    await landed();
    check(!(await page.getByRole("button", { name: "Void", exact: true }).count()), `bill ${bill} from the old books still offers Void after the lock`);
    await page.getByRole("link", { name: "Pay this bill", exact: true }).click();
    await page.waitForURL(at("/payments-made/new"));
    await landed();
    await $(`input[aria-label="Pay ${bill}"]`).fill("1800");
    await $("#amount").fill("1800");
    await send(page.getByRole("button", { name: "Save and close" }), at(`/payments-made/${UUID}`));
    return `locked as at ${asAt}, bill ${bill} paid after it`;
  });

  // ----- I. Allocated against received -----

  await step("I1", "a payment that settles less or more than it brings: the note and the tick first, Record off until it is right, the rest kept as a credit", async () => {
    await postDocument("invoice", async () => {
      await choose("#contact_id", CUSTOMER);
      await choose($('select[aria-label="Product/service"]').first(), SERVICE);
      const price = $('input[aria-label="Unit price"]').first();
      if ((await price.inputValue()).trim() === "") await price.fill("6500");
      await $('input[aria-label="Quantity"]').first().fill("1");
    });
    const number = await textOf($("h1 span.num").first());
    const owed = cents(await figure("Balance due"));
    check(owed > 0, `the posted invoice owes ${await figure("Balance due")}`);
    const plain = (c) => (c / 100).toFixed(2);
    await page.getByRole("link", { name: "Receive payment", exact: true }).first().click();
    await page.waitForURL(at("/payments/new"));
    await landed();
    await discardKept("The payment form");

    const amount = $("#amount").first();
    const settle = $(`input[aria-label="Settle ${number}"]`).first();
    const record = page.getByRole("button", { name: "Save and close" }).first();
    const summary = $("[data-allocation]").first();
    const note = $("[data-allocation-note]").first();
    const keep = $('input[name="keep_as_credit"]').first();
    const blocked = async () => (await $("[data-save-blocked]").count()) ? textOf($("[data-save-blocked]").first()) : "";

    // Settled in full and no amount typed: the amount follows, and the payment can be recorded.
    await settle.fill(plain(owed));
    await page.waitForTimeout(300);
    check((await amount.inputValue()) === money(owed), `with ${money(owed)} settled and nothing typed, Amount received holds "${await amount.inputValue()}"`);
    check((await summary.getAttribute("data-allocation")) === "even", `settled in full, the summary reads ${await summary.getAttribute("data-allocation")}`);
    check(await record.isEnabled(), `settled in full, Save and close is off: ${await blocked()}`);

    // 1,000.00 more received than settled: amber, the reason by the button, and Record off until it is ticked.
    await amount.fill(plain(owed + 100_000));
    await page.waitForTimeout(300);
    check((await note.getAttribute("data-allocation-note")) === "under", "1,000.00 more received than settled shows no amber note");
    const told = await textOf(note);
    check(told.includes("1,000.00 is not allocated") && /becomes a credit for Addis Conference Centre/.test(told), `the amber note says: "${told}"`);
    check(!(await record.isEnabled()), "with 1,000.00 not allocated and not ticked, Save and close is on");
    check(/tick Keep as a credit/.test(await blocked()), `beside the button it says "${await blocked()}", not to allocate or tick`);
    check(/Keep ETB 1,000\.00 as a credit/.test(told), `the tick does not name ETB 1,000.00: "${told}"`);
    await keep.check();
    check(await record.isEnabled(), `ticked, Save and close is still off: ${await blocked()}`);

    // More left over than was ticked: the tick clears, so the new amount is confirmed again.
    await amount.fill(plain(owed + 150_000));
    await page.waitForTimeout(300);
    check(!(await keep.isChecked()), "1,500.00 left over after 1,000.00 was ticked, the tick is still set");
    check(!(await record.isEnabled()), "1,500.00 left over and not ticked, Save and close is on");

    // Less received than settled: red, Record off.
    await amount.fill(plain(owed - 10_000));
    await page.waitForTimeout(300);
    check((await note.getAttribute("data-allocation-note")) === "over", "100.00 more settled than received shows no red note");
    check((await textOf(note)).includes("100.00 more is allocated than was received"), `the red note says: "${await textOf(note)}"`);
    check(!(await record.isEnabled()), "with more settled than received, Save and close is on");

    // More settled than the invoice owes: red on its row.
    await amount.fill(plain(owed + 100_000));
    await settle.fill(plain(owed + 1));
    await page.waitForTimeout(300);
    const row = `${number} owes only ETB ${money(owed)}.`;
    check((await mainText()).includes(row), `settling a cent more than ${number} owes does not say "${row}"`);
    check(!(await record.isEnabled()), "with a row above what its invoice owes, Save and close is on");

    // Right again, ticked, recorded: the rest is the customer's credit.
    await settle.fill(plain(owed));
    await page.waitForTimeout(300);
    await keep.check();
    await send(record, at(`/payments/${UUID}`));
    check((await mainText()).includes("1,000.00"), "the recorded payment's page does not show the 1,000.00 kept as a credit");
    return `invoice ${number} settled with ${money(owed)}, 1,000.00 kept as the customer's credit`;
  });

  await step("J1", "a deposit line from a customer with an open invoice: the note, Receive against them, the payment ticked in the line's place", async () => {
    await postDocument("invoice", async () => {
      await choose("#contact_id", CUSTOMER);
      await choose($('select[aria-label="Product/service"]').first(), SERVICE);
      const price = $('input[aria-label="Unit price"]').first();
      if ((await price.inputValue()).trim() === "") await price.fill("6500");
      await $('input[aria-label="Quantity"]').first().fill("1");
    });
    await open("/banking/deposits/new");
    await discardKept("The deposit form");

    // The name chosen on an other-money line: what is open for it, under the line.
    await choose($('select[aria-label="Line 1 received from"]').first(), CUSTOMER);
    await $('input[aria-label="Line 1 amount"]').first().fill("1000");
    const note = $('[data-name-note="customer"]').first();
    await note.waitFor({ timeout: WAIT });
    const told = await textOf(note);
    check(/^Addis Conference Centre has \d+ open invoices?, ETB [\d,]+\.\d{2}\./.test(told), `the note under the line says: "${told}"`);
    check(told.includes("Keep as other money"), `the note offers no Keep as other money: "${told}"`);

    // Receive against them: the line's amount, filled oldest first, recorded into undeposited funds.
    await note.getByRole("button", { name: "Receive against them" }).click();
    const dialog = page.getByRole("dialog", { name: "Receive a payment from Addis Conference Centre" });
    await dialog.waitFor();
    check((await dialog.locator('input[name="amount"]').inputValue()) === "1,000.00", `the dialog's amount is "${await dialog.locator('input[name="amount"]').inputValue()}", not the line's 1,000.00`);
    const first = await dialog.locator('input[name^="alloc:"]').first().inputValue();
    check(first !== "" && cents(first) > 0, `the oldest invoice is not filled: "${first}"`);
    const record = dialog.getByRole("button", { name: "Record payment" });
    check(await record.isEnabled(), `Record payment is off: ${await dialog.locator("[data-save-blocked]").allInnerTexts()}`);
    await record.click();
    await dialog.waitFor({ state: "detached", timeout: WAIT });
    await page.waitForTimeout(300);

    // Ticked in the line's place, and the line gone.
    const recorded = "Payment from Addis Conference Centre, ETB 1,000.00, is recorded into undeposited funds and ticked on this deposit.";
    check((await mainText()).includes(recorded), `the deposit does not say "${recorded}"`);
    check((await page.locator('input[aria-label="Deposit 1,000.00 from Addis Conference Centre"]:checked').count()) >= 1, "no payment of 1,000.00 from Addis Conference Centre is ticked among the payments waiting");
    check((await $('input[aria-label="Line 1 amount"]').first().inputValue()) === "", "the line of 1,000.00 is still on the deposit");
    return "the note, the payment of 1,000.00 recorded from the line and ticked in its place (the deposit itself not saved)";
  });

  // ----- M. The number typed is the number saved -----
  // Before C: its closed books would refuse these expenses.
  let voucher = null;   // M1's expense, for M2
  await step("M1", "an expense under the person's own number: saved as typed and found by it; the same number refused as it is typed, with the next in the sequence to take", async () => {
    const own = `PV-${stamp}`;
    const fillExpense = async (amount) => {
      await open("/expenses/new");
      await discardKept("The expense form");
      await choose("#contact_id", BILL_SUPPLIER);
      await choose("#paid_from_account_id", BANK);
      await choose($('select[aria-label="Category"]').first(), FUEL);
      await $('[aria-label="Description"]').first().fill("E2E: fuel under our own voucher number");
      await $('input[aria-label="Amount"]').first().fill(amount);
    };
    const number = $("#number");
    await fillExpense("310");
    const first = await number.inputValue();
    check(first !== "", "the expense form shows no next number");
    if (await number.evaluate((el) => el.readOnly)) throw new Skip("custom numbers are off for expenses in these books");
    // A hidden field: $() finds visible elements only, so it is read from the page itself.
    check((await page.locator('input[name="number_suggested"]').first().evaluate((el) => el.value)) === first, "the form does not say which number it suggested");
    await number.fill(own);
    await page.locator("#number-hint", { hasText: "it is free" }).waitFor({ timeout: 20_000 });
    await send(page.getByRole("button", { name: "Save and close" }), at(`/expenses/${UUID}`));
    const saved = await textOf($("h1 span.num").first());
    check(saved === own, `the expense was saved as ${saved}, not the ${own} typed on its form`);
    voucher = { own, path: pathOf() };

    await open(`/expenses?search=${encodeURIComponent(own)}`);
    const found = await cellsOf("main table tbody tr");
    check(found.length === 1 && found[0].some((c) => c.includes(own)), `the expense list does not find ${own}: ${JSON.stringify(found.slice(0, 3))}`);

    // The next expense: the sequence carries on as if nothing had been typed, and the number just used is refused at once.
    await fillExpense("320");
    const next = await number.inputValue();
    check(next === first, `the sequence moved though the number typed was not from it: ${first} became ${next}`);
    await number.fill(own.toLowerCase());
    const refused = $("#number-hint[role=alert]");
    await refused.waitFor({ timeout: 20_000 });
    const why = await textOf(refused);
    check(/already used/i.test(why), `the number already used is not said under the field: "${why}"`);
    check((await number.getAttribute("aria-invalid")) === "true", "the field with a number already used is not marked");
    await refused.getByRole("button", { name: `Use ${next}` }).click();
    check((await number.inputValue()) === next, `Use ${next} did not put the next number back: the field says ${await number.inputValue()}`);
    check(!(await $("#number-hint[role=alert]").count()), "the refusal stays after the next number is taken");
    return `saved as ${own} and found by it; ${own.toLowerCase()} refused as typed, ${next} put back; the second expense not saved`;
  });

  await step("M2", "a posted expense takes another number, from Change number and from its edit form: the page shows the new one, its Activity keeps each one it had, the list finds it by the new one", async () => {
    if (!voucher) throw new Skip("M1 did not save its expense");
    // Numbers that are not part of one another, so finding one in the page is not finding another.
    const second = `PW-${stamp}`;
    const third = `PX-${stamp}`;
    const shown = () => textOf($("h1 span.num").first());
    await open(voucher.path);
    check((await shown()) === voucher.own, `the expense is ${await shown()}, not ${voucher.own} as M1 saved it`);

    // From the More menu: the number alone, with a reason. The books are not touched.
    await $('details[data-menu] > summary:has-text("More")').first().click();
    const change = page.getByRole("button", { name: "Change number", exact: true });
    check(await change.count(), "the posted expense's More menu has no Change number");
    await change.click();
    await $("#renumber-number").fill(second);
    await $("#renumber-reason").fill(`E2E M2 ${stamp}: the number on the voucher`);
    await page.getByRole("button", { name: "Save new number" }).click();
    for (const until = Date.now() + 40_000; (await shown()) !== second && Date.now() < until;) await page.waitForTimeout(400);
    check((await shown()) === second, `after Change number the expense is ${await shown()}, not ${second}: ${(await refusals()) || "nothing was refused"}`);
    await settle();

    // From its edit form: the number is a field there, and goes with the edit and its reason.
    const editing = at(`/expenses/${UUID}/edit`);
    await page.getByRole("link", { name: "Edit", exact: true }).first().click();
    for (const until = Date.now() + 40_000; !editing(new URL(page.url())) && Date.now() < until;) {
      // Reconciled or in closed books, the edit is confirmed first (components/ConfirmEdit.tsx).
      const yes = page.getByRole("dialog").getByRole("button", { name: "Yes, edit it" });
      if (await yes.count()) await yes.first().click();
      await page.waitForTimeout(400);
    }
    check(editing(new URL(page.url())), `Edit on the posted expense did not open its edit form: ${pathOf()}`);
    await landed();
    const number = $("#number");
    check((await number.inputValue()) === second, `the edit form shows ${await number.inputValue()} as the expense's number, not ${second}`);
    check(!(await number.evaluate((el) => el.readOnly)), "the number of a posted expense cannot be typed on its edit form");
    await number.fill(third);
    await page.locator("#number-hint", { hasText: "it is free" }).waitFor({ timeout: 20_000 });
    const reason = `E2E M2 ${stamp}: numbered again from the book`;
    await $("#reason").fill(reason);
    await send(page.getByRole("button", { name: "Save and close" }), at(`/expenses/${UUID}`));
    check((await shown()) === third, `after the edit the expense is ${await shown()}, not the ${third} typed on its edit form`);

    const history = await textOf($('section[aria-label="History"]').first());
    check(/Number changed/.test(history), `the expense's Activity does not say "Number changed": ${history.slice(0, 300)}`);
    for (const had of [voucher.own, second]) check(history.includes(had), `the expense's Activity does not keep ${had}, a number it had: ${history.slice(0, 400)}`);
    check(history.includes(reason), `the expense's Activity does not keep the reason "${reason}"`);

    await open(`/expenses?search=${encodeURIComponent(third)}`);
    const found = await cellsOf("main table tbody tr");
    check(found.length === 1 && found[0].some((c) => c.includes(third)), `the expense list does not find ${third}: ${JSON.stringify(found.slice(0, 3))}`);
    await open(`/expenses?search=${encodeURIComponent(voucher.own)}`);
    // The list's own "No expense found for …" line names what was searched: only rows of expenses count.
    const old = (await cellsOf("main table tbody tr")).filter((r) => r.length > 1);
    check(!old.some((r) => r.some((c) => c.includes(voucher.own))), `the expense list still shows ${voucher.own}: ${JSON.stringify(old.slice(0, 3))}`);
    return `${voucher.own} became ${second} from Change number, then ${third} on its edit form; its Activity keeps both`;
  });

  await step("M3", "a record is found by either of its numbers: an expense by ours or by its receipt's, from the top bar, on the transaction list and in the general ledger", async () => {
    // Each with a figure in it (the top bar looks up numbers, not words), and neither a part of the other.
    const ours = `PY-${stamp}-1`;
    const theirs = `RN-${stamp}-2`;
    await open("/expenses/new");
    await discardKept("The expense form");
    await choose("#contact_id", BILL_SUPPLIER);
    await choose("#paid_from_account_id", BANK);
    await choose($('select[aria-label="Category"]').first(), FUEL);
    await $('[aria-label="Description"]').first().fill("E2E: fuel, found by either number");
    await $('input[aria-label="Amount"]').first().fill("330");
    const number = $("#number");
    if (await number.evaluate((el) => el.readOnly)) throw new Skip("custom numbers are off for expenses in these books");
    await number.fill(ours);
    await page.locator("#number-hint", { hasText: "it is free" }).waitFor({ timeout: 20_000 });
    await $("#reference").fill(theirs);
    await send(page.getByRole("button", { name: "Save and close" }), at(`/expenses/${UUID}`));
    const saved = pathOf();

    // The top bar, from another page: the row of the expense for what was typed.
    const lookUp = async (typed) => {
      await open("/expenses");
      const box = page.locator('dialog[aria-label="Search Evenbooks"] input[role="combobox"]');
      await page.keyboard.press("Control+K");
      await box.waitFor({ timeout: 3_000 }).catch(() => {});
      if (!(await box.isVisible().catch(() => false))) await $('button[aria-keyshortcuts="Control+K Meta+K"]').first().click();
      await box.fill(typed);
      // The record's own row is labelled with its number; the "Find … matching" rows only quote what was typed.
      const row = page.locator('#palette-results [role="option"]').filter({ has: page.locator("span.font-semibold", { hasText: new RegExp(`^${ours}$`) }) }).first();
      await row.waitFor({ timeout: 30_000 }).catch(() => {});
      check(await row.count(), `the top bar's search finds no record for ${typed}: ${tidy(await page.locator("#palette-results").innerText().catch(() => "")).slice(0, 300)}`);
      return row;
    };
    const byOurs = tidy(await (await lookUp(ours.toLowerCase())).innerText());
    check(/Expense/.test(byOurs) && byOurs.includes(`their no. ${theirs}`), `found by ${ours}, the expense is not named with its receipt's number: "${byOurs}"`);
    await page.keyboard.press("Escape");
    const byTheirs = await lookUp(theirs);
    check(tidy(await byTheirs.innerText()).includes(`their no. ${theirs}`), `found by ${theirs}, the row does not say it is their number: "${tidy(await byTheirs.innerText())}"`);
    await byTheirs.click();
    await page.waitForURL(at(`/expenses/${UUID}`));
    await landed();
    check(pathOf() === saved, `the row found by ${theirs} opened ${pathOf()}, not the expense ${saved}`);

    // The transaction list, narrowed by Number to the receipt's number: the expense, with both numbers in its row.
    await open(`/reports/transaction-list?number=${encodeURIComponent(theirs)}`);
    const heads = (await $("main table thead th").allTextContents()).map(tidy);
    check(heads.some((h) => /Supplier or customer ref\./.test(h)), `the transaction list has no column for their number: ${heads.join(", ")}`);
    const listed = (await cellsOf("main table tbody tr")).filter((r) => r.some((c) => c === ours));
    check(listed.length === 1 && listed[0].some((c) => c === theirs), `the transaction list for Number ${theirs} does not show ${ours} once with ${theirs}: ${JSON.stringify(listed.slice(0, 3))}`);

    // The general ledger the same way: every line of the expense's entry, each with both numbers.
    await open(`/reports/general-ledger?number=${encodeURIComponent(theirs)}`);
    const ledger = (await cellsOf("main table tbody tr")).filter((r) => r.some((c) => c === ours));
    check(ledger.length >= 2, `the general ledger for Number ${theirs} shows ${ledger.length} lines of ${ours}, not both sides of its entry`);
    check(ledger.every((r) => r.some((c) => c === theirs)), `a line of ${ours} in the general ledger does not show ${theirs}: ${JSON.stringify(ledger.slice(0, 3))}`);
    // A part of their number is not the number.
    await open(`/reports/transaction-list?number=${encodeURIComponent(theirs.slice(0, -1))}`);
    const part = (await cellsOf("main table tbody tr")).filter((r) => r.some((c) => c === ours));
    check(part.length === 0, `the transaction list finds ${ours} by a part of its receipt's number`);
    return `${ours} found by ${theirs} from the top bar, on the transaction list and in the general ledger (${ledger.length} lines)`;
  });

  // ----- N. Paying in another currency, unmistakable -----
  // Before C, whose closed books would refuse the bill and its payment.

  await step("N1", "a USD bill paid from the birr account by typing birr against it: the bill falls by the dollars, the bank by the birr, and the exchange loss is booked", async () => {
    const billNo = `E2E-${stamp}-N1`;
    await postDocument("bill", async () => {
      await choose("#contact_id", BILL_SUPPLIER);
      await $("#reference").fill(billNo);
      await $("#currency").selectOption("USD");
      await $("#fx_rate").waitFor();
      await $("#fx_rate").fill("150");
      await choose($('select[aria-label="Category"]').first(), FUEL);
      await $('[aria-label="Description"]').first().fill("E2E: lubricants, invoiced in dollars");
      await $('input[aria-label="Amount"]').first().fill("1000");
    });
    const bill = pathOf();
    const ours = await textOf($("h1 span.num").nth(1));
    check(/USD/.test(await figure("Balance due")), `the bill's balance is not in USD: ${await figure("Balance due")}`);
    const owed = cents(await figure("Balance due"));
    check(owed >= 100_000, `the USD bill owes ${await figure("Balance due")}, less than the 1,000.00 entered`);

    await page.getByRole("link", { name: "Pay this bill", exact: true }).click();
    await page.waitForURL(at("/payments-made/new"));
    await landed();
    await discardKept("The payment form");
    check(new URL(page.url()).searchParams.get("currency") === "USD", `Pay this bill on a USD bill opened ${page.url()}, without its currency`);
    const choice = $("#currency_choice");
    if (await choice.count()) {
      check((await choice.inputValue()) === "USD", `opened from a USD bill, Pay bills shows the ${await choice.inputValue()} bills`);
      check((await textOf($('label[for="currency_choice"]').first())) === "Bills in", `the currency list is labelled "${await textOf($('label[for="currency_choice"]').first())}", not "Bills in"`);
    }
    await choose("#account_id", BANK);   // kept in birr
    await $("#fx_rate").waitFor();
    await $("#fx_rate").fill("152");
    await page.waitForTimeout(400);
    const heads = (await $('section[aria-label="Bills to pay"] thead th').allTextContents()).map(tidy);
    for (const h of ["Open balance (USD)", "Pay now (USD)", "Pay now (ETB)"]) check(heads.includes(h), `the bills' table has no "${h}" column: ${heads.join(" | ")}`);
    for (const [id, label] of [["amount", "Amount paid (USD)"], ["withholding", "Tax withheld (USD)"], ["fee", "Bank fee (USD)"]]) {
      check((await textOf($(`label[for="${id}"]`).first())) === label, `the field #${id} is labelled "${await textOf($(`label[for="${id}"]`).first())}", not "${label}"`);
    }

    const dollars = $(`input[aria-label="Pay ${ours}"]`).first();
    const birr = $(`input[aria-label="Pay ${ours} in ETB"]`).first();
    check(await dollars.count() && await birr.count(), `the row of ${ours} has no Pay now field in each currency`);
    check(await birr.isEnabled(), "with a rate typed, the birr column is still off");

    // Birr typed in the dollar column: more than the bill owes, said with the dollars it would be, and a button that takes them.
    await dollars.fill("76100");
    await page.waitForTimeout(400);
    check((await mainText()).includes(`${ours} owes only USD ${money(owed)}.`), `76,100.00 typed against ${ours} does not say "${ours} owes only USD ${money(owed)}."`);
    const guess = $("[data-currency-guess]");
    check((await guess.count()) === 1, `a birr figure in the dollar column is asked about ${await guess.count()} times, not once`);
    check((await textOf(guess.first())).includes("If 76,100.00 is ETB, that is USD 500.66."), `the note under the row says: "${await textOf(guess.first())}"`);
    await guess.first().getByRole("button", { name: "Use USD 500.66", exact: true }).click();
    await page.waitForTimeout(400);
    check((await dollars.inputValue()) === "500.66", `Use USD 500.66 left "${await dollars.inputValue()}" against the bill`);
    check(cents(await $("#account_amount").inputValue()) === 7_610_032, `USD 500.66 at 152 shows ${await $("#account_amount").inputValue()} paid in ETB, not 76,100.32`);

    // The same figure typed in the birr column: the dollars follow, and the birr is what the bank pays, to the cent.
    await birr.fill("76100");
    await page.waitForTimeout(400);
    check((await dollars.inputValue()) === "500.66", `76,100 typed in birr gives "${await dollars.inputValue()}" dollars, not 500.66`);
    check(cents(await $("#amount").inputValue()) === 50_066, `the amount paid reads ${await $("#amount").inputValue()}, not USD 500.66`);
    check(cents(await $("#account_amount").inputValue()) === 7_610_000, `the amount paid in ETB reads ${await $("#account_amount").inputValue()}, not the 76,100.00 typed`);
    check((await $("#fx_rate").inputValue()) === "151.999361", `the rate worked out from the birr typed reads ${await $("#fx_rate").inputValue()}, not 151.999361`);
    const full = await textOf($("[data-payment-in-full]").first());
    check(full.startsWith(`Pays USD 500.66 of ${ours} · ETB 76,100.00 leaves `) && full.endsWith(" at 151.999361"), `the line above the save bar says: "${full}"`);
    const loss = await textOf($("[data-exchange-note]").first());
    check(/^Exchange loss ETB 1,001\.00: /.test(loss) && loss.includes("150.00"), `the exchange note says: "${loss}"`);

    await send(page.getByRole("button", { name: "Save and close" }), at(`/payments-made/${UUID}`));
    check(cents(await figure("Paid in ETB")) === 7_610_000, `the recorded payment shows ${await figure("Paid in ETB")} paid in ETB, not 76,100.00`);
    check((await figure("Rate")).includes("151.999361"), `the recorded payment's rate reads "${await figure("Rate")}"`);
    check(cents(await figure("Exchange loss")) === 100_100, `the recorded payment's exchange loss reads ${await figure("Exchange loss")}, not ETB 1,001.00`);
    await open(bill);
    check(cents(await figure("Balance due")) === owed - 50_066, `after the payment the bill owes ${await figure("Balance due")}, not USD ${money(owed - 50_066)}`);
    return `bill ${billNo} (${ours}), USD ${money(owed)}: USD 500.66 paid with ETB 76,100.00 from the bank at 151.999361, exchange loss ETB 1,001.00`;
  });

  // ----- O. Saving behaves the same on every document -----
  // Before C, as M and N: these post.
  await step("O1", "an expense that cannot be posted is kept as a draft and its page says why; put right, it posts under the same number", async () => {
    // What refuses a posting in these books: the opening balances locked in E1 take nothing dated on or before the
    // conversion date. The draft itself is saved with any date up to today.
    if (!conversion) {
      await open("/opening-balances");
      const as = /as at (\d{2}\/\d{2}\/\d{4})/.exec(await mainText());
      if (!as) throw new Skip("the opening balances are not locked in these books (E1 did not run), so nothing refuses a posting");
      conversion = as[1];
    }
    await open("/expenses/new");
    await discardKept("The expense form");
    await choose("#contact_id", BILL_SUPPLIER);
    await choose("#paid_from_account_id", BANK);
    await choose($('select[aria-label="Category"]').first(), FUEL);
    await $('[aria-label="Description"]').first().fill(`E2E O1 ${stamp}: dated in the old books`);
    await $('input[aria-label="Amount"]').first().fill("330");
    const today = await $("#issue_date").inputValue();
    check(today !== "" && today !== conversion, `the expense form opened dated "${today}"`);
    await $("#issue_date").fill(conversion);
    await send(page.getByRole("button", { name: "Save and close" }), at(`/expenses/${UUID}`));

    // Saved, not posted: the draft is open, under its number, and says why.
    const draft = pathOf();
    check(new URL(page.url()).searchParams.get("posted") === "0", `an expense dated ${conversion}, in the locked opening balances, opened as ${page.url().replace(base, "")}: posted, or with no word that it was not`);
    const number = await textOf($("h1 span.num").first());
    check(number !== "", "the draft kept has no number");
    check(/Draft/.test(await textOf($("h1").first())), `the expense kept is not a draft: its title reads "${await textOf($("h1").first())}"`);
    const why = await textOf($("[data-not-posted]").first());
    check(/^Saved as a draft, not posted\. /.test(why) && /opening balances are locked/i.test(why), `the draft's page does not say why it was not posted: "${why}"`);
    check(await page.getByRole("button", { name: "Post", exact: true }).count(), "the draft's page has no Post button");

    // Opened again without the flag, it is a draft like any other: the reason was for the save that was refused.
    await open(draft);
    check(!(await $("[data-not-posted]").count()), "the draft still says it was not posted when opened from its own address");
    check(/Draft/.test(await textOf($("h1").first())), "the expense is no longer a draft when opened again");

    // Put right from Edit draft, it posts under the number it was saved with.
    await open(`${draft}/edit`);
    await $("#issue_date").fill(today);
    await send(page.getByRole("button", { name: "Save and close" }), at(draft));
    check(!page.url().includes("posted=0"), `dated ${today} the expense was still not posted: ${await textOf($("[data-not-posted]").first()).catch(() => "no reason shown")}`);
    const title = await textOf($("h1").first());
    check(!/Draft/.test(title), `dated ${today} the expense is still a draft: its title reads "${title}"`);
    check((await textOf($("h1 span.num").first())) === number, `posted, the expense is ${await textOf($("h1 span.num").first())}, not the ${number} it was saved as`);
    return `expense ${number}: dated ${conversion} kept as a draft ("${why.slice(0, 110)}"), dated ${today} posted`;
  });

  await step("O2", "a credit note saved and posted in one step: Save draft beside Save and close, posted when it opens, the invoice owing that much less", async () => {
    await postDocument("invoice", async () => {
      await choose("#contact_id", CUSTOMER);
      await choose($('select[aria-label="Product/service"]').first(), SERVICE);
      const price = $('input[aria-label="Unit price"]').first();
      if ((await price.inputValue()).trim() === "") await price.fill("6500");
      await $('input[aria-label="Quantity"]').first().fill("2");
    });
    const invoice = pathOf();
    const number = await textOf($("h1 span.num").first());
    const total = cents(await figure("Total"));
    check(total > 0 && total % 2 === 0, `the posted invoice's total is ${await figure("Total")}`);

    await open(`${invoice}/credit-note`);
    await discardKept("The credit note form");
    check(await page.getByRole("button", { name: "Save draft", exact: true }).count(), "the credit note form has no Save draft");
    check(!(await page.getByRole("button", { name: "Save credit note" }).count()), "the credit note form still has its old Save credit note button");
    // A credit is for the one invoice it corrects: there is no empty one to open next.
    check(!(await page.getByRole("button", { name: "Save and new" }).count()), "the credit note form offers Save and new");
    await $("#notes").fill(`E2E O2 ${stamp}: one of the two events cancelled`);
    await $('input[aria-label="Quantity"]').first().fill("1");
    await send(page.getByRole("button", { name: "Save and close", exact: true }), (u) => at(`/invoices/${UUID}`)(u) && u.pathname !== invoice);
    check(!/posted=(0|sent)/.test(page.url()), `the credit note was saved but not posted: ${await textOf($("[data-not-posted], [data-sent-for-approval]").first()).catch(() => "no reason shown")}`);
    const title = await textOf($("h1").first());
    check(/Credit note/.test(title) && !/Draft|Awaiting approval/.test(title), `the credit note is not posted: its title reads "${title}"`);
    const credit = await textOf($("h1 span.num").first());
    check(!(await page.getByRole("button", { name: /^(Post|Approve and post)$/ }).count()), "the posted credit note still offers Post");

    // Posted, it came off what the invoice owes at once.
    await open(invoice);
    check(cents(await figure("Balance due")) === total / 2, `after the credit note invoice ${number} owes ${await figure("Balance due")}, not ${money(total / 2)}`);
    return `invoice ${number}, ${money(total)}: credit note ${credit} for ${money(total / 2)} posted from its form`;
  });

  // ----- P. The same three buttons on every entry form -----
  // Before C, as O: it posts.
  await step("P1", "Save draft, Save and new, Save and close on every entry form; Save and new posts an expense and opens an empty form that names it", async () => {
    const THREE = "Save draft | Save and new | Save and close";
    const forms = ["/invoices/new", "/bills/new", "/expenses/new", "/sales-receipts/new", "/quotes/new", "/sales-orders/new", "/purchase-orders/new", "/journal/new", "/banking/deposits/new"];
    for (const form of forms) {
      await open(form);
      const shown = (await $('[data-entry-bar] button[type="submit"]').allInnerTexts()).map(tidy).join(" | ");
      check(shown === THREE, `${form} has "${shown}" in its save bar, not "${THREE}"`);
      const main = $("[data-entry-bar] button[data-entry-main]");
      check((await main.count()) === 1 && (await textOf(main.first())) === "Save and close", `${form}: Ctrl+Enter does not press Save and close`);
      // Said beside the buttons when saving is more than posting; nothing where it simply posts.
      const says = (await $("[data-save-says]").count()) ? await textOf($("[data-save-says]").first()) : "";
      const expected = form === "/quotes/new" ? "Saving marks it as sent." : form === "/sales-orders/new" ? "Saving confirms it." : form === "/purchase-orders/new" ? "Saving issues it to the supplier." : "";
      check(says === expected, `${form} says "${says}" beside its save buttons, not "${expected}"`);
    }

    // Save and new: the expense is posted, and the form opens again for the next one.
    await open("/expenses/new");
    await discardKept("The expense form");
    await choose("#contact_id", BILL_SUPPLIER);
    await choose("#paid_from_account_id", BANK);
    await choose($('select[aria-label="Category"]').first(), FUEL);
    await $('[aria-label="Description"]').first().fill(`E2E P1 ${stamp}: saved with Save and new`);
    await $('input[aria-label="Amount"]').first().fill("210");
    await send(page.getByRole("button", { name: "Save and new" }), (u) => u.pathname === "/expenses/new" && u.searchParams.has("open"));

    // The form that opens says which expense was saved, and is a new one: empty, under another number.
    const number = new URL(page.url()).searchParams.get("saved") ?? "";
    check(number !== "", `Save and new opened ${page.url().replace(base, "")}, with no number of what was saved`);
    const saved = $("[data-saved-note]").first();
    await saved.waitFor({ timeout: WAIT });
    const said = await textOf(saved);
    check((await saved.getAttribute("data-saved-note")) === "saved" && said.startsWith(`Saved ${number}.`), `the empty form says "${said}", not that ${number} was saved`);
    check((await $('input[aria-label="Amount"]').first().inputValue()).trim() === "", "after Save and new the amount of the saved expense is still in the form");
    check((await $('[aria-label="Description"]').first().inputValue()).trim() === "", "after Save and new the description of the saved expense is still in the form");
    check(!(await page.getByRole("button", { name: "Discard it" }).count()), "after Save and new the form holds the saved expense as unfinished input");
    const next = (await $("#number").inputValue()).trim();
    check(next !== number, `the new form still shows ${number}, the number just used`);
    check((await $('[data-entry-bar] button[type="submit"]').allInnerTexts()).map(tidy).join(" | ") === THREE, "the form opened by Save and new has not the three save buttons");

    // Open it: the expense saved, posted under that number.
    await saved.getByRole("link", { name: "Open it" }).click();
    await page.waitForURL(at(`/expenses/${UUID}`));
    await landed();
    const title = await textOf($("h1").first());
    check((await textOf($("h1 span.num").first())) === number, `Open it leads to "${title}", not expense ${number}`);
    check(!/Draft/.test(title), `Save and new left expense ${number} a draft: its title reads "${title}"`);
    check(cents(await figure("Total paid")) >= 21000, `expense ${number} was saved with ${await figure("Total paid")}, not the 210.00 typed`);
    return `${forms.length} forms with the three buttons; expense ${number} posted by Save and new, the form opened again${next ? ` under ${next}` : ""}`;
  });

  // ----- Q. The cards of lines can be minimised -----
  // On the purchase order form, which no other step uses: the choice is remembered, and is put back at the end.
  await step("Q1", "a card of lines minimised by its title: one line with its count and amount, nothing typed lost, remembered when the form opens again", async () => {
    await open("/purchase-orders/new");
    await discardKept("The purchase order form");
    const card = $('section[aria-label="Category details"]').first();
    const title = card.locator("button[data-line-card]");
    const amount = card.locator('input[aria-label="Amount"]').first();
    check((await title.getAttribute("aria-expanded")) === "true", "Category details does not open with its lines shown");
    // An amount is enough for a line to count as filled in.
    await amount.fill("330");

    // Minimised: one line in place of the rows, which are still in the page.
    await title.click();
    check((await title.getAttribute("aria-expanded")) === "false", "clicking its title did not minimise Category details");
    const says = await textOf(card.locator("[data-line-card-summary]").first());
    check(/^1 line · [A-Z]{3} 330\.00$/.test(says), `minimised, Category details says "${says}", not its one line of 330.00`);
    check(!(await amount.isVisible()), "minimised, the lines of Category details still show");
    const other = $('section[aria-label="Item details"] button[data-line-card]');
    if (await other.count()) check((await other.first().getAttribute("aria-expanded")) === "true", "minimising Category details minimised Item details too");

    // Opened again, what was typed is there.
    await title.click();
    check(await amount.isVisible(), "clicking its title again did not show the lines");
    check(Number((await amount.inputValue()).replace(/,/g, "")) === 330, `opened again, the amount reads "${await amount.inputValue()}", not the 330.00 typed`);

    // Remembered: minimised again, it is minimised when the form is opened afresh. Then put back as it was.
    await title.click();
    await open("/purchase-orders/new");
    const again = $('section[aria-label="Category details"] button[data-line-card]').first();
    await page.waitForFunction(() => document.querySelector('section[aria-label="Category details"] button[data-line-card]')?.getAttribute("aria-expanded") === "false", null, { timeout: WAIT })
      .catch(() => { throw new Error("opened afresh, the purchase order form does not remember that Category details was minimised"); });
    await again.click();
    check((await again.getAttribute("aria-expanded")) === "true", "Category details could not be opened again on the form opened afresh");
    await discardKept("The purchase order form");
    return `Category details minimised to "${says}", opened with its 330.00, and remembered`;
  });

  // ----- R. Tax withheld, added as a line -----
  await step("R1", "an expense with tax withheld added as a line: worked out from the tax's rate, a row under the Subtotal, the supplier paid the rest, withholding payable credited", async () => {
    await open("/expenses/new");
    await discardKept("The expense form");
    await choose("#contact_id", BILL_SUPPLIER);
    await choose("#paid_from_account_id", BANK);
    await choose($('select[aria-label="Category"]').first(), FUEL);
    await $('[aria-label="Description"]').first().fill(`E2E R1 ${stamp}: tax withheld as a line`);
    await $('input[aria-label="Amount"]').first().fill("12000");
    check(!(await $('section[aria-label="Withholding"]').count()), "the expense form shows a Withholding card before any withholding is added");

    // + Add withholding, beside + Add line: a card of its own under the lines, with one line.
    await $('button[data-assist="add-withholding"]').first().click();
    const card = $('section[aria-label="Withholding"]').first();
    await card.waitFor();
    const rows = card.locator("table[data-withholding-lines] tbody tr");
    check((await rows.count()) === 1, `+ Add withholding gave ${await rows.count()} lines, not one`);
    await choose(card.locator('select[aria-label="Withholding tax of line 1"]'), /3%/);
    // Left to follow the document: what it is on is the lines before tax, the amount 3% of that.
    const on = card.locator('input[aria-label="What withholding line 1 is worked out on"]');
    const amount = card.locator('input[aria-label="Tax withheld on line 1"]');
    for (const field of [on, amount]) { await field.fill(""); await field.blur(); }
    await page.waitForTimeout(400);
    const exempt = await refusals();
    if (/exemption certificate/.test(exempt)) throw new Skip(`the supplier holds a withholding exemption certificate, so nothing is withheld: "${exempt}"`);
    const base = cents(await on.inputValue());
    const withheld = cents(await amount.inputValue());
    check(base > 0 && withheld === Math.round(base * 0.03), `3% on ${await on.inputValue()} is worked out as "${await amount.inputValue()}"`);

    // The totals: the line under the Subtotal, the Total as it is, and after it what the supplier is paid.
    const total = cents(await figure("Total"));
    const row = await textOf($("[data-withheld-row]").first());
    check(row.includes(`on ${money(base)}`) && cents(row.slice(row.lastIndexOf("−"))) === -withheld, `the totals say of the withholding: "${row}", not 3% on ${money(base)}, −${money(withheld)}`);
    const paid = await textOf($("[data-withheld-rest]").first());
    check(/^Paid to the supplier/.test(paid) && cents(paid) === total - withheld, `the totals end with "${paid}", not Paid to the supplier ${money(total - withheld)}`);

    // The certificate's own amount typed: it stands, and the rate's is one click back.
    await amount.fill(money(withheld - 100));
    await page.waitForTimeout(300);
    check(cents(await textOf($("[data-withheld-rest]").first())) === total - withheld + 100, "another amount typed on the line did not change what the supplier is paid");
    await card.getByRole("button", { name: "Use it" }).click();
    await page.waitForTimeout(300);
    check(cents(await amount.inputValue()) === withheld, `Use it left the line at "${await amount.inputValue()}", not the ${money(withheld)} the rate gives`);
    await $("#withholding_certificate").fill(`WHT-R1-${stamp}`.slice(0, 60));

    await send(page.getByRole("button", { name: "Save and close" }), at(`/expenses/${UUID}`));
    check(!page.url().includes("posted=0"), `the expense was not posted: ${await textOf($("[data-not-posted]").first()).catch(() => "no reason shown")}`);
    const number = await textOf($("h1 span.num").first());
    // The saved page says the same: the row, the total, what the supplier was paid; and the entry credits 2310.
    const saved = await textOf($("[data-withheld-row]").first());
    check(saved.includes(`on ${money(base)}`) && cents(saved.slice(saved.lastIndexOf("−"))) === -withheld, `the saved expense says of the withholding: "${saved}"`);
    check(cents(await figure("Total")) === total, `the saved expense's total is ${await figure("Total")}, not the ${money(total)} the form showed`);
    check(cents(await textOf($("[data-withheld-rest]").first())) === total - withheld, `the saved expense ends with "${await textOf($("[data-withheld-rest]").first())}"`);
    const entry = (await cellsOf("main table tr")).filter((cells) => cells.some((c) => /^2310\b|Withholding tax payable/.test(c)));
    check(entry.some((cells) => cells.some((c) => /^\d[\d,]*\.\d{2}$/.test(c) && cents(c) === withheld)),
      `the expense's entry has no line of ${money(withheld)} on withholding payable: ${JSON.stringify(entry)}`);
    return `expense ${number}: 3% withheld on ${money(base)} is ${money(withheld)}, total ${money(total)}, the supplier paid ${money(total - withheld)}`;
  });

  let withheldBill = null;   // R2's bill, for R3
  await step("R2", "a bill with tax withheld added as a line: a row under the Subtotal, the supplier owed the rest, the balance due after it, withholding payable credited, and nothing more suggested when it is paid", async () => {
    const billNo = `E2E-${stamp}-R2`;
    let base = 0, withheld = 0, total = 0;
    await postDocument("bill", async () => {
      await choose("#contact_id", BILL_SUPPLIER);
      await $("#reference").fill(billNo);
      await choose($('select[aria-label="Category"]').first(), FUEL);
      await $('[aria-label="Description"]').first().fill(`E2E R2 ${stamp}: tax withheld on the bill`);
      await $('input[aria-label="Amount"]').first().fill("12000");
      check(!(await $('section[aria-label="Withholding"]').count()), "the bill form shows a Withholding card before any withholding is added");

      // + Add withholding, as on an expense: one line in a card of its own, left to follow the bill's lines.
      await $('button[data-assist="add-withholding"]').first().click();
      const card = $('section[aria-label="Withholding"]').first();
      await card.waitFor();
      await choose(card.locator('select[aria-label="Withholding tax of line 1"]'), /3%/);
      const on = card.locator('input[aria-label="What withholding line 1 is worked out on"]');
      const amount = card.locator('input[aria-label="Tax withheld on line 1"]');
      for (const field of [on, amount]) { await field.fill(""); await field.blur(); }
      await page.waitForTimeout(400);
      const exempt = await refusals();
      if (/exemption certificate/.test(exempt)) throw new Skip(`the supplier holds a withholding exemption certificate, so nothing is withheld: "${exempt}"`);
      base = cents(await on.inputValue());
      withheld = cents(await amount.inputValue());
      check(base > 0 && withheld === Math.round(base * 0.03), `3% on ${await on.inputValue()} is worked out as "${await amount.inputValue()}"`);

      // The totals: the line under the Subtotal, the Total as it is, and after it what the supplier is owed.
      total = cents(await figure("Total"));
      const row = await textOf($("[data-withheld-row]").first());
      check(row.includes(`on ${money(base)}`) && cents(row.slice(row.lastIndexOf("−"))) === -withheld, `the totals say of the withholding: "${row}", not 3% on ${money(base)}, −${money(withheld)}`);
      const owed = await textOf($("[data-withheld-rest]").first());
      check(/^Owed to the supplier/.test(owed) && cents(owed) === total - withheld, `the totals end with "${owed}", not Owed to the supplier ${money(total - withheld)}`);
      await $("#withholding_certificate").fill(`WHT-R2-${stamp}`.slice(0, 60));
    });
    check((await textOf($("h1 span.num").first())) === billNo, `the bill was posted as ${await textOf($("h1 span.num").first())}, not ${billNo}`);
    const ours = await textOf($("h1 span.num").nth(1));
    withheldBill = { path: pathOf(), billNo, withheld, total };

    // The saved bill: the same row, the total as it was, and a balance due that is the total less the tax withheld.
    const saved = await textOf($("[data-withheld-row]").first());
    check(saved.includes(`on ${money(base)}`) && cents(saved.slice(saved.lastIndexOf("−"))) === -withheld, `the saved bill says of the withholding: "${saved}"`);
    check(cents(await figure("Total")) === total, `the saved bill's total is ${await figure("Total")}, not the ${money(total)} the form showed`);
    const less = await textOf($("[data-withheld-less]").first());
    check(cents(less.slice(less.lastIndexOf("−"))) === -withheld, `the saved bill takes off "${less}", not the ${money(withheld)} withheld`);
    check(cents(await figure("Balance due")) === total - withheld, `the saved bill's balance due is ${await figure("Balance due")}, not ${money(total - withheld)}`);
    // Its entry: the tax withheld on withholding payable (the supplier is owed the rest, which is the balance above).
    const entry = (await cellsOf("main table tr")).filter((cells) => cells.some((c) => /^2310\b|Withholding tax payable/.test(c)));
    check(entry.some((cells) => cells.some((c) => /^\d[\d,]*\.\d{2}$/.test(c) && cents(c) === withheld)),
      `the bill's entry has no line of ${money(withheld)} on withholding payable: ${JSON.stringify(entry)}`);

    // Paying it: what is owed is the balance, and the payment suggests no second withholding for it.
    await page.getByRole("link", { name: "Pay this bill", exact: true }).click();
    await page.waitForURL(at("/payments-made/new"));
    await landed();
    await discardKept("The payment form");
    const pay = $(`input[aria-label="Pay ${ours}"]`).first();
    check(await pay.count(), `Pay bills lists no row for ${ours}`);
    await pay.fill(money(total - withheld));
    await pay.blur();
    await page.waitForTimeout(400);
    const hint = await textOf($("#withholding-hint").first());
    check(hint.includes(`${billNo} already has tax withheld on it`), `under Tax withheld the payment says "${hint}", not that ${billNo} already has its tax withheld`);
    // "suggested 360.00" is a suggestion; "nothing more is suggested for it" is the note itself.
    check(!/suggested\s+[\d−-]/.test(hint), `the payment still suggests withholding on a bill that carries its own: "${hint}"`);
    check((await $("#withholding").inputValue()).trim() === "", `Tax withheld on the payment is filled with "${await $("#withholding").inputValue()}"`);
    // Nothing is recorded here: what was typed is dropped, so the next payment form opens empty.
    await page.reload();
    await landed();
    const discard = page.getByRole("button", { name: "Discard it" });
    if (await discard.count()) await discard.first().click();
    return `bill ${billNo}: 3% withheld on ${money(base)} is ${money(withheld)}, total ${money(total)}, balance due ${money(total - withheld)}, no second suggestion on its payment`;
  }, []);

  await step("R3", "the bill's withholding certificate prints from the bill, its receipt number is changed after posting, and the withholding worksheet splits the register by tax", async () => {
    if (!withheldBill) throw new Skip("R2 did not post its bill");
    const { path, billNo, withheld, total } = withheldBill;

    // The certificate, from the bill: the bill before withholding, the tax, and what is payable to the supplier.
    await open(path);
    const print = $("a[data-withholding-certificate]").first();
    check(await print.count(), "the posted bill with tax withheld has no Print it beside its withholding receipt");
    await print.click();
    await page.waitForURL(at(`${path}/withholding-certificate`));
    await landed();
    const paper = await textOf($('section[aria-label="Withholding certificate"]').first());
    // The labels are set in capitals by the stylesheet, and that is how the page's text reads: the words are compared, not their case.
    const says = (words) => paper.toLowerCase().includes(words.toLowerCase());
    check(says("Amount of the bill, before withholding") && says("Payable to the supplier"), `the bill's certificate is worded as a payment's: "${paper.slice(0, 400)}"`);
    check(paper.includes(money(total)) && paper.includes(money(withheld)) && paper.includes(money(total - withheld)),
      `the certificate does not show ${money(total)}, ${money(withheld)} withheld and ${money(total - withheld)} payable: "${paper.slice(0, 400)}"`);

    // The receipt number, changed on the posted bill: the pop-up, a reason, and the bill shows the new one.
    const receipt = `WHT-R3-${stamp}`.slice(0, 60);
    await open(path);
    const change = $('button[data-assist="open-certificate"]').first();
    check(await change.count(), "the posted bill with tax withheld offers no way to change its receipt number");
    await change.click();
    await $("#certificate-number").fill(receipt);
    await $("#certificate-reason").fill(`E2E R3 ${stamp}: the receipt was written again`);
    await page.getByRole("button", { name: "Save number", exact: true }).click();
    for (const until = Date.now() + 40_000; !(await page.getByText(receipt).count()) && Date.now() < until;) await page.waitForTimeout(400);
    await open(path);
    const line = await textOf($("a[data-withholding-certificate]").first().locator("xpath=.."));
    check(line.includes(receipt), `after Save number the bill says "${line}", not the receipt number ${receipt}: ${(await refusals()) || "nothing was refused"}`);
    check(cents(await figure("Balance due")) === total - withheld, `changing the receipt number moved the balance due to ${await figure("Balance due")}`);

    // The worksheet of last month and this one: the bill in the register under its new number, and the total again, tax by tax.
    const now = new Date();
    const month = (offset, day) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, day)).toISOString().slice(0, 10);
    await open(`/tax?kind=withholding&from=${month(-1, 1)}&to=${month(1, 0)}`);
    const register = await textOf($("main").first());
    check(register.includes(receipt), `the withholding worksheet does not list the bill's receipt number ${receipt}`);
    const split = $("[data-withheld-by-tax]").first();
    check(await split.count(), "the withholding worksheet has no By tax table under the register");
    const rows = await split.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((td) => td.innerText.replace(/\s+/g, " ").trim())));
    const foot = await split.locator("tfoot tr").evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((td) => td.innerText.replace(/\s+/g, " ").trim())));
    check(rows.some((r) => /3%/.test(r[1] ?? "")), `By tax has no row at 3%: ${JSON.stringify(rows)}`);
    const sum = rows.reduce((t, r) => t + cents(r[r.length - 1]), 0);
    const whole = cents(foot[0]?.[foot[0].length - 1] ?? "");
    check(sum === whole, `By tax adds up to ${money(sum)}, not the register's ${money(whole)}: ${JSON.stringify(rows)}`);
    return `bill ${billNo}: certificate printed from the bill, receipt number now ${receipt}, By tax adds up to ${money(whole)} in ${rows.length} row(s)`;
  }, ["R2"]);

  await step("R4", "a bill with tax withheld typed as a line below zero on withholding payable: taken as typed, the supplier owed that much less, the VAT on the full price, and the line there again when the bill is opened to edit", async () => {
    const billNo = `E2E-${stamp}-R4`;
    const says = `withholding payable ${stamp}`;
    const lineRows = () => $('section[aria-label="Category details"] tbody tr');
    let total = 0, subtotal = 0;
    await postDocument("bill", async () => {
      await choose("#contact_id", BILL_SUPPLIER);
      await $("#reference").fill(billNo);
      await choose($('select[aria-label="Category"]').first(), FUEL);
      await $('[aria-label="Description"]').first().fill(`E2E R4 ${stamp}: a book`);
      await $('input[aria-label="Amount"]').first().fill("10000");
      await page.waitForTimeout(300);
      [total, subtotal] = [cents(await figure("Total")), cents(await figure("Subtotal"))];

      // The line typed as anyone would: the account, what it is, and a minus before the amount.
      await $('button[data-assist="add-line"]').first().click();
      const line = lineRows().last();
      await choose(line.locator('select[aria-label="Category"]'), /^2310\b/);
      await line.locator('[aria-label="Description"]').fill(says);
      await line.locator('input[aria-label="Amount"]').fill("-300");
      await page.waitForTimeout(400);
      const refused = await refusals();
      if (/exemption certificate/.test(refused)) throw new Skip(`the supplier holds a withholding exemption certificate, so nothing is withheld: "${refused}"`);
      check(!(await $("[data-sign-problem]").count()), `the line below zero is refused: "${await textOf($("[data-sign-problem]").first()).catch(() => "")}"`);
      const note = await textOf(line.locator("[data-typed-withheld]"));
      check(/credited to 2310\b.*owed this much less/.test(note), `under the line the form says "${note}"`);

      // The price and its VAT stay; the line is a row of its own, and the supplier is owed the rest.
      check(cents(await figure("Subtotal")) === subtotal && cents(await figure("Total")) === total, `the line changed the subtotal to ${await figure("Subtotal")} or the total to ${await figure("Total")}`);
      const row = await textOf($("[data-withheld-row]").first());
      check(row.startsWith(says) && cents(row.slice(row.lastIndexOf("−"))) === -30000, `the totals say of the line: "${row}"`);
      const owed = await textOf($("[data-withheld-rest]").first());
      check(/^Owed to the supplier/.test(owed) && cents(owed) === total - 30000, `the totals end with "${owed}", not Owed to the supplier ${money(total - 30000)}`);
      check(!(await $('section[aria-label="Withholding"]').count()), "the line opened a Withholding card as well");
    });
    check((await textOf($("h1 span.num").first())) === billNo, `the bill was posted as ${await textOf($("h1 span.num").first())}, not ${billNo}`);
    const path = pathOf();
    check(cents(await figure("Balance due")) === total - 30000, `the saved bill's balance due is ${await figure("Balance due")}, not ${money(total - 30000)}`);
    const entry = (await cellsOf("main table tr")).filter((cells) => cells.some((c) => /^2310\b|Withholding tax payable/.test(c)));
    check(entry.some((cells) => cells.some((c) => /^\d[\d,]*\.\d{2}$/.test(c) && cents(c) === 30000)), `the bill's entry has no line of 300.00 on withholding payable: ${JSON.stringify(entry)}`);

    // Opened to edit: the same two lines, the second as it was typed, and nothing in a Withholding card.
    await open(`${path}/edit`);
    await discardKept("The bill's edit form");
    const last = lineRows().last();
    check((await lineRows().count()) === 2, `the bill opens with ${await lineRows().count()} category lines, not two`);
    check((await last.locator('[aria-label="Description"]').inputValue()) === says && cents(await last.locator('input[aria-label="Amount"]').inputValue()) === -30000,
      `the line opens as "${await last.locator('[aria-label="Description"]').inputValue()}" ${await last.locator('input[aria-label="Amount"]').inputValue()}`);
    check(!(await $('section[aria-label="Withholding"]').count()), "the bill opens with the line in a Withholding card");
    return `bill ${billNo}: -300.00 typed on withholding payable, total ${money(total)}, balance due ${money(total - 30000)}, and the line there again to edit`;
  });

  // ----- S. A bank deposit out of scope of tax, and the columns of its form -----
  await step("S1", "a bank deposit out of scope of tax: the Tax column goes, nothing is added to what is typed, and the saved deposit says so", async () => {
    await open("/banking/deposits/new");
    await discardKept("The deposit form");
    const are = $("#amounts_are");
    if (!(await are.count())) throw new Skip("the company has no VAT or turnover tax rate, so the deposit form offers no Amounts are");
    await choose("#bank_account_id", BANK);
    const totals = () => textOf($('[data-assist="deposit-totals"]').first());

    // Before tax, a line takes a tax code and its tax is added.
    await are.selectOption("exclusive");
    await choose($('select[aria-label="Line 1 account"]').first(), /^3050 /);   // Owner's capital
    await $('input[aria-label="Line 1 amount"]').first().fill("1000");
    const tax = $('select[aria-label="Line 1 tax"]').first();
    check(await tax.count(), "with amounts before tax, the line has no Tax list");
    const fifteen = await tax.evaluate((el) => [...el.options].find((o) => /15%/.test(o.text))?.value ?? null);
    if (fifteen) {
      await tax.selectOption(fifteen);
      await page.waitForTimeout(300);
      const withTax = await totals();
      check(/Total banked [A-Z]{3} 1,150\.00/.test(withTax), `with a 15% tax on 1,000.00 before tax the totals say: "${withTax}"`);
    } else note("S1: no 15% rate is offered on a deposit line, so the tax added to an amount before tax was not read");

    // Out of scope of tax: the Tax column goes, and what is typed is what is banked.
    await are.selectOption("out_of_scope");
    await page.waitForTimeout(300);
    check(!(await $('select[aria-label="Line 1 tax"]').count()), "out of scope of tax, the line still has its Tax list");
    check((await mainText()).includes("No tax on any line, and left off the VAT return."), "the form does not say what out of scope of tax means");
    const plain = await totals();
    check(/Total banked [A-Z]{3} 1,000\.00/.test(plain) && !/Subtotal/.test(plain), `out of scope of tax the totals say: "${plain}"`);

    // Saved: the deposit says so, with no Tax column and nothing added.
    await $('[aria-label="Line 1 description"]').first().fill(`E2E S1 ${stamp}: money put in, outside tax`);
    await send(page.getByRole("button", { name: "Save and close" }), at(`/banking/deposits/${UUID}`));
    const deposit = pathOf();
    const saved = await mainText();
    check(await $('[data-amounts-are="out_of_scope"]').count(), `the saved deposit does not say it is out of scope of tax: "${saved.slice(0, 300)}"`);
    const heads = (await $("main th").allInnerTexts()).map((t) => tidy(t).toLowerCase());   // shown in capitals: compared by their words
    check(!heads.includes("tax"), `the saved deposit's lines have a Tax column: ${heads.join(", ")}`);
    check(saved.includes("1,000.00") && !saved.includes("1,150.00"), `the saved deposit does not show 1,000.00 alone: "${saved.slice(0, 300)}"`);

    // Its edit opens the same way.
    await open(`${deposit}/edit`);
    const kept = await $("#amounts_are").inputValue();
    check(kept === "out_of_scope", `the deposit's edit opens with Amounts are "${kept}"`);
    check(!(await $('select[aria-label="Line 1 tax"]').count()), "the deposit's edit shows a Tax list on its line");
    return "a deposit of 1,000.00 out of scope of tax: no Tax column on the form, the saved deposit or its edit, and nothing added to what was typed";
  });

  await step("S2", "Class taken off the bank deposit form under Settings, Forms: the column goes there and stays on the journal entry", async () => {
    // The headings are shown in capitals by the stylesheet, and that is how the browser gives their text: compared by their words.
    const heads = async () => (await $("main th").allInnerTexts()).map((t) => tidy(t).toLowerCase());
    const columnsBox = () => $('input[name="bank_deposit.class"]').first();
    const saveForms = async () => {
      await page.getByRole("button", { name: "Save form content" }).first().click();
      await $("[data-sticky-actions] [aria-live]").filter({ hasText: "Saved. New invoices and bills show these fields." }).first().waitFor({ timeout: WAIT });
      await settle();
    };

    // A class to choose: the column shows only once there is one.
    const name = `E2E desk ${stamp}`;
    await open("/settings/tracking");
    const kind = $('select[name="kind"]');
    if (!(await kind.count())) throw new Skip("this role cannot add a class under Settings, Tracking");
    await kind.first().selectOption("class");
    await $('input[name="code"]').first().fill(`S2${stamp}`);
    await $('input[name="name"]').first().fill(name);
    await $("form").filter({ has: page.locator('select[name="kind"]') }).first().getByRole("button", { name: "Add", exact: true }).click();
    await $("main li").filter({ hasText: name }).first().waitFor({ timeout: WAIT });
    await settle();

    await open("/banking/deposits/new");
    await discardKept("The deposit form");
    check((await heads()).includes("class"), `with a class to choose, the deposit's lines have no Class column: ${(await heads()).join(", ")}`);
    const customize = $('[data-page-title] a[href="/settings/forms#form-columns"]');
    check(await customize.count(), "the deposit form has no Customize this form in its title row");

    // Customize this form opens the two forms' columns; Class is unticked for the bank deposit only.
    await customize.first().click();
    await page.waitForURL(at("/settings/forms"));
    await landed();
    check(await columnsBox().count(), "Settings, Forms has no Class box for the bank deposit form");
    check(await columnsBox().isChecked(), "the bank deposit's Class column is not on to begin with");
    check(await $('input[name="journal.class"]').first().isChecked(), "the journal entry's Class column is not on to begin with");
    await columnsBox().uncheck();
    await saveForms();
    try {
      await open("/banking/deposits/new");
      await discardKept("The deposit form");
      const after = await heads();
      check(!after.includes("class"), `Class is off for the bank deposit form, and its lines still have the column: ${after.join(", ")}`);
      check(after.some((h) => /^amount/.test(h)), `the deposit's other columns are gone too: ${after.join(", ")}`);
      await open("/journal/new");
      await discardKept("The journal form");
      check((await heads()).includes("class"), `Class was taken off the bank deposit form only, and the journal entry lost it too: ${(await heads()).join(", ")}`);
      check(await $('[data-page-title] a[href="/settings/forms#form-columns"]').count(), "the journal entry has no Customize this form in its title row");
    } finally {
      // As it was, for the steps after this one: the column on again, and the class turned off.
      await open("/settings/forms");
      await columnsBox().check();
      await saveForms();
      await open("/settings/tracking");
      const row = $("main li").filter({ hasText: name }).first();
      if (await row.count()) {
        await row.getByRole("button", { name: "Turn off" }).click();
        await row.getByRole("button", { name: "Turn on" }).waitFor({ timeout: WAIT });
        await settle();
      }
    }
    await open("/settings/forms");
    check(await columnsBox().isChecked(), "the bank deposit's Class column did not come back on");
    return "Class unticked for the bank deposit under Settings, Forms: gone from the deposit's lines, still on the journal entry's, and put back";
  });

  await step("S3", "a customer added from Received from on a bank deposit: saved, chosen on the line, on the saved deposit and among the customers", async () => {
    await open("/banking/deposits/new");
    await discardKept("The deposit form");
    await choose("#bank_account_id", BANK);
    const from = $('select[aria-label="Line 1 received from"]').first();
    check(await from.count(), "the deposit's first line has no Received from list");
    const offered = await from.evaluate((el) => [...el.options].map((o) => o.text.replace(/\s+/g, " ").trim()));
    if (!offered.includes("+ Add new customer")) throw new Skip("this role may not add customers, so Received from does not offer to");
    check(offered.includes("+ Add new supplier"), `Received from offers a new customer and no new supplier: ${offered.slice(0, 6).join("; ")}`);

    // The small form, over the deposit: a name is all it needs.
    await from.selectOption({ label: "+ Add new customer" });
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const title = await textOf(dialog.locator("h2").first());
    check(title === "New customer", `"+ Add new customer" opened a pop-up titled "${title}"`);
    const name = `E2E depositor ${stamp}`;
    await dialog.locator('input[name="name"]').fill(name);
    await dialog.getByRole("button", { name: "Save customer" }).click();
    await dialog.waitFor({ state: "detached", timeout: WAIT }).catch(() => {});
    check(!(await dialog.count()), `the new customer was not saved: ${tidy(await dialog.innerText().catch(() => "the pop-up stayed open")).slice(0, 300)}`);

    // Back on the deposit: the new name is chosen on the line it was added from, among the customers.
    const chosen = await from.evaluate((el) => ({ text: el.options[el.selectedIndex]?.text.trim() ?? "", group: el.options[el.selectedIndex]?.parentElement?.getAttribute("label") ?? "" }));
    check(chosen.text === name && chosen.group === "Customers", `after Save customer the line's Received from is "${chosen.text}" under "${chosen.group}", not "${name}" under Customers`);

    await choose($('select[aria-label="Line 1 account"]').first(), /^3050 /);   // Owner's capital
    await $('input[aria-label="Line 1 amount"]').first().fill("400");
    await $('[aria-label="Line 1 description"]').first().fill(`E2E S3 ${stamp}: paid in at the counter`);
    await send(page.getByRole("button", { name: "Save and close" }), at(`/banking/deposits/${UUID}`));
    const saved = await mainText();
    check(saved.includes(name), `the saved deposit does not name ${name}: "${saved.slice(0, 300)}"`);
    check(saved.includes("400.00"), `the saved deposit does not show 400.00: "${saved.slice(0, 300)}"`);

    await open(`/customers?q=${encodeURIComponent(name)}`);
    check((await mainText()).includes(name), `${name} is not among the customers`);
    return `${name}, added from Received from, is on the deposit's line and among the customers`;
  });

  // ----- T. A currency with every amount, also in a company with one: in the field, in the heading, on the total -----

  await step("T1", "every amount names its currency: inside an amount field, in the column headings, on a total and under the title of a page in one currency", async () => {
    // The headings are shown in capitals by the stylesheet: compared by their words.
    const heads = async () => (await $("main th").allInnerTexts()).map((t) => tidy(t).toLowerCase());
    const named = (list, word) => list.find((h) => new RegExp(`^${word} \\([a-z]{3}\\)$`).test(h));

    // The bank deposit: the lines' Amount, the cash back field and the total.
    await open("/banking/deposits/new");
    await discardKept("The deposit form");
    await choose("#bank_account_id", BANK);
    let h = await heads();
    check(named(h, "amount"), `the deposit's Amount column names no currency: ${h.join(", ")}`);
    const code = named(h, "amount").slice(-4, -1).toUpperCase();
    const cashBack = await $("#cash_back_amount").first().evaluate((el) => el.closest("[data-currency]")?.getAttribute("data-currency") ?? "");
    check(cashBack === code, `the cash back amount's field shows "${cashBack}" inside it, not ${code}`);
    const totals = await textOf($('[data-assist="deposit-totals"]').first());
    check(new RegExp(`Total banked ${code} 0\\.00`).test(totals), `the deposit's total names no currency: "${totals}"`);

    // The journal entry and the invoice: their money columns.
    await open("/journal/new");
    await discardKept("The journal form");
    h = await heads();
    check(named(h, "debit") === `debit (${code.toLowerCase()})` && named(h, "credit") === `credit (${code.toLowerCase()})`, `the journal's Debit and Credit columns do not name ${code}: ${h.join(", ")}`);
    await open("/invoices/new");
    await discardKept("The invoice form");
    await choose("#contact_id", CUSTOMER);
    h = await heads();
    check(h.some((x) => /^amount(?: \(incl\. tax\))? \([a-z]{3}\)$/.test(x)), `the invoice's Amount column names no currency: ${h.join(", ")}`);

    // A page whose figures are all in the company's currency says so once, under its title.
    await open("/fixed-assets");
    const said = await $("[data-page-title] [data-amounts-in]").first().innerText().catch(() => "");
    check(tidy(said) === `Amounts in ${code}`, `the fixed assets page says "${tidy(said)}" under its title, not Amounts in ${code}`);
    return `${code} inside the deposit's cash back field, in the Amount, Debit and Credit headings, on Total banked, and under the Fixed assets title`;
  });

  // ----- U. A report's toolbar: the report straight away, and every panel runs it -----

  await step("U1", "Profit and loss: the report's heading is in the first screen, each of the toolbar's panels runs the report, and a panel stays on a phone's screen", async () => {
    const wide = page.viewportSize();
    const heading = () => $('section[aria-label="Profit and loss statement"] .report-header h2').first();
    const button = (label) => $("[data-report-bar] details[data-bar-panel] > summary").filter({ hasText: new RegExp(`^${label}`) }).first();
    const panels = () => $("[data-report-bar] .bar-panel");
    const press = async (label) => {
      await button(label).click();
      await page.waitForTimeout(250);
      check((await panels().count()) === 1, `with ${label} pressed, ${await panels().count()} panels are open, not one`);
    };
    const run = async (label) => {
      // The address may hold "shown" from the run before: wait for the page itself to open again.
      await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), panels().first().locator('button[type="submit"]').click()]);
      await landed();
      check(new URL(page.url()).searchParams.has("shown"), `${label}'s Run report did not send the form: ${page.url()}`);
      check((await panels().count()) === 0, `after Run report in ${label}, a panel still lies over the report`);
    };
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open("/reports");
      const box = await heading().boundingBox();
      check(box && box.y >= 0 && box.y + Math.min(box.height, 60) <= 800, `the report's heading is not in the first screen: ${JSON.stringify(box)}`);

      await press("Period");
      await $("#range").selectOption("this_fiscal_year");
      await run("Period");
      check(new URL(page.url()).searchParams.get("range") === "this_fiscal_year", `Period did not run the report for this fiscal year: ${page.url()}`);
      check(/This fiscal year/.test(await textOf(button("Period"))), `the Period button says "${await textOf(button("Period"))}"`);

      await press("Compare");
      await $("#c1").selectOption({ index: 1 });
      await run("Compare");
      const q = new URL(page.url()).searchParams;
      check(q.get("c1") && q.get("range") === "this_fiscal_year", `Compare lost the period or its own choice: ${page.url()}`);
      check(!/None/.test(await textOf(button("Compare"))), `the Compare button says "${await textOf(button("Compare"))}" with a comparison shown`);

      await press("Filter");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(250);
      check((await panels().count()) === 0, "Escape does not close the Filter panel");
      await press("Filter");
      await run("Filter");
      check(new URL(page.url()).searchParams.get("c1") === q.get("c1"), `Filter lost the comparison: ${page.url()}`);

      await press("View");
      await $("#by").selectOption("month");
      await run("View");
      check(new URL(page.url()).searchParams.get("by") === "month", `View did not run the report by month: ${page.url()}`);
      check(/Months/.test(await textOf(button("View"))), `the View button says "${await textOf(button("View"))}"`);

      // All reports and Export open from the title row, over the page.
      await open("/reports");
      await $('[data-assist="all-reports"]').click();
      check(await $('nav[aria-label="Reports by accounting cycle"] a[href="/reports/balance-sheet"]').count(), "All reports does not list the balance sheet");
      await $('[data-assist="export-menu"]').click();
      await page.waitForTimeout(250);
      check(!(await $('nav[aria-label="Reports by accounting cycle"]').count()), "All reports stays open under Export");
      for (const what of ["Save this report", "Download CSV", "Download Excel"]) check(await $('[data-assist="report-export"] a').filter({ hasText: what }).count(), `Export does not offer ${what}`);

      // A phone: no panel reaches past the screen's sides.
      await page.setViewportSize({ width: 390, height: 844 });
      await open("/reports");
      for (const label of ["Period", "Compare", "Filter", "View"]) {
        await press(label);
        const p = await panels().first().boundingBox();
        check(p && p.x >= 0 && p.x + p.width <= 391, `on a phone the ${label} panel leaves the screen: ${JSON.stringify(p)}`);
        check(p.width >= 340, `on a phone the ${label} panel is ${Math.round(p.width)} px wide, not the bar's width`);
      }
      const row = await $("[data-report-bar]").first().boundingBox();
      check(row && row.height <= 64, `on a phone the toolbar is ${Math.round(row?.height ?? 0)} px high: more than one row`);
      check((await page.evaluate(() => document.documentElement.scrollWidth)) <= 391, "on a phone the toolbar makes the whole page scroll sideways");
      return `the heading ${Math.round(box.y)} px down a screen of 800; Period, Compare, Filter and View each ran the report and kept the others' choices`;
    } finally {
      await page.setViewportSize(wide);
    }
  });

  // ----- C. A change the bank's statement or closed books already agree with: asked first, then made -----
  // Last, as they leave the bank account reconciled through today and the books closed: nothing after them could post.

  await step("C1", "a reconciled expense, edited: the pop-up first, Cancel changes nothing, Yes saves, the reconciliation lists the change", async () => {
    await open("/expenses/new");
    await discardKept("The expense form");
    await choose("#contact_id", BILL_SUPPLIER);
    await $("#reference").fill(`E2E-${stamp}-C1`);
    await choose("#paid_from_account_id", BANK);
    await choose($('select[aria-label="Category"]').first(), FUEL);
    await $('[aria-label="Description"]').first().fill("E2E: fuel, reconciled and then corrected");
    await $('input[aria-label="Amount"]').first().fill("777");
    await send(page.getByRole("button", { name: "Save and close" }), at(`/expenses/${UUID}`));
    const expense = pathOf();
    const number = await textOf($("h1 span.num").first());
    const before = cents(await figure("Total paid"));

    // The bank account reconciled through today, every entry ticked: the statement agrees with the books.
    await open("/banking");
    const bank = await $('section[aria-label="Accounts"] tbody tr').evaluateAll((trs) =>
      trs.find((tr) => tr.cells[0]?.innerText.trim() === "1100")?.querySelector("a")?.getAttribute("href") ?? null);
    check(bank, "the banking page lists no 1100 account");
    await open(`${bank}/reconcile`);
    check(!(await page.getByRole("link", { name: "Carry on with it" }).count()), "a reconciliation of the bank account is already in progress");
    await $("#ending_balance").fill("0");
    await send(page.getByRole("button", { name: "Start reconciling" }), at(`${bank}/reconcile/${UUID}`));
    const reconciliation = pathOf();
    const every = $('input[aria-label="Tick every entry"]');
    if (!(await every.isChecked())) await every.check();
    const ticked = (await figure("Ticked balance")).replace(/−/g, "-").replace(/[^\d.-]/g, "");
    await $("#ending_balance").fill(ticked);
    check((await figure("Difference")) === "0.00", `the reconciliation's difference is ${await figure("Difference")} with every entry ticked and the ending balance ${ticked}`);
    await send(page.getByRole("button", { name: "Finish reconciliation" }), (u) => u.searchParams.get("done") === "finished");
    check(/Reconciled to/.test(await mainText()), "the finished reconciliation does not say it is reconciled");

    await open(expense);
    const told = await editAfterPopUp({ kind: "expense", title: /reconciled/, field: 'input[aria-label="Amount"]', value: "877",
      reason: `E2E C1 ${stamp}: the receipt says 877`, total: "Total paid" });
    check(/1100/.test(told) && /reconciled through/.test(told), `the pop-up does not say the bank account 1100 is reconciled through a date: "${told}"`);
    const after = cents(await figure("Total paid"));
    check(after > before, `the edited expense's total is ${money(after)}, not more than ${money(before)}`);

    // The completed reconciliation keeps its figures and lists the change: the bank side moved, so it came off.
    await open(reconciliation);
    check(await $('main [role=note]').filter({ hasText: "Changed after it was completed" }).count(), "the reconciliation does not say it was changed after it was completed");
    const section = 'section[aria-label="Changes after reconciliation"]';
    check(await $(section).count(), "the reconciliation has no Changes after reconciliation list");
    // [changed on, transaction, effect, was, now, difference, by, why]
    const mine = (await cellsOf(`${section} tbody tr`)).filter((r) => r[1]?.includes(number));
    check(mine.length === 1, `the reconciliation lists ${mine.length} changes for expense ${number}, not one: ${JSON.stringify(mine)}`);
    check(mine[0][2] === "Came off", `the change to expense ${number} is "${mine[0][2]}", not Came off`);
    check(Math.abs(cents(mine[0][5])) === after - before, `the change's difference is ${mine[0][5]}, not ${money(after - before)}`);

    await open(`${bank}/reconcile`);
    const cameOff = $('section[aria-label="Came off a reconciliation"]');
    check(await cameOff.count() && (await textOf(cameOff.first())).includes(number), `the account's Reconcile page does not list expense ${number} as come off`);
    await open("/banking/reconciliations/changes");
    const listed = (await cellsOf('section[aria-label="Changes"] tbody tr')).filter((r) => r.some((c) => c.includes(number)));
    check(listed.length === 1 && listed[0].includes("Came off"), `Changes to reconciled transactions does not list expense ${number} once as Came off: ${JSON.stringify(listed)}`);
    return `expense ${number}, ${money(before)} to ${money(after)}`;
  });

  await step("C2", "an invoice in closed books, edited by the owner: the pop-up first, Cancel changes nothing, Yes saves, the books stay closed", async () => {
    let today = "";
    await postDocument("invoice", async () => {
      await choose("#contact_id", CUSTOMER);
      await choose($('select[aria-label="Product/service"]').first(), SERVICE);
      const price = $('input[aria-label="Unit price"]').first();
      if ((await price.inputValue()).trim() === "") await price.fill("6500");
      await $('input[aria-label="Quantity"]').first().fill("1");
      today = await page.locator('input[name="issue_date"]').first().inputValue();
    });
    check(/^\d{4}-\d{2}-\d{2}$/.test(today), `the invoice form's date is "${today}", not a date`);
    const invoice = pathOf();
    const number = await textOf($("h1 span.num").first());
    if (!(await page.getByRole("link", { name: "Edit", exact: true }).count())
      && /Registered with the tax authority/.test(await mainText())) throw new Skip("the invoice was registered with the tax authority as it was posted (EINVOICE_FORCE_SANDBOX is on): it is corrected with a credit note");
    const before = cents(await figure("Total"));

    await open(`/close?period_end=${today}`);
    const lock = async () => /The books are closed through [^.]*|No period is closed yet/.exec(await mainText())?.[0] ?? "";
    const lockBefore = await lock();
    await page.getByRole("button", { name: /^Close the books through/ }).click();
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      // Closed, the page comes back without its Close form (and the form's notice with it): it says so above.
      if (await page.getByText("Books are closed up to").locator("visible=true").count()) break;
      const lockNow = await lock();
      if (lockNow !== lockBefore && lockNow.startsWith("The books are closed through")) break;
      const refused = await refusals();
      check(!refused, `closing the books was refused: ${refused}`);
      check(Date.now() < until, "closing the books led nowhere");
    }
    await open(`/close?period_end=${today}`);
    check(/The books are closed through/.test(await mainText()), `the books are not closed after "Close the books through": ${(await mainText()).slice(0, 200)}`);

    await open(invoice);
    const told = await editAfterPopUp({ kind: "invoice", title: /period is closed/, field: 'input[aria-label="Quantity"]', value: "2",
      reason: `E2E C2 ${stamp}: two events, not one`, total: "Total" });
    check(/The books are closed through/.test(told) && /opened for this change and closed again/.test(told), `the pop-up does not say the books are closed and are opened for the edit only: "${told}"`);
    check((await textOf($("h1 span.num").first())) === number, `after the edit the invoice is ${await textOf($("h1 span.num").first())}, not ${number}`);
    const after = cents(await figure("Total"));
    check(after === before * 2, `the edited invoice's total is ${money(after)}, not twice ${money(before)}`);

    await open(`/close?period_end=${today}`);
    check(/The books are closed through/.test(await mainText()), "after the confirmed edit the books are no longer closed");
    return `invoice ${number}, ${money(before)} to ${money(after)}, books closed through ${today}`;
  });

  // ----- F. Closing a form -----

  await step("F1", "a form closed with its one Close goes back to where it was opened from, with the side menu at once", async () => {
    const rail = page.locator("[data-rail]").first();
    // One Close a form (29 Dec 2026): at the right of its title bar from a tablet up, in the save bar on a phone.
    const close = $("[data-entry-close]");
    /** Opens the form from the link on this page, sees it fill the window, and leaves it by `leave`, back to `back`. */
    const roundTrip = async (link, form, leave, back, label, n = 0) => {
      await link.click();
      await page.waitForURL(at(form), { timeout: WAIT });
      await landed();
      check(!(await rail.isVisible()), `${label}: the side menu still shows on the form`);
      check(await close.count() === 1 && /Close/.test(await textOf(close.first())), `${label}: ${await close.count()} Close buttons show on the form, not one`);
      check(await $("[data-page-title] [data-entry-close]").count() === 1, `${label}: Close is not in the form's title bar`);
      // <html> carries data-entry-bar too (entryMode), so the bar itself is div[data-entry-bar].
      check(!(await $("div[data-entry-bar] [data-entry-close]").count()), `${label}: the save bar shows a Close as well as the title bar`);
      check(!(await $("div[data-entry-bar]").getByRole("link", { name: "Cancel", exact: true }).count()), `${label}: the save bar still has Cancel beside Close`);
      const box = await close.first().boundingBox();
      const bar = await $("[data-page-title]").first().boundingBox();
      check(box && bar && box.y >= bar.y && box.y + box.height <= bar.y + bar.height + 1 && box.x + box.width > 1366 - 120,
        `${label}: Close is not at the right of the title bar (${JSON.stringify(box)} in ${JSON.stringify(bar)})`);
      // Red, to be found at a glance (--color-bad), and clear of Customize this form where the form has it.
      const ink = await close.first().evaluate((el) => getComputedStyle(el).color);
      check(ink === "rgb(180, 35, 24)", `${label}: Close is not red (${ink})`);
      const customize = $('[data-page-title] a[href^="/settings/forms"]');
      if (await customize.count()) {
        const c = await customize.first().boundingBox();
        check(c && box.x - (c.x + c.width) >= 16, `${label}: Close is not clear of Customize this form (${JSON.stringify(c)}, ${JSON.stringify(box)})`);
      }
      await leave();
      await page.waitForURL(back, { timeout: WAIT });
      await rail.waitFor({ state: "visible", timeout: 3_000 }).catch(() => {});
      check(await rail.isVisible(), `${label}: back on ${pathOf()}, the side menu is not there`);
      check(!(await close.count()), `${label}: Close still shows on ${pathOf()}`);
      // The menu comes back under a pointer that has not moved: it opens no card by itself.
      await page.waitForTimeout(500);
      check(!(await page.locator("#rail-pages").isVisible()), `${label}: a card of the side menu opened by itself under the pointer on ${pathOf()}`);
      // The form just left is still in the document, hidden by the router (the cause of the bug): noted, not checked.
      if (n === 1) note(`after closing the form, ${await page.locator('[style*="display: none"] [data-entry-bar]').count()} hidden form(s) kept in the document`);
      await landed();
    };

    await open("/bills?status=open");
    check(await rail.isVisible(), "the bills list shows no side menu");
    const fromList = (u) => u.pathname === "/bills" && u.searchParams.get("status") === "open";
    // Three times in a row: the side menu came back only after two more pages had pushed a closed form out.
    for (const n of [1, 2, 3]) {
      await roundTrip($('main a[href="/bills/new"]').first(), "/bills/new", () => close.first().click(), fromList, `from the list, round ${n}`, n);
    }

    // On a phone the title scrolls away with the form, so Close is at the left of the save bar, always in view.
    const wide = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await open("/bills?status=open");
      await $('main a[href="/bills/new"]').first().click();
      await page.waitForURL(at("/bills/new"), { timeout: WAIT });
      await landed();
      check(await close.count() === 1, `on a phone, ${await close.count()} Close buttons show on the form, not one`);
      check(await $("div[data-entry-bar] [data-entry-close]").count() === 1, "on a phone, Close is not in the save bar");
      const box = await close.first().boundingBox();
      check(box && box.y + box.height > 844 - 160 && box.x < 100, `on a phone, Close is not at the foot on the left (${JSON.stringify(box)})`);
      await close.first().click();
      await page.waitForURL(fromList, { timeout: WAIT });
      await landed();
      check(!(await close.count()), `on a phone, Close still shows on ${pathOf()}`);
    } finally {
      await page.setViewportSize(wide);
    }

    await open("/customers");
    await page.getByRole("link", { name: CUSTOMER }).first().click();
    await page.waitForURL(at(`/customers/${UUID}`), { timeout: WAIT });
    await landed();
    const customer = pathOf();
    await roundTrip($('main a[href^="/invoices/new?customer="]').first(), "/invoices/new", () => close.first().click(),
      (u) => u.pathname === customer, "from a customer");
    return `a bill from the list three times and once on a phone, an invoice from ${customer}`;
  });

  // ----- G. A phone nobody typed -----

  await step("G1", "a new customer with no phone: the phone field stays empty as it opens, after a click, after another country, and once saved", async () => {
    const phone = $('main input[name="phone"]').first();
    const name = $('main input[name="name"]').first();
    const empty = async (when) => {
      const held = await phone.inputValue();
      check(held === "", `${when}, the phone field holds "${held}" though nobody typed a number`);
    };
    await open("/customers/new");
    await discardKept("New customer");
    await empty("as the form opens");
    await phone.click();
    await empty("after a click in it");
    await name.click(); // leaves the phone field
    await empty("after leaving it");
    await choose('main select[name="address.country"]', /Kenya/);
    await page.waitForTimeout(300);
    await empty("after Kenya is picked");
    check(/\+254/.test((await phone.getAttribute("placeholder")) ?? ""), "the grey example does not show Kenya's code once Kenya is picked");
    await phone.fill("+254 ");
    await name.click();
    await empty("after only Kenya's code is typed and the field is left");
    await name.fill(`E2E G1 ${stamp}`);
    await send($("[data-entry-bar]").getByRole("button", { name: "Add customer" }), at(`/customers/${UUID}`));
    await empty("on the saved customer's page");
    return `${pathOf()} saved with no phone`;
  });

  // ----- H. A line below zero -----

  await step("H1", "an invoice with a line below zero: the line says what it takes off, the totals follow as it is typed, the saved invoice shows the same", async () => {
    await open("/invoices/new");
    await discardKept("The invoice form");
    await choose("#contact_id", CUSTOMER);
    const cell = (label, i) => $(`[aria-label="${label}"]`).nth(i);
    const noTax = async (i) => { if (await $('select[aria-label="Tax"]').count()) await cell("Tax", i).selectOption(""); };   // plain sums
    await cell("Description", 0).fill(`E2E H1 ${stamp}: roasted coffee`);
    await cell("Quantity", 0).fill("1");
    await cell("Unit price", 0).fill("1000");
    await noTax(0);
    await page.getByRole("button", { name: "+ Add line" }).first().click();
    await cell("Description", 1).fill(`E2E H1 ${stamp}: bottles returned`);
    await cell("Quantity", 1).fill("1");
    await noTax(1);

    // Below zero in all: said on the form, and Save is off.
    await cell("Unit price", 1).fill("-2000");
    await page.waitForTimeout(300);
    const refused = await refusals();
    check(refused.includes("The total is −1,000.00. Record a credit note instead."), `a total of −1,000.00 is not refused on the form: "${refused || "nothing in red"}"`);
    const save = page.getByRole("button", { name: "Save draft" }).first();
    check(await save.isDisabled(), "Save draft is on while the total is below zero");

    // A line of −200.00: what it takes off, and the totals at once, before Save.
    await cell("Unit price", 1).fill("-200");
    await page.waitForTimeout(300);
    check((await mainText()).includes("Takes 200.00 off the subtotal."), "the line of −200.00 does not say what it takes off the subtotal");
    check(!(await refusals()).includes("The total is"), `a total of 800.00 is still refused: ${await refusals()}`);
    const typed = [cents(await figure("Subtotal")), cents(await figure("Total"))];
    check(typed[0] === 80000 && typed[1] === 80000, `the form shows a subtotal of ${money(typed[0])} and a total of ${money(typed[1])}, not 800.00 and 800.00`);
    check(!(await save.isDisabled()), "Save draft is still off with a total of 800.00");

    await send(save, at(`/invoices/${UUID}`));
    const saved = [cents(await figure("Subtotal")), cents(await figure("Total"))];
    check(saved[0] === typed[0] && saved[1] === typed[1], `the saved invoice shows ${money(saved[0])} and ${money(saved[1])}, the form showed ${money(typed[0])} and ${money(typed[1])}`);
    check((await textOf($("main table").first())).includes("−200.00"), "the saved invoice does not list the line of −200.00");
    return `subtotal and total ${money(saved[1])} on the form and on the saved invoice`;
  });

  // ----- K. Import lines on a journal -----

  await step("K1", "a journal's lines imported from a CSV file and from pasted rows: on the form to check, what could not be placed said", async () => {
    await open("/journal/new");
    await discardKept("The journal form");
    const opener = $("[data-page-title] button[aria-haspopup=dialog]");
    check((await opener.count()) === 1 && /Import lines/.test(await textOf(opener.first())), "the journal's title bar has no Import lines button");
    const dialog = page.getByRole("dialog", { name: "Import lines" });
    const memo = `E2E K1 ${stamp}: imported lines`;
    const csv = [
      "Account,Debit,Credit,Description,Name,Memo",
      `6200 Utilities,"1,250.00",,E2E K1 ${stamp} electricity,,${memo}`,
      `6400,300,,E2E K1 ${stamp} fuel,,`,
      `2000,,"1,550.00",E2E K1 ${stamp} owed,${OPEN_ITEM_SUPPLIER},`,
      `9999,10,,E2E K1 ${stamp} not in the chart,,`,
    ].join("\n");
    await opener.first().click();
    await dialog.waitFor();
    await dialog.locator("input[type=file]").setInputFiles({ name: "lines.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await dialog.getByRole("button", { name: "Import lines" }).click();
    const notice = $("[data-import-notice]");
    await notice.waitFor();
    await dialog.waitFor({ state: "hidden" });
    const told = await textOf(notice.first());
    check(told.includes("4 lines imported from lines.csv."), `the note above the lines does not say "4 lines imported from lines.csv.": "${told}"`);
    check(told.includes('Line 4 (row 5 of the file): no account "9999" in the chart'), `the note does not say line 4's account is not in the chart: "${told}"`);

    const chosen = (sel) => $(sel).evaluate((el) => (el.selectedOptions[0]?.text ?? "").replace(/\s+/g, " ").trim());
    const accounts = [await chosen("#account-0"), await chosen("#account-1"), await chosen("#account-2"), await $("#account-3").inputValue()];
    check(UTILITIES.test(accounts[0]) && FUEL.test(accounts[1]) && PAYABLE.test(accounts[2]) && accounts[3] === "", `the lines' accounts are ${JSON.stringify(accounts)}, not 6200, 6400, 2000 and none`);
    const amounts = [await $("#debit-0").inputValue(), await $("#debit-1").inputValue(), await $("#credit-2").inputValue(), await $("#debit-3").inputValue()];
    check(JSON.stringify(amounts) === JSON.stringify(["1,250.00", "300.00", "1,550.00", "10.00"]), `the lines' amounts are ${JSON.stringify(amounts)}`);
    check((await chosen("#name-2")) === OPEN_ITEM_SUPPLIER, `the line on Accounts payable names "${await chosen("#name-2")}", not ${OPEN_ITEM_SUPPLIER}`);
    check((await $("#memo").inputValue()) === memo, `the memo is "${await $("#memo").inputValue()}", not the file's`);
    const foot = () => textOf($("table.line-cards tfoot").first());
    check(/Out by 10\.00/.test(await foot()), `the foot of the lines reads "${await foot()}", not Out by 10.00`);
    await page.getByRole("button", { name: "Remove line 4" }).click();
    check(/Balanced/.test(await foot()), `with line 4 removed the lines do not balance: "${await foot()}"`);

    // Rows copied from a spreadsheet (tabs), kept after the lines on the form.
    await opener.first().click();
    await dialog.waitFor();
    await dialog.getByLabel("Keep them, and add the imported lines after them").check();
    await dialog.getByLabel("Or paste the rows").fill("Account\tDebit\tCredit\n6500\t5\t\n1100\t\t5\n");
    await dialog.getByRole("button", { name: "Import lines" }).click();
    await dialog.waitFor({ state: "hidden" });
    check((await textOf(notice.first())).startsWith("2 lines imported."), `after the pasted rows the note reads "${await textOf(notice.first())}"`);
    const added = [await chosen("#account-0"), await chosen("#account-3"), await chosen("#account-4")];
    check(UTILITIES.test(added[0]) && MARKETING.test(added[1]) && BANK.test(added[2]), `after adding the pasted rows the accounts are ${JSON.stringify(added)}`);
    check(/Balanced/.test(await foot()), `with the pasted rows added the lines do not balance: "${await foot()}"`);

    // On a phone: the button is there, under the title, within the screen.
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.waitForTimeout(400);
      check(await opener.first().isVisible(), "on a phone the journal has no Import lines button");
      const box = await opener.first().boundingBox();
      check(box !== null && box.x >= 0 && box.x + box.width <= 390, `on a phone the Import lines button is off the screen: ${JSON.stringify(box)}`);
    } finally {
      await page.setViewportSize({ width: 1366, height: 860 });
    }
    return "4 lines from a CSV file (one account left to choose), 2 pasted rows added after them, balanced; not saved";
  });

  // ----- L. Paying from an account in another currency -----

  await step("L1", "a payment in ETB with a USD account in the company: greyed with why, and a transfer from it opens with its fields level", async () => {
    const openUsd = async (name) => {
      await open("/banking?tab=new");
      await $("#currency").selectOption("USD");
      await $("#name").fill(name);
      await send(page.getByRole("button", { name: "Open account" }), at(`/banking/${UUID}`));
      return pathOf().split("/").pop();
    };
    const usd = await openUsd(`E2E L1 ${stamp} dollars`);
    const payPage = async () => {
      await open("/payments-made/new");
      await choose("#supplier", new RegExp(`^${OPEN_ITEM_SUPPLIER}$`));
      await page.getByRole("button", { name: "Show open bills" }).click();
      await $("#account_id").waitFor();
      await landed();
    };
    await payPage();
    const option = page.locator(`#account_id option[value="${usd}"]`).first();   // a closed list shows none of its choices
    check((await option.count()) === 1, "the USD account is not in the Paid from list");
    check(await option.evaluate((o) => o.disabled), "the USD account can be chosen for a payment in ETB");
    const why = (await option.getAttribute("title")) ?? "";
    check(/^Kept in USD: a payment in ETB goes through an account in ETB\.$/.test(why), `the greyed account's reason reads "${why}"`);
    const under = $("[data-transfer-note]");
    check((await under.count()) === 1 && /Transfer the money first/.test(await textOf(under.first())), "there is no transfer link under Paid from");

    // The search box opens on a list of eight choices or more: enough accounts for it.
    for (let n = 2; n < 9 && (await $("#account_id").evaluate((el) => el.options.length)) < 8; n++) {
      await openUsd(`E2E L1 ${stamp} dollars ${n}`);
      await payPage();
    }
    await $("#account_id").click();
    const list = $("[data-select-search]");
    await list.waitFor();
    const row = list.locator("[role=option]", { hasText: `E2E L1 ${stamp} dollars` }).first();
    await row.scrollIntoViewIfNeeded();
    check((await textOf(row.locator("[data-why]"))) === why, `the list does not say why under the greyed account: "${await textOf(row)}"`);
    const paidFrom = await $("#account_id").inputValue();
    // force: the link sits in a greyed choice, and Playwright waits for ever for anything in a disabled one.
    const [tab] = await Promise.all([page.context().waitForEvent("page"), row.locator("a[data-transfer-first]").click({ force: true })]);
    try {
      await tab.locator("#from_account_id").waitFor();
      check((await tab.locator("#from_account_id").inputValue()) === usd, "the transfer does not open from the USD account");
      const into = await tab.locator("#to_account_id").inputValue();
      check(into !== "" && into !== usd, "the transfer opens with no other account to go to");
      if (await tab.locator(`#to_account_id option[value="${paidFrom}"]`).count()) check(into === paidFrom, "the transfer does not go to the account the payment is from");
      await tab.locator("#fx_rate").waitFor();
      const tops = await tab.evaluate(() => ["from_account_id", "to_account_id", "amount", "amount_received", "fx_rate", "fee"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)));
      // Six fields fit one row at 1366 px; were they to wrap, each row is level on its own.
      const rows = new Set(tops);
      check(rows.size <= 2 && [...rows].every((t, i, all) => i === 0 || Math.abs(t - all[i - 1]) > 50), `the transfer's fields are not level: ${JSON.stringify(tops)}`);
      const trail = tidy(await tab.locator('nav[aria-label="Breadcrumb"]').first().innerText());
      check((trail.match(/Transfers/g) ?? []).length === 1, `the breadcrumb repeats Transfers: "${trail}"`);
    } finally {
      await tab.close();
    }
    return "the USD account greyed with why, its transfer opened from it in a new tab, the fields level; nothing posted";
  });

} catch (error) {
  problems.push(`stopped on ${pathOf()}: ${String(error).split("\n")[0]}`);
  console.error(`\nThe browser said, and where it went:\n  ${said.slice(-40).join("\n  ") || "nothing"}`);
  await page.screenshot({ path: join(out, "stopped.png"), fullPage: true }).catch(() => {});
  writeFileSync(join(out, "stopped.html"), await page.content().catch(() => ""));
} finally {
  await browser.close();
}

// ---------- the report ----------
const failed = results.filter((r) => r.state === "failed");
const md = [
  "# Edits in place and open items",
  "",
  `${results.filter((r) => r.state === "passed").length} steps passed, ${failed.length} failed, ${results.filter((r) => r.state === "skipped").length} skipped.`,
  "",
  "| Step | What | Result |", "| --- | --- | --- |",
  ...results.map((r) => `| ${r.id} | ${r.what} | ${r.state === "failed" ? "**failed**" : r.state}${r.detail ? `: ${r.detail.replace(/\|/g, "\\|").slice(0, 600)}` : ""} |`),
  "",
  ...(notes.length ? ["## Notes", "", ...notes.map((n) => `- ${n}`), ""] : []),
  ...(problems.length ? ["## Problems outside a step", "", ...problems.map((p) => `- ${p}`), ""] : []),
].join("\n");
writeFileSync(join(out, "report.md"), md);

if (failed.length || problems.length) {
  console.error(`\n${failed.length} step(s) failed${problems.length ? `, ${problems.length} problem(s) outside a step` : ""}:`);
  for (const r of failed) console.error(`- ${r.id} ${r.what}\n    ${r.detail}`);
  for (const p of problems) console.error(`- ${p}`);
  console.error(`\nScreenshots and pages of the failed steps are in ${out}/.`);
  process.exit(1);
}
if (results.length === 0) {
  console.error("No step ran: ONLY matches none.");
  process.exit(1);
}
console.log(`\nEdits stay in place and open items apply: ${results.filter((r) => r.state === "passed").length} steps passed, ${results.filter((r) => r.state === "skipped").length} skipped.`);

// Two things the books promise, clicked through in a real browser against the real API (CI job "edits"), in the demo
// company's books (php artisan ledgerly:demo-setup), signed in as its owner:
//
//   A. An edit is not a reversal. A posted journal, invoice or bill that is edited keeps its number and shows the new
//      figures once: in its own page, the journal list, the general ledger, the statement and the bin card. Only an
//      explicit Reverse shows a reversal.
//   B. Payables as open items. A journal line on Accounts payable goes on one supplier's account, not applied; it shows
//      as such on the journal, the ageing and the supplier, is applied to a bill from Pay bills and un-applied again;
//      and the Payables and receivables check opens.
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
// note, never edited. Without it the invoice steps (A3, A5) check that the page says so and are skipped.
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

/** A period form's button (Run report): the page opens again with what was chosen. */
async function runReport() {
  await $('form[aria-label="Report period"], form[aria-label="As of"]').first().locator('button[type="submit"]').click();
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

/** A new invoice or bill, saved and approved; its page is open when this returns. */
async function postDocument(kind, fill) {
  await open(`/${kind}s/new`);
  await discardKept(`The ${kind} form`);
  await fill();
  await send(page.getByRole("button", { name: "Save and approve" }), at(`/${kind}s/${UUID}`));
  check(!page.url().includes("posted=0"), `the ${kind} was saved as a draft but not posted: ${await textOf($("main [role=status]").first()).catch(() => "no reason shown")}`);
  check(!/Draft|Awaiting approval/.test(await textOf($("h1").first())), `the ${kind} is not posted: its title reads "${await textOf($("h1").first())}"`);
}

/** The posted invoice or bill on screen, edited: one field changed, the reason given, saved. */
async function correctDocument(kind, field, value, reason) {
  const edit = page.getByRole("link", { name: "Edit", exact: true });
  if (!(await edit.count()) && kind === "invoice") {
    // Registered with the tax authority (the sandbox connector registers at once), an invoice is corrected with a
    // credit note: the page must say so where Edit would be. The edit itself cannot be tried on such an invoice.
    const page_ = await mainText();
    check(/Registered with the tax authority: correct it with a credit note/.test(page_), "the posted invoice offers no Edit and does not say why");
    throw new Skip("the invoice was registered with the tax authority as it was posted (EINVOICE_FORCE_SANDBOX is on), so it offers no Edit and says to correct it with a credit note; the edit was not exercised in these books");
  }
  check(await edit.count(), `the posted ${kind} offers no Edit`);
  await edit.first().click();
  await page.waitForURL(at(`/${kind}s/${UUID}/edit`));
  await landed();
  check(/Editing a posted/.test(await mainText()), `the ${kind}'s edit page does not say it edits a posted ${kind}`);
  await $(field).first().fill(value);
  await $("#reason").fill(reason);
  await send(page.getByRole("button", { name: "Save changes" }), at(`/${kind}s/${UUID}`));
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
    await send(page.getByRole("button", { name: "Save changes" }), at(JOURNAL));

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
    await choose('form[aria-label="Report period"] #account_id', MARKETING);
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
    await $("#reverse_reason").fill("E2E: entered twice");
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
    await send(page.getByRole("button", { name: "Save and approve" }), at(`/invoices/${UUID}`));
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
    await $("summary").filter({ hasText: "Customize: columns" }).click();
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
    check(balance.includes("We owe, less what is not applied"), `the supplier's balance is not headed "We owe, less what is not applied": "${balance.slice(0, 200)}"`);
    check(/We owe 0\.00 · Not applied [−-]?1,000\.00/.test(balance), `the supplier does not show "We owe 0.00 · Not applied 1,000.00": "${balance.slice(0, 200)}"`);
    check(/[−-]\s?1,000\.00 ?ETB/.test(balance), `the supplier's net balance is not −1,000.00 ETB: "${balance.slice(0, 200)}"`);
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
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      if (!(await amounts.count()) || await page.getByText("Applied.", { exact: true }).locator("visible=true").count()) break;
      const refused = await refusals();
      check(!refused, `applying the credit was refused: ${refused}`);
      check(Date.now() < until, "applying the credit led nowhere");
    }
    await landed();

    await open(bill);
    check(cents(await figure("Balance due")) === owed - 100000, `after the credit the bill owes ${await figure("Balance due")}, not ${money(owed - 100000)}`);
    const applied = $('section[aria-label="Applied"]');
    check(await applied.count(), "the bill has no Applied list after the credit");
    check(/Journal/.test(await textOf(applied.first())) && (await textOf(applied.first())).includes("1,000.00"), `the bill's Applied list does not show the journal's 1,000.00: "${await textOf(applied.first())}"`);

    await applied.getByRole("button", { name: "Un-apply", exact: true }).first().click();
    await applied.getByText("What it settled owes again").waitFor();
    await applied.locator('button[type="submit"]').click();
    for (const until = Date.now() + WAIT; ; await page.waitForTimeout(400)) {
      if (await page.getByText("Un-applied. Both are open again.").locator("visible=true").count() || !(await applied.getByRole("button", { name: "Un-apply", exact: true }).count())) break;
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

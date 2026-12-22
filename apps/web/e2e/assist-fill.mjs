// A form filled by the assistant holds what the same form filled by hand holds (CI job "walkthrough", step "Filled by
// the assistant"). For each request below, on the demo company's books and signed in as its owner:
//   1. the request is typed into Help's box, the form is opened from the card ("Open New … filled in"), and the
//      assistant fills it;
//   2. in a fresh browser, the same form is opened and filled by hand, field by field, as a person would;
//   3. everything each form would send is compared (every field, the lines as the form sends them) and so are the
//      totals it shows. Any difference fails: the assistant must fill through the form's own rules, so prices, tax,
//      terms, accounts and totals come out exactly as they do when typed.
//
// It saves nothing: no Save button is pressed.
//
//   BASE    the web app, e.g. http://localhost:3000
//   OUT     where the report goes (default ./walkthrough)
//   STRICT  1: exit 1 when a form differs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "walkthrough";
const strict = process.env.STRICT === "1";
mkdirSync(join(out, "shots"), { recursive: true });

/** Chooses, in a list, the option whose text begins with these words (as a person picks it by its name). */
async function choose(page, select, name) {
  const value = await page.locator(select).evaluate((el, want) => {
    const option = [...el.options].find((o) => o.textContent.trim().toLowerCase().startsWith(want.toLowerCase()));
    return option ? option.value : null;
  }, name);
  if (value === null) throw new Error(`no "${name}" in ${select}`);
  await page.locator(select).selectOption(value);
  await page.waitForTimeout(150);
}

/** Types into a field as a person does: clears it, types, leaves it. */
async function type(page, field, text) {
  const box = (typeof field === "string" ? page.locator(field) : field).first();
  // A field in a folded section is reached as a person reaches it: by opening the section.
  await box.evaluate((el) => { const d = el.closest("details"); if (d && !d.open) d.open = true; });
  await box.click();
  await box.fill("");
  await box.pressSequentially(text, { delay: 5 });
  await box.press("Tab");
  await page.waitForTimeout(120);
}

/** The row of a line table that holds line i (header rows aside). */
const row = (page, i) => page.locator("tbody tr:has(select[aria-label='Product/service'])").nth(i);

/** A sale or purchase line by hand: the product, then how many, then the price when one is said. */
async function itemLine(page, i, { item, quantity, price }) {
  const r = row(page, i);
  const pick = r.locator("select[aria-label='Product/service']");
  const value = await pick.evaluate((el, want) => [...el.options].find((o) => o.textContent.trim().toLowerCase().startsWith(want.toLowerCase()))?.value ?? null, item);
  if (value === null) throw new Error(`no product "${item}"`);
  await pick.selectOption(value);
  await page.waitForTimeout(150);
  if (quantity) await type(page, r.locator("input[aria-label='Quantity']"), quantity);
  if (price) await type(page, r.locator("input[aria-label='Rate'], input[aria-label='Unit price']"), price);
}

const CASES = [
  {
    name: "invoice with a product and a typed price",
    say: "new invoice for Sheger Grand Hotel 5 bags of roasted coffee at 1,100",
    path: "/invoices/new",
    form: "form:has(input[name='lines'])",
    hand: async (page) => {
      await choose(page, "#contact_id", "Sheger Grand Hotel");
      await itemLine(page, 0, { item: "Roasted coffee", quantity: "5", price: "1100" });
    },
  },
  {
    name: "invoice with the product's own price, and a date",
    say: "invoice Tomoca Café Bole 2 coffee ceremony catering dated 15/12/2026",
    path: "/invoices/new",
    form: "form:has(input[name='lines'])",
    hand: async (page) => {
      await choose(page, "#contact_id", "Tomoca Café Bole");
      await type(page, "#issue_date", "15/12/2026");
      await itemLine(page, 0, { item: "Coffee ceremony catering", quantity: "2" });
    },
  },
  {
    name: "invoice in the customer's own currency",
    say: "invoice Hamburg Kaffee Import 10 kg green coffee at 9",
    path: "/invoices/new",
    form: "form:has(input[name='lines'])",
    hand: async (page) => {
      await choose(page, "#contact_id", "Hamburg Kaffee Import");
      await itemLine(page, 0, { item: "Green coffee", quantity: "10", price: "9" });
    },
  },
  {
    name: "journal entry",
    say: "journal debit rent 3,000 credit petty cash 3,000 memo December rent",
    path: "/journal/new",
    form: "form:has(input[name='lines'])",
    hand: async (page) => {
      await choose(page, "#account-0", "6100");
      await type(page, "#debit-0", "3000");
      await choose(page, "#account-1", "1010");
      await type(page, "#credit-1", "3000");
      await type(page, "#memo", "December rent");
    },
  },
  {
    name: "customer",
    say: "add customer Lucy Mart, email lucy@mart.example, tin 0012345670",
    path: "/customers/new",
    form: "form:has([name='tax_id'])",
    hand: async (page) => {
      await type(page, "form:has([name='tax_id']) [name='name']", "Lucy Mart");
      await type(page, "form:has([name='tax_id']) [name='email']", "lucy@mart.example");
      await type(page, "form:has([name='tax_id']) [name='tax_id']", "0012345670");
    },
  },
  {
    name: "product",
    say: "new product Espresso cups sku ESP-6 price 250 cost 120",
    path: "/products/new",
    form: "form:has([name='sale_price'])",
    hand: async (page) => {
      await type(page, "form:has([name='sale_price']) [name='name']", "Espresso cups");
      await type(page, "form:has([name='sale_price']) [name='sku']", "ESP-6");
      await type(page, "form:has([name='sale_price']) [name='sale_price']", "250");
      await type(page, "form:has([name='sale_price']) [name='purchase_price']", "120");
    },
  },
];

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(400);
}

const viewport = { width: 1366, height: 768 };

/** Signs in once, as the demo company's owner, and keeps the session: signing in for every browser would be refused. */
async function session(browser) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(`${base}/sign-in`, { waitUntil: "networkidle" });
  await page.locator('button[name="role"][value="owner"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 90_000 });
  await settle(page);
  // Taken before any form is opened, so a new browser starts with no unfinished form and nothing in its tab.
  const state = await context.storageState();
  await context.close();
  return state;
}

/** A new browser, signed in: nothing in it from another one but the session. */
async function signedIn(browser, state) {
  const context = await browser.newContext({ viewport, storageState: state });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await settle(page);
  return { context, page };
}

/** What the form would send, and the totals it shows. The assistant's own mark is left out: it is the one difference. */
async function held(page, form) {
  let last = null;
  // The assistant fills one step at a time; read once two readings in a row agree.
  for (let i = 0; i < 40; i++) {
    const now = await page.locator(form).first().evaluate((el) => {
      // As the form sends it (components/LiveValidation.tsx): a phone that is only its country's dial code is empty.
      const bare = new Set([...el.querySelectorAll("input[type=tel]")].filter((t) => t.dataset.dial && t.value.replace(/\s+/g, "") === `+${t.dataset.dial.replace(/\s+/g, "")}`).map((t) => t.name));
      // A figure is the figure: "250.00" and "250" are the same amount.
      const figure = (v) => (typeof v === "string" && /^-?\d+\.\d+$/.test(v) ? v.replace(/\.?0+$/, "") : v);
      const fields = {};
      for (const [k, v] of new FormData(el)) {
        if (k === "assist_prepared" || k.startsWith("$ACTION")) continue;
        let value = typeof v === "string" ? (bare.has(k) ? "" : figure(v)) : `[file ${v.name}]`;
        if (k === "lines") value = JSON.parse(value).map(({ key, ...line }) => Object.fromEntries(Object.entries(line).map(([f, x]) => [f, figure(x)])));
        (fields[k] ??= []).push(value);
      }
      const totals = [...el.querySelectorAll("dl")].filter((d) => /Total/.test(d.textContent)).map((d) => d.innerText.replace(/\s+/g, " ").trim());
      return JSON.stringify({ fields, totals });
    });
    if (now === last) return JSON.parse(now);
    last = now;
    await page.waitForTimeout(500);
  }
  return JSON.parse(last);
}

function differences(a, b, path = "") {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object") {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differences(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return [`${path}: assistant ${JSON.stringify(a)}, by hand ${JSON.stringify(b)}`];
}

const browser = await chromium.launch();
const state = await session(browser);
const rows = [];
let failed = 0;
/*
 * Every case signs in as the same demo owner, whose requests share one counter of the API's limit (300 a minute,
 * AppServiceProvider). Opening the Overview and a form twice, with suggestions and checks asked for as the form is
 * filled, comes close to it, so each case is given at least PACE before the next begins.
 */
const PACE = 45_000;
let began = 0;
for (const c of CASES) {
  const wait = began + PACE - Date.now();
  if (began && wait > 0) await new Promise((r) => setTimeout(r, wait));
  began = Date.now();
  let problem = null;
  let differ = [];
  try {
    // 1. Asked of the assistant.
    const asked = await signedIn(browser, state);
    const page = asked.page;
    await page.locator("[data-assist-button]").first().click();
    await page.locator("#assist-ask").fill(c.say);
    await page.locator("#assist-ask").press("Enter");
    const card = page.locator('section[aria-label="What the assistant can do"]').first();
    await card.waitFor();
    if (await card.locator("fieldset").count()) throw new Error("the card asks to choose between names: the request must name one of each");
    // Enabled once the names are looked up (the page's policy allows no evaluated script, so no waitForFunction).
    const start = card.locator("button.btn-primary:not([disabled])", { hasText: "filled in" });
    await start.waitFor({ timeout: 30_000 });
    await start.click();
    await page.waitForURL((u) => u.pathname === c.path, { timeout: 60_000 });
    await page.locator('[data-assist="filled"]').waitFor({ timeout: 30_000 });
    await settle(page);
    const notes = await page.locator('[data-assist="filled"] li').allInnerTexts();
    if (notes.length) throw new Error(`the assistant left notes: ${notes.join("; ")}`);
    const byAssistant = await held(page, c.form);
    await page.screenshot({ path: join(out, "shots", `assist-${c.path.replace(/\W+/g, "-")}-${CASES.indexOf(c)}.png`), fullPage: true });
    await asked.context.close();

    // 2. By hand, in a browser that has never seen the request.
    const typed = await signedIn(browser, state);
    await typed.page.goto(`${base}${c.path}`, { waitUntil: "networkidle" });
    await settle(typed.page);
    const empty = await held(typed.page, c.form);
    await c.hand(typed.page);
    await settle(typed.page);
    const byHand = await held(typed.page, c.form);
    await typed.context.close();

    // Two forms left as they opened would agree too: the one filled by hand must hold more than that.
    if (JSON.stringify(byHand) === JSON.stringify(empty)) throw new Error("filling by hand changed nothing: the case no longer fits the form");
    differ = differences(byAssistant, byHand);
  } catch (e) {
    problem = String(e.message ?? e).split("\n")[0];
  }
  const ok = !problem && differ.length === 0;
  if (!ok) failed++;
  rows.push(`| ${c.name} | ${c.say} | ${ok ? "same" : "**differs**"} | ${problem ?? differ.join("<br>") ?? ""} |`);
  console.log(`${ok ? "same   " : "DIFFERS"} ${c.name}${problem ? `: ${problem}` : differ.length ? `\n  ${differ.join("\n  ")}` : ""}`);
}
await browser.close();

const report = [
  "## Filled by the assistant, and by hand",
  "",
  `${CASES.length - failed} of ${CASES.length} forms hold the same values both ways.`,
  "",
  "| Form | Asked | Result | Differences |",
  "|---|---|---|---|",
  ...rows,
  "",
].join("\n");
writeFileSync(join(out, "assist-fill.md"), report);
if (strict && failed) process.exit(1);

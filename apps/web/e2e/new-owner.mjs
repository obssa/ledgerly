// The first minutes of a new customer, in a real browser against the real API (CI job "journey"):
// sign up → step 2 of onboarding → "confirm your email" → the link from the email → create the company →
// Sign-in security (owners need an authenticator app) → set it up → the overview and its Getting started list → a
// walk through the menu → a second company, signing in again to the company chooser, and a second tab paused when
// the browser switches company.
//
// On 30 Nov 2026 a new owner was stuck here: the security page sent itself to itself without end (a flickering page,
// then "This page didn't load"). This fails on that and on any page error, error page or redirect loop.
//
//   BASE      the web app, e.g. http://localhost:3000
//   MAIL_LOG  the API's log file (MAIL_MAILER=log), where the confirmation email's link is read from
//   WAIT_MS   how long one step may take (default 60000; a slow local machine needs more)
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.BASE ?? "http://localhost:3000";
const mailLog = process.env.MAIL_LOG;
if (!mailLog) throw new Error("Set MAIL_LOG to the API's log file");

const email = `owner${Date.now()}@example.test`;
const password = `pw-${Math.random().toString(36).slice(2)}-journey`;
const problems = [];
const steps = [];
const step = (what) => { steps.push(what); console.log(`· ${what}`); };

// A fake microphone, allowed without a prompt: Report an issue records a voice message below.
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
// One context, so the journey can open a second tab in the same browser (one company per browser, below).
const context = await browser.newContext({ viewport: { width: 1366, height: 860 }, permissions: ["microphone"] });
const page = await context.newPage();
page.setDefaultTimeout(Number(process.env.WAIT_MS ?? 60_000));
page.on("pageerror", (e) => problems.push(`page error on ${path()}: ${String(e).slice(0, 200)}`));
// Every page load and in-app navigation, by address: a loop shows as the same address over and over.
const loads = [];
const started = Date.now();
page.on("request", (r) => {
  const u = new URL(r.url());
  if (u.origin !== new URL(base).origin || u.pathname.startsWith("/_next/")) return;
  const kind = r.resourceType() === "document" ? "page" : r.headers()["next-router-prefetch"] ? "prefetch" : r.headers()["rsc"] ? "rsc" : r.method() === "POST" ? "action" : null;
  if (kind) loads.push({ at: Date.now(), path: u.pathname, kind, method: r.method() });
});
// What the browser said and where it went, for the report when a step fails (an intermittent stop after "I have
// saved them", 2 Dec 2026, left no trace in the server logs).
const said = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") said.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
page.on("framenavigated", (f) => { if (f === page.mainFrame()) said.push(`at ${((Date.now() - started) / 1000).toFixed(1)}s now on ${new URL(f.url()).pathname}`); });
page.on("response", (r) => {
  const u = new URL(r.url());
  if (u.origin === new URL(base).origin && !u.pathname.startsWith("/_next/static") && (r.status() >= 300)) said.push(`${r.status()} ${r.request().method()} ${u.pathname}${r.headers()["location"] ? ` -> ${r.headers()["location"]}` : ""}`);
});
const path = () => new URL(page.url()).pathname;

/** Fails when the page shows an error page, or reloaded one address more than `most` times in the last 15 seconds. */
async function settled(label, most = 3) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  // A prefetch is the router getting a link ready, not the page loading: the menu's own "Overview" link prefetches "/".
  const recent = loads.filter((l) => l.at > Date.now() - 15_000 && l.path === path() && l.kind !== "action" && l.kind !== "prefetch");
  if (recent.length > most) {
    problems.push(`${label}: ${path()} loaded ${recent.length} times in 15 seconds (a redirect loop): ${recent.map((l) => l.kind).join(", ")}`);
  }
  if (await page.getByText("This page didn't load").count()) problems.push(`${label}: error page on ${path()}`);
}

/** The six-digit code an authenticator app shows now (RFC 6238: SHA-1, 30 seconds). */
function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

try {
  await page.goto(`${base}/sign-up`);
  await page.fill("#name", "Yabu Lema");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/onboarding/);
  await settled("after sign-up");
  step("signed up, on onboarding");

  await page.fill("#legal_name", "Abyssinia Journey Traders PLC");
  await page.fill("#tin", "0012345678");   // the tax number and phone are required
  await page.fill("#phone", "+251 11 000 0000");
  await page.getByRole("button", { name: "Create company" }).click();
  await page.getByText("I have confirmed it, create my company").waitFor();
  await page.waitForTimeout(3000);   // any save the page makes by itself would land by now
  if ((await page.inputValue("#legal_name")) !== "Abyssinia Journey Traders PLC") problems.push("the form emptied after asking to confirm the email");
  step("asked to confirm the email, the form kept");

  const links = [...readFileSync(mailLog, "utf8").matchAll(/\/verify-email\?token=([A-Za-z0-9_-]+)/g)];
  if (!links.length) throw new Error("No confirmation link in the mail log");
  await page.goto(`${base}/verify-email?token=${links[links.length - 1][1]}`);
  await page.getByRole("link", { name: /Continue to Evenbooks|Go to Evenbooks/ }).click();
  await page.waitForURL(/\/onboarding/);
  if ((await page.inputValue("#legal_name")) !== "Abyssinia Journey Traders PLC") problems.push("onboarding lost the legal name after the email link");
  step("email confirmed, back on onboarding with the details kept");

  await page.getByRole("button", { name: "Create company" }).click();
  await page.waitForURL(/\/security/);
  await page.waitForTimeout(8000);   // long enough for a loop to show
  await settled("after creating the company", 3);
  await page.getByText(/One more step: .* requires an authenticator app for your account/).waitFor();
  step("company created, on Sign-in security with the reason shown");

  await page.getByRole("button", { name: "Set up authenticator app" }).click();
  const secret = (await page.locator("img[alt^='QR code'] ~ p span").innerText()).replace(/\s/g, "");
  await page.fill("#code", totp(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.getByText("Save your recovery codes").waitFor();
  await page.getByRole("link", { name: "I have saved them" }).click();
  await page.waitForURL((u) => new URL(u).pathname === "/");
  await settled("overview");
  step("authenticator on, the overview opens");

  // Getting started: a new company finds its first steps on the overview. Its owner is shown all five, can say one is
  // not needed, can put the list away, and brings it back in Settings.
  const list = page.locator('section[aria-label="Getting started"] >> visible=true').first();
  await list.waitFor();
  const listed = await list.locator("ol > li").count();
  if (listed !== 5) problems.push(`Getting started lists ${listed} steps for a new owner, not 5`);
  // The bank, wallet and cash accounts a chart starts with are placeholders: they do not tick the first step.
  if ((await list.getByRole("button", { name: "Add your bank accounts: not needed" }).count()) !== 1) {
    problems.push("Getting started ticks the bank accounts of a company that has only the accounts its chart came with");
  }
  for (const name of ["Show me: Create your first invoice", "Open: Create your first invoice"]) {
    if ((await list.getByRole("link", { name }).count()) !== 1) problems.push(`Getting started has no "${name}"`);
  }
  await list.getByRole("button", { name: "Invite your team: not needed" }).click();
  await list.getByRole("button", { name: "Invite your team: needed after all" }).waitFor();
  await list.getByRole("button", { name: "Hide this list" }).click();
  await list.waitFor({ state: "hidden" });
  await page.goto(`${base}/settings`);
  await settled("/settings");
  await page.check("#getting-started");
  await page.getByRole("button", { name: "Save company details" }).click();
  await page.getByText("Company settings saved.").waitFor();
  await page.goto(`${base}/`);
  await settled("overview");
  await list.getByRole("button", { name: "Invite your team: needed after all" }).waitFor();
  step("Getting started lists the first steps; the owner marks one as not needed, hides the list and brings it back");

  for (const to of ["/invoices", "/customers", "/bills", "/banking", "/products", "/accounts", "/reports", "/settings", "/settings/accounting", "/settings/sales", "/settings/forms", "/settings/tracking", "/settings/billing", "/settings/team", "/security"]) {
    await page.goto(`${base}${to}`);
    await settled(to);
    if (path() !== to) problems.push(`${to} went to ${path()}`);
  }
  step("walked the menu");

  // A saved choice stays on screen after the save (a reset used to put the old choice back), and the Team page says
  // who a stricter choice would send to set up an authenticator app before it is saved.
  await page.goto(`${base}/settings/team`);
  await settled("/settings/team");
  await page.selectOption("#authenticator", "optional");
  await page.getByRole("button", { name: "Save the sign-in rule" }).click();
  await page.getByText("Company settings saved.").waitFor();
  if ((await page.inputValue("#authenticator")) !== "optional") problems.push("the saved authenticator choice did not stay on screen");
  await page.reload();
  if ((await page.inputValue("#authenticator")) !== "optional") problems.push("the authenticator choice was not saved");
  await page.selectOption("#authenticator", "everyone");
  await page.getByText("Everyone this applies to already signs in with an authenticator app.").waitFor();
  step("settings choices stay as saved");

  // Report an issue (127): from a page with its tab, a screenshot marked up, a voice message and a note; then it is
  // under My reports with the page's link, the screenshot and the recording.
  await page.goto(`${base}/settings/forms`);
  await settled("/settings/forms");
  await page.getByRole("button", { name: /^Report an issue/ }).click();
  const panel = page.getByRole("dialog", { name: "Report an issue" });
  await panel.waitFor();
  if (!(await panel.getByText("/settings/forms").count())) problems.push("the report panel does not show the page's link");
  if (await panel.getByRole("img", { name: /^Screenshot of the page/ }).count()) {
    await panel.getByRole("button", { name: "Mark up", exact: true }).click();
    const canvas = page.getByRole("img", { name: "The screenshot, to mark up" });
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 120, { steps: 5 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Done" }).click();
    await panel.getByRole("img", { name: /with 1 mark/ }).waitFor();
  } else {
    problems.push("Report an issue took no screenshot");
  }
  await panel.getByRole("button", { name: "Record a voice message" }).click();
  await page.waitForTimeout(2500);
  await panel.getByRole("button", { name: "Stop" }).click();
  await panel.locator("audio").waitFor();
  await panel.getByLabel(/^Note/).fill("The journey test: the Save button looks fine.");
  await panel.getByRole("button", { name: "Send report" }).click();
  await panel.getByText(/^Sent as R-\d+/).waitFor();
  await panel.getByRole("link", { name: "Open the report" }).click();
  await page.waitForURL((u) => /^\/issues\/[0-9a-f-]{36}$/.test(new URL(u).pathname));
  await settled("the report");
  if (!(await page.getByText("/settings/forms").count())) problems.push("the report does not keep the page's link");
  if (!(await page.locator("audio").count())) problems.push("the report has no voice message");
  if (!(await page.getByRole("img", { name: "Screenshot sent with the report" }).count())) problems.push("the report has no screenshot");
  if (!(await page.getByText("Sent", { exact: true }).count())) problems.push("the report's status is not shown");
  step("an issue reported with a screenshot, a voice message and the page's link");

  // One company per browser and the company chooser (25 Dec 2026): a second company, then signing in again asks which
  // to open; Switch company goes through the chooser; a tab left in the company before is paused and its posts refused.
  const first = "Abyssinia Journey Traders PLC";
  const second = "Journey Second Trading PLC";
  await page.goto(`${base}/`);
  await settled("overview");
  await page.locator("details[data-menu] > summary", { hasText: first }).first().click();
  if (await page.getByRole("link", { name: "Switch company" }).filter({ visible: true }).count()) problems.push("Switch company is offered with only one company");
  await page.getByRole("link", { name: "+ Add a company" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/onboarding/);
  await page.fill("#legal_name", second);
  for (const [field, value] of [["#tin", "0098765432"], ["#phone", "+251 11 000 0001"]]) {
    if (await page.locator(field).count()) await page.fill(field, value);
  }
  await page.getByRole("button", { name: /Create company|Add company|Add a company/ }).click();
  await page.waitForURL((u) => new URL(u).pathname === "/");
  await settled("the second company's overview");
  step("a second company added; its overview opens");

  await page.getByLabel(/^Signed in as/).click();
  await page.getByRole("button", { name: "Sign out" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/sign-in/);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/sign-in\/code/);
  // The code just used to turn the app on is refused a second time: wait for the next one.
  const window_ = Math.floor(Date.now() / 30_000);
  while (Math.floor(Date.now() / 30_000) === window_) await page.waitForTimeout(1000);
  await page.fill("#code", totp(secret));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => new URL(u).pathname === "/companies");
  await settled("the chooser");
  await page.getByRole("heading", { name: "Choose a company" }).waitFor();
  const card = (name) => page.locator("li", { has: page.getByRole("heading", { name, exact: true }) });
  for (const name of [first, second]) if (!(await card(name).count())) problems.push(`the chooser does not list ${name}`);
  if (!(await card(second).getByText("Last opened here").count())) problems.push("the chooser does not mark the company opened last");
  step("signing in with two companies opens the chooser");

  await card(first).getByRole("button", { name: "Open", exact: true }).click();
  await page.waitForURL((u) => new URL(u).pathname === "/");
  await settled("the first company's overview");
  await page.locator("details[data-menu] > summary", { hasText: first }).first().waitFor();
  const firstId = await page.evaluate(() => JSON.parse(localStorage.getItem("evenbooks.company") ?? "{}").id);
  if (!firstId) problems.push("the page did not say which company this browser opened");
  step("the chosen company opens");

  // A second tab switches the browser to the other company: the first tab is paused.
  const other = await context.newPage();
  await other.goto(`${base}/`);
  await other.locator("details[data-menu] > summary", { hasText: first }).first().click();
  await other.getByRole("link", { name: "Switch company" }).filter({ visible: true }).first().click();
  await other.waitForURL((u) => new URL(u).pathname === "/companies");
  await other.locator("li", { has: other.getByRole("heading", { name: second, exact: true }) }).getByRole("button", { name: "Open", exact: true }).click();
  await other.waitForURL((u) => new URL(u).pathname === "/");
  await other.locator("details[data-menu] > summary", { hasText: second }).first().waitFor();
  await page.bringToFront();
  const paused = page.getByRole("alertdialog", { name: "This tab is paused" });
  await paused.waitFor();
  if (!(await paused.getByText(second).count())) problems.push("the paused tab does not say which company the browser is in now");
  // What the first tab would post is refused before anything runs.
  const stale = await page.request.post(`${base}/settings`, { headers: { "x-evenbooks-company": firstId }, maxRedirects: 0 });
  if (stale.status() !== 409) problems.push(`a post from the paused tab was answered ${stale.status()}, not 409`);
  step("a switch in another tab pauses this one, and its posts are refused");

  // Switching the browser back from the paused tab: it reloads in its company, and the other tab is paused in turn.
  await paused.getByRole("button", { name: /^Switch the browser back to/ }).click();
  await page.locator("details[data-menu] > summary", { hasText: first }).first().waitFor();
  await settled("switched back");
  if (await page.getByRole("alertdialog", { name: "This tab is paused" }).count()) problems.push("the tab is still paused after switching back");
  await other.bringToFront();
  await other.getByRole("alertdialog", { name: "This tab is paused" }).waitFor();
  await other.close();
  step("switching back from the paused tab works, and pauses the other tab");
} catch (error) {
  const shown = await page.locator("[role=alert], [role=status]").allInnerTexts().catch(() => []);
  problems.push(`stopped on ${path()} after "${steps.at(-1) ?? "start"}": ${String(error).split("\n")[0]}${shown.length ? ` (the page says: ${shown.join(" | ").slice(0, 300)})` : ""}`);
  const last = loads.filter((l) => l.at > Date.now() - 90_000).map((l) => `${((l.at - started) / 1000).toFixed(1)}s ${l.kind} ${l.method} ${l.path}`);
  console.error(`\nRequests in the last 90 seconds:\n  ${last.join("\n  ") || "none"}`);
  console.error(`\nThe browser said, and where it went:\n  ${said.slice(-40).join("\n  ") || "nothing"}`);
  await page.screenshot({ path: "journey-failure.png", fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("\nA new owner gets from sign-up to the overview.");

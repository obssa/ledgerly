// Every page, as a customer sees it (CI job "walkthrough"): the demo company's books (php artisan ledgerly:demo-setup),
// signed in as its owner, each page of the app at a laptop's width (1366×768) and a phone's (390×844); then as its
// viewer, and the pages for people signed out. Looks only: it opens pages and follows no button, so nothing changes.
//
// For each page it notes what a customer would meet: a page error, an error page, an HTTP error, a redirect loop, a
// page slower than 3 seconds to settle, a page wider than the screen (and what sticks out), a page without a heading,
// and, at the laptop's width, the accessibility rules of WCAG 2.2 A and AA (axe-core). Pages with an id ([id]) are
// opened from a link to them found on the other pages.
//
//   BASE    the web app, e.g. http://localhost:3000
//   OUT     where the report and screenshots go (default ./walkthrough)
//   ONLY    a part of the path to keep (e.g. "/reports"), for a quicker run
//   STRICT  1: exit 1 when a page breaks, scrolls sideways or has a serious accessibility problem
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import * as axeModule from "@axe-core/playwright";

const AxeBuilder = axeModule.AxeBuilder ?? axeModule.default?.default ?? axeModule.default;

const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "walkthrough";
const only = process.env.ONLY ?? "";
const strict = process.env.STRICT === "1";
const SLOW_MS = 3000;
mkdirSync(join(out, "shots"), { recursive: true });

// ---------- the pages: every page.tsx of the app, as paths ----------
const appDir = fileURLToPath(new URL("../src/app/(app)", import.meta.url));
function pageFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return pageFiles(p);
    return name === "page.tsx" ? [p] : [];
  });
}
/** "(app)/invoices/[id]/edit/page.tsx" → "/invoices/[id]/edit"; route groups "(x)" are not in the address. */
const toPath = (file) => "/" + relative(appDir, file).split(sep).slice(0, -1).filter((s) => !/^\(.*\)$/.test(s)).join("/");
const patterns = [...new Set(pageFiles(appDir).map(toPath))].sort();
/** The static folders next to each dynamic one ("new", "recurring"): never taken for an id. */
const staticChildren = new Map();
for (const p of patterns) {
  const parts = p.split("/");
  for (let i = 1; i < parts.length; i++) {
    const parent = parts.slice(0, i).join("/") || "/";
    if (!parts[i].startsWith("[")) (staticChildren.get(parent) ?? staticChildren.set(parent, new Set()).get(parent)).add(parts[i]);
  }
}
const isDynamic = (p) => p.includes("[");
// The menu's pages with a query ("/reports/ar-ageing?view=detail", "/tax?kind=withholding"): other views of a page.
const navigation = readFileSync(fileURLToPath(new URL("../src/lib/navigation.ts", import.meta.url)), "utf8");
const variants = [...new Set([...navigation.matchAll(/href: "(\/[^"]*\?[^"]*)"/g)].map((m) => m[1]))];

// ---------- what was found ----------
const findings = [];
const visits = [];
const note = (who, width, path, kind, detail) => {
  findings.push({ who, width, path, kind, detail: String(detail).slice(0, 400) });
};
const links = new Set();
const unlinked = new Set();   // pages with an id reached by building their address, not by a link (an /edit, a /cheque)
let axeChecked = 0;   // pages the accessibility rules ran on, so a clean report is known to be one   // every in-app address seen in a link, for the pages with an id

/** Waits until the page is quiet; the time it took. */
async function settle(page) {
  const t = Date.now();
  await page.waitForLoadState("networkidle", { timeout: 45_000 }).catch(() => {});
  await page.waitForTimeout(600);
  return Date.now() - t;
}

/** Wider than the screen: by how much, and the outermost elements that stick out (with the escapees of 274, things placed absolutely). */
async function sideways(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const extra = document.documentElement.scrollWidth - vw;
    if (extra <= 1) return null;
    const scrolls = (el) => ["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(el).overflowX);
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.right <= vw + 1 || r.width === 0) continue;
      // Inside a box that scrolls (and is its containing block, unless it is placed absolutely): does not count.
      let clipped = false;
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (scrolls(p) && (getComputedStyle(el).position !== "absolute" || getComputedStyle(p).position !== "static")) { clipped = true; break; }
      }
      if (clipped) continue;
      const parentOut = el.parentElement && el.parentElement.getBoundingClientRect().right > vw + 1;
      if (parentOut && out.length) continue;
      const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${String(el.className || "").split(/\s+/).slice(0, 4).join(".")}`;
      out.push(`${name} (right ${Math.round(r.right)}px${getComputedStyle(el).position === "absolute" ? ", absolute" : ""}) "${(el.textContent || "").trim().slice(0, 40)}"`);
      if (out.length >= 3) break;
    }
    return { extra, culprits: out };
  });
}

/**
 * The menu at a laptop's width: pointing at each item of the rail that has pages opens their card beside that item
 * (level with it, or moved up just enough to stay on screen), never at the top of the rail.
 */
async function menuCards(page, width) {
  await page.goto(base + "/", { waitUntil: "domcontentloaded" });
  await settle(page);
  const items = await page.locator('nav[aria-label="Main"] [id^="rail-"]').evaluateAll((els) => els.map((e) => e.id));
  let checked = 0;
  for (const id of items) {
    const item = page.locator(`#${id}`);
    await page.mouse.move(400, 300);   // away first, so the card closes
    await page.waitForTimeout(350);
    await item.hover();
    const card = page.locator("#rail-pages");
    if (!(await card.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false))) continue;   // one page only: no card
    await page.waitForTimeout(250);   // the card's opening motion
    const at = await item.boundingBox();
    const box = await card.boundingBox();
    const viewport = page.viewportSize();
    checked++;
    if (!at || !box) continue;
    const beside = box.y <= at.y + at.height && box.y + box.height >= at.y;   // the card spans the item's height
    const inside = box.y >= 0 && box.y + box.height <= viewport.height;
    if (!beside || !inside) note("owner", width, "/", "menu-card", `${id}: item at ${Math.round(at.y)}px, card from ${Math.round(box.y)} to ${Math.round(box.y + box.height)}px`);
    if (id === "rail-banking") await page.screenshot({ path: join(out, "shots", `owner-${width}-menu-banking.png`) });
  }
  if (checked === 0) note("owner", width, "/", "menu-card", "no item of the rail opened a card");
}

/** Opens one page and notes what is wrong with it. */
async function visit(page, who, width, path, { axe = false, shot = true, collect = false } = {}) {
  const errors = [];
  const onError = (e) => errors.push(`page error: ${String(e).split("\n")[0]}`);
  const onConsole = (m) => { if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 200)}`); };
  page.on("pageerror", onError);
  page.on("console", onConsole);
  const started = Date.now();
  let status = 0;
  try {
    const res = await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: 60_000 });
    status = res?.status() ?? 0;
  } catch (e) {
    note(who, width, path, "did-not-open", e.message.split("\n")[0]);
  }
  let took = Date.now() - started + (await settle(page));
  // An error page, once: the API's rate limit (300 a minute) shows as one; a minute later it opens or it is real.
  if (await page.getByText("This page didn't load").count()) {
    await page.waitForTimeout(61_000);
    const t = Date.now();
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    took = Date.now() - t + (await settle(page));
    if (await page.getByText("This page didn't load").count()) note(who, width, path, "error-page", "This page didn't load (twice, a minute apart)");
    else errors.length = 0;
  }
  page.off("pageerror", onError);
  page.off("console", onConsole);

  const landed = new URL(page.url()).pathname;
  if (status >= 400) note(who, width, path, "http-error", `HTTP ${status}`);
  for (const e of errors) note(who, width, path, e.startsWith("page error") ? "page-error" : "console-error", e);
  if (took > SLOW_MS) note(who, width, path, "slow", `${(took / 1000).toFixed(1)} s to settle`);
  const wide = await sideways(page).catch(() => null);
  if (wide) note(who, width, path, "sideways", `${wide.extra}px wider than the screen: ${wide.culprits.join("; ") || "nothing found sticking out"}`);
  if (landed === new URL(base + path).pathname && !(await page.locator("h1").count())) note(who, width, path, "no-heading", "no <h1> on the page");
  // A page that streams can say "not found" with HTTP 200 (a menu link to /inventory/bin-card did, 3 Dec 2026).
  // Built without a link (a cheque page of a payment that was not a cheque): only worth knowing, unless linked.
  if (await page.getByText("This page could not be found").count()) note(who, width, path, unlinked.has(path) ? "not-found-unlinked" : "not-found", "the page says it could not be found");
  // What a person should never read: a date the computer's way (2026-11-30) or an internal id, in the page's text
  // (not in fields, links or hidden parts).
  const raw = await page.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const dates = new Set(); const ids = new Set();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest("script,style,input,textarea,select,option,.sr-only,[hidden]") || !el.getClientRects().length) continue;
      for (const m of n.textContent.matchAll(/\b(?:19|20)\d\d-\d\d-\d\d\b/g)) dates.add(m[0]);
      for (const m of n.textContent.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi)) ids.add(m[0]);
    }
    return { dates: [...dates].slice(0, 3), ids: [...ids].slice(0, 2) };
  }).catch(() => ({ dates: [], ids: [] }));
  if (raw.dates.length) note(who, width, path, "raw-date", `dates not in the company's format: ${raw.dates.join(", ")}`);
  if (raw.ids.length) note(who, width, path, "raw-id", `internal ids shown: ${raw.ids.join(", ")}`);
  // A closed list whose chosen words do not fit its box ("Stock product (kept in stc", 3 Dec 2026).
  const cut = await page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d");
    const out = [];
    for (const sel of document.querySelectorAll("main select:not([multiple])")) {
      const text = sel.options[sel.selectedIndex]?.text?.trim();
      if (!text || !sel.getClientRects().length || sel.closest(".sr-only,[hidden]")) continue;
      const cs = getComputedStyle(sel);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (cs.appearance === "none" ? 0 : 20);
      if (ctx.measureText(text).width > room + 1) out.push(`"${text}"`);
    }
    return out.slice(0, 4);
  }).catch(() => []);
  if (cut.length) note(who, width, path, "cut-off", `list text cut off: ${cut.join(", ")}`);
  // A text box, or a line's growing description, whose words do not fit (empty, amount and hidden ones aside).
  const cutFields = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("main input.field, main textarea")) {
      const text = el.value.trim();
      if (!text || !el.getClientRects().length || el.closest(".sr-only,[hidden]")) continue;
      if (el instanceof HTMLInputElement) {
        if (!["text", "search", "email", "url", "tel"].includes(el.type) || el.inputMode === "decimal") continue;
        if (el.scrollWidth > el.clientWidth + 1) out.push(`"${text.slice(0, 60)}"`);
      } else if (el.scrollHeight > el.clientHeight + 1) out.push(`"${text.slice(0, 60)}"`);
    }
    return out.slice(0, 4);
  }).catch(() => []);
  if (cutFields.length) note(who, width, path, "cut-off", `field text cut off: ${cutFields.join(", ")}`);

  if (axe && landed === new URL(base + path).pathname) {
    try {
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      axeChecked++;
      for (const v of r.violations) {
        const where = v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ");
        note(who, width, path, `a11y-${v.impact ?? "minor"}`, `${v.id}: ${v.help} (${v.nodes.length}×) ${where}`);
      }
    } catch (e) {
      note(who, width, path, "a11y-not-run", e.message.split("\n")[0]);
    }
  }
  if (collect) {
    for (const href of await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")))) {
      if (!href || !href.startsWith("/") || href.startsWith("//")) continue;
      links.add(href.split("#")[0].split("?")[0]);
    }
  }
  if (shot) {
    const file = `${who}-${width}${path === "/" ? "-home" : path.replace(/[^a-z0-9]+/gi, "-")}.jpg`.slice(0, 180);
    await page.screenshot({ path: join(out, "shots", file), fullPage: true, type: "jpeg", quality: 55 }).catch(() => {});
  }
  visits.push({ who, width, path, landed, status, ms: took });
  console.log(`${who} ${width} ${path}${landed !== new URL(base + path).pathname ? ` → ${landed}` : ""} ${status} ${(took / 1000).toFixed(1)}s`);
}

/** A page with an id, filled from a link seen on the other pages; null when no page links to one. */
function resolve(pattern) {
  const parts = pattern.split("/");
  const rx = new RegExp("^" + parts.map((s, i) => {
    if (!s.startsWith("[")) return s.replace(/[.*+?^${}()|\\]/g, "\\$&");
    const statics = [...(staticChildren.get(parts.slice(0, i).join("/") || "/") ?? [])];
    return `(?!(?:${statics.map((x) => x.replace(/[.*+?^${}()|\\[\]]/g, "\\$&")).join("|") || "\\b\\B"})(?:/|$))[^/]+`;
  }).join("/") + "$");
  const direct = [...links].find((l) => rx.test(l));
  if (direct) return direct;
  // No link to the page itself (an /edit, a /statement): the page of its id, plus the rest of the pattern.
  for (let cut = parts.length - 1; cut > 1; cut--) {
    if (!parts.slice(cut).every((s) => !s.startsWith("["))) continue;
    const head = resolve(parts.slice(0, cut).join("/"));
    if (head) {
      const built = [head, ...parts.slice(cut)].join("/");
      unlinked.add(built);
      return built;
    }
  }
  return null;
}

async function signedInAs(browser, role, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(`${base}/sign-in`, { waitUntil: "networkidle" });
  await page.locator(`button[name="role"][value="${role}"]`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 90_000 });
  await settle(page);
  return { context, page };
}

const browser = await chromium.launch();
const keep = (p) => !only || p.includes(only);
const laptop = { width: 1366, height: 768 };
const phone = { width: 390, height: 844 };

// 1. The owner at a laptop's width: every page without an id (collecting links), then those with one.
const owner = await signedInAs(browser, "owner", laptop);
for (const p of patterns.filter((p) => !isDynamic(p) && keep(p))) await visit(owner.page, "owner", "laptop", p, { axe: true, collect: true });
const resolved = [];
const unreached = [];
for (const p of patterns.filter((p) => isDynamic(p) && keep(p))) {
  const path = resolve(p);
  if (path) resolved.push(path); else unreached.push(p);
}
for (const p of resolved) await visit(owner.page, "owner", "laptop", p, { axe: true, collect: true });
// Pages whose id appeared only on a page with an id.
for (const p of unreached.splice(0)) {
  const path = resolve(p);
  if (path) { resolved.push(path); await visit(owner.page, "owner", "laptop", path, { axe: true }); } else unreached.push(p);
}
for (const p of variants.filter(keep)) await visit(owner.page, "owner", "laptop", p, { axe: true });
// Step 12: each report opened with a filter set, so the Filter's fields, its chips and the narrowed report are checked
// as well as the report itself. Ids come from the links seen on the way (a product, a customer, an account, a bank);
// numbers and words are typed, as a person would.
const idIn = (prefix) => [...links].map((l) => new RegExp(`^${prefix}/([0-9a-f-]{36})$`).exec(l)?.[1]).find(Boolean);
const [product, customer, supplier, account, bank] = ["/products", "/customers", "/suppliers", "/accounts", "/banking"].map(idIn);
const filtered = [
  "/reports/trial-balance?account_from=4000&account_to=6999", "/reports/trial-balance?mode=period&account_type=expense",
  "/reports/balance-sheet?account_type=asset", "/reports?account_from=6000&source=bill,expense", "/reports/cash-flow?source=invoice",
  "/reports/cash-flow?method=direct&account_type=income", "/reports/changes-in-equity?account_from=3000",
  "/reports/ar-ageing?currency=ETB", "/reports/ap-ageing?ref=R", "/reports/ar-ageing?view=detail&number=INV-0001",
  "/reports/sales?group=item&number=INV-0001", "/reports/purchases?group=contact&number=BILL-0001",
  "/reports/exchange-gains?words=payment", "/reports/custom?rows=account&account_type=expense",
  "/audit?words=invoice", "/reports/changes?words=INV", "/tax?side=sales&party=a", "/tax?rate=VAT15", "/tax?kind=withholding&party=a",
  ...(customer ? [`/reports/ar-ageing?names=${customer}`, `/customers/${customer}/statement?source=invoice`] : []),
  ...(supplier ? [`/suppliers/${supplier}/statement?amount_min=100`] : []),
  ...(product ? [`/reports/stock-movement?item_id=${product}`, `/reports/stock-ageing?item_id=${product}`, `/reports/inventory-valuation?item_id=${product}`,
    `/reports/sales?group=item&item_id=${product}`] : []),
  ...(account ? [`/reports/by-tag?account_ids=${account}`, `/reports/profit-by-dimension?kind=location&account_ids=${account}`,
    `/reports/budget-vs-actuals?account_ids=${account}`] : []),
  ...(bank ? [`/banking/${bank}?words=payment`] : []),
];
for (const p of filtered.filter(keep)) await visit(owner.page, "owner", "laptop", p, { axe: true });
if (!only) await menuCards(owner.page, "laptop");
await owner.context.close();
const all = [...patterns.filter((p) => !isDynamic(p) && keep(p)), ...variants.filter(keep), ...resolved];

// 2. The owner on a phone, in a session of its own (the API counts each session's requests apart).
const mobile = await signedInAs(browser, "owner", phone);
for (const p of all) await visit(mobile.page, "owner", "phone", p);
await mobile.context.close();

// 3. The viewer, who may only look: every page must open, or say that the role cannot.
const viewer = await signedInAs(browser, "viewer", laptop);
for (const p of all) await visit(viewer.page, "viewer", "laptop", p, { shot: false });
await viewer.context.close();

// 4. Signed out: the pages before signing in.
for (const [width, viewport] of [["laptop", laptop], ["phone", phone]]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  for (const p of ["/sign-in", "/sign-up", "/forgot-password"]) await visit(page, "visitor", width, p, { axe: width === "laptop" });
  await context.close();
}
await browser.close();

// ---------- the report ----------
const GATE = new Set(["menu-card", "page-error", "error-page", "http-error", "did-not-open", "not-found", "sideways", "a11y-serious", "a11y-critical"]);
const byKind = Object.entries(findings.reduce((m, f) => ({ ...m, [f.kind]: (m[f.kind] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
const slowest = [...visits].sort((a, b) => b.ms - a.ms).slice(0, 15);
const md = [
  "# Walkthrough",
  "",
  `${visits.length} page visits (${all.length} pages; owner on laptop and phone, viewer, signed out). ${findings.length} findings. Accessibility rules (WCAG 2.2 A/AA) ran on ${axeChecked} pages.`,
  "",
  "| Kind | Count |", "| --- | --- |", ...byKind.map(([k, n]) => `| ${GATE.has(k) ? `**${k}**` : k} | ${n} |`),
  "",
  `Pages with an id that no page links to (${unreached.length}): ${unreached.join(", ") || "none"}`,
  "",
  "## Slowest", "", ...slowest.map((v) => `- ${(v.ms / 1000).toFixed(1)} s ${v.who} ${v.width} ${v.path}`),
  "",
  "## Findings", "",
  ...[...findings].sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path)).map((f) => `- **${f.kind}** ${f.who} ${f.width} \`${f.path}\`: ${f.detail}`),
  "",
].join("\n");
writeFileSync(join(out, "report.md"), md);
writeFileSync(join(out, "report.json"), JSON.stringify({ visits, findings, unreached }, null, 1));
console.log(`\n${visits.length} visits, ${findings.length} findings: ${byKind.map(([k, n]) => `${k} ${n}`).join(", ")}`);
const blocking = findings.filter((f) => GATE.has(f.kind));
if (strict && blocking.length) {
  console.error(`${blocking.length} findings that stop the build (see ${join(out, "report.md")})`);
  process.exit(1);
}

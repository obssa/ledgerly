// The user guide's screenshots (CI workflow "guide"): each entry of src/content/guide/*/shots.json, taken in the demo
// company's books (php artisan ledgerly:demo-setup) at 1440 × 900 and saved as OUT/shots/NAME.png. Looks only: the
// steps open menus, tabs and forms but never save. A shot that fails is reported and the rest go on.
//
//   BASE  the web app, e.g. http://localhost:3000
//   OUT   where the screenshots and report.json go (default ./guide-shots)
//   ONLY  a part of the name to keep, for a quicker run
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "guide-shots";
const only = process.env.ONLY ?? "";
mkdirSync(join(out, "shots"), { recursive: true });

const root = fileURLToPath(new URL("../src/content/guide/", import.meta.url));
const shots = readdirSync(root).filter((d) => /^\d\d-/.test(d)).sort()
  .flatMap((d) => existsSync(join(root, d, "shots.json")) ? JSON.parse(readFileSync(join(root, d, "shots.json"), "utf8")).map((s) => ({ ...s, chapter: d })) : [])
  .filter((s) => !only || s.name.includes(only));

const names = new Set();
for (const s of shots) {
  if (names.has(s.name)) throw new Error(`Two screenshots are called ${s.name}`);
  names.add(s.name);
}

const viewport = { width: 1440, height: 900 };

// Screenshots of the app use few colours: saved with a palette of 256 they look the same at a third of the size, which
// the guide's pages load faster for. sharp comes with Next; without it a screenshot is saved as taken.
const sharp = await import("sharp").then((m) => m.default).catch(() => null);
const smaller = async (png) => sharp ? sharp(png).png({ palette: true, quality: 100, colours: 256, dither: 0, compressionLevel: 9, effort: 10 }).toBuffer() : png;
const browser = await chromium.launch();
const sessions = {};

/** A signed-in (or signed-out) browser for each role, made once. */
async function session(who) {
  if (sessions[who]) return sessions[who];
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  if (who !== "visitor") {
    await page.goto(`${base}/sign-in`, { waitUntil: "networkidle" });
    await page.locator(`button[name="role"][value="${who}"]`).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 90_000 });
  }
  sessions[who] = page;
  return page;
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(400);
}

/**
 * What a step points at: the first one that can be seen (or the one its "nth=" counts to). The app keeps the page before this one in the document, hidden,
 * and its links would match first.
 */
const seen = (page, selector) => {
  const [, what, n] = /^([^]*?)(?: >> nth=(\d+))?$/.exec(selector);
  return page.locator(`${what} >> visible=true`).nth(Number(n ?? 0));
};

/** One screenshot: open the page, take the steps, then capture the window, the whole page or one element. */
async function take(page, s) {
  await page.goto(base + s.path, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await settle(page);
  for (const step of s.steps ?? []) {
    if (step.click) await seen(page, step.click).click();
    else if (step.hover) await seen(page, step.hover).hover();
    else if (step.fill) await seen(page, step.fill[0]).fill(step.fill[1]);
    else if (step.press) await page.keyboard.press(step.press);
    else if (step.wait) await page.waitForTimeout(step.wait);
    // Until something of the page is drawn: a page that is still loading shows its skeleton, never the guide's subject.
    else if (step.waitFor) await seen(page, step.waitFor).waitFor({ timeout: 30_000 });
    await settle(page);
  }
  // The pointer away from anything it would highlight, unless a step pointed at something on purpose.
  if (!(s.steps ?? []).some((x) => x.hover)) await page.mouse.move(viewport.width - 2, viewport.height - 2);
  // The demo's "Demo · signed in as Owner" badge is the demo's, not the product's: left out of the guide.
  await page.evaluate(() => document.querySelectorAll('p[role="status"]').forEach((p) => { if (p.textContent?.trim().startsWith("Demo ·")) p.remove(); }));
  // So is the sign-in page's "Try the demo" section: the live site has demo sign-in off, and readers never see it.
  await page.evaluate(() => document.querySelector('section[aria-labelledby="demo_heading"]')?.remove());
  // Taking the badge away moves the page up under a guided tour's ring, which finds its field again within a quarter
  // of a second: given that long, so the ring is round the field in the picture and not where the field was.
  if (await page.locator("[data-tour-ring]").count()) await page.waitForTimeout(500);
  // An error screen is never a screenshot of the guide (the API's rate limit, a page that did not load).
  if (await page.getByText(/This page didn.t load|Too many requests/i).count()) throw new Error(`${s.path} showed an error screen`);
  const png = s.clip
    ? await seen(page, s.clip).screenshot({ animations: "disabled" })
    : await page.screenshot({ fullPage: Boolean(s.full), animations: "disabled" });
  writeFileSync(join(out, "shots", `${s.name}.png`), await smaller(png));
}

const message = (e) => String(e?.message ?? e).split(/\r?\n/).filter((l) => l.trim()).slice(0, 4).join(" | ");

const report = [];
for (const s of shots) {
  const who = s.who ?? "owner";
  const started = Date.now();
  let error = null;
  // A shot that fails is tried once more in a new browser, signed in again, after a minute: the script opens pages far
  // faster than a person, so it can reach the API's limit of requests a minute for one user; a minute later it is clear.
  for (const attempt of [1, 2]) {
    if (attempt === 2) await new Promise((r) => setTimeout(r, 61_000));
    const page = await session(who);
    try {
      await take(page, s);
      error = null;
      break;
    } catch (e) {
      error = { message: message(e), url: page.url() };
      console.log(`${attempt === 1 ? "retry" : "FAIL "} ${s.name}: ${error.message}`);
      await page.context().close().catch(() => {});
      delete sessions[who];
    }
  }
  if (error) report.push({ name: s.name, ok: false, url: error.url, error: error.message });
  else {
    report.push({ name: s.name, ok: true, url: sessions[who].url(), ms: Date.now() - started });
    console.log(`ok   ${s.name}`);
  }
}
await browser.close();
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
const failed = report.filter((r) => !r.ok);
console.log(`\n${report.length - failed.length} of ${report.length} screenshots taken.`);
if (failed.length) console.log(failed.map((f) => `- ${f.name}: ${f.error}`).join("\n"));

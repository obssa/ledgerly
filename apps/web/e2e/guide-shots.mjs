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

const report = [];
for (const s of shots) {
  const page = await session(s.who ?? "owner");
  const started = Date.now();
  try {
    await page.goto(base + s.path, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await settle(page);
    for (const step of s.steps ?? []) {
      if (step.click) await page.locator(step.click).first().click();
      else if (step.hover) await page.locator(step.hover).first().hover();
      else if (step.fill) await page.locator(step.fill[0]).first().fill(step.fill[1]);
      else if (step.press) await page.keyboard.press(step.press);
      else if (step.wait) await page.waitForTimeout(step.wait);
      await settle(page);
    }
    // The pointer away from anything it would highlight, unless a step pointed at something on purpose.
    if (!(s.steps ?? []).some((x) => x.hover)) await page.mouse.move(viewport.width - 2, viewport.height - 2);
    // The demo's "Demo · signed in as Owner" badge is the demo's, not the product's: left out of the guide.
    await page.evaluate(() => document.querySelectorAll('p[role="status"]').forEach((p) => { if (p.textContent?.trim().startsWith("Demo ·")) p.remove(); }));
    const file = join(out, "shots", `${s.name}.png`);
    if (s.clip) await page.locator(s.clip).first().screenshot({ path: file, animations: "disabled" });
    else await page.screenshot({ path: file, fullPage: Boolean(s.full), animations: "disabled" });
    report.push({ name: s.name, ok: true, url: page.url(), ms: Date.now() - started });
    console.log(`ok   ${s.name}`);
  } catch (e) {
    report.push({ name: s.name, ok: false, url: page.url(), error: String(e.message ?? e).split("\n")[0] });
    console.log(`FAIL ${s.name}: ${String(e.message ?? e).split("\n")[0]}`);
  }
}
await browser.close();
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
const failed = report.filter((r) => !r.ok);
console.log(`\n${report.length - failed.length} of ${report.length} screenshots taken.`);
if (failed.length) console.log(failed.map((f) => `- ${f.name}: ${f.error}`).join("\n"));

// Every guided tour, played as a person would (CI job "walkthrough", step "Every tour"): the demo company's books,
// signed in as its owner, each tour of src/content/assist/tours from its first step to its last, at a laptop's width
// (1366×768) and a phone's (390×844). It fails when a tour has gone stale: a field or button a step points at is no
// longer on the page, the ring is not round it, the bubble is off the screen or lies over what it points at, the tour
// does not go on by itself where it says it will, or the bubble breaks an accessibility rule (WCAG 2.2 A and AA).
//
// It saves nothing: like a tour, it only looks. The two things it does are what a tour waits for a person to do:
// choose in a list, and press a button that shows more of the page. A button that could save anything is refused.
//
//   BASE    the web app, e.g. http://localhost:3000
//   OUT     where the report and screenshots go (default ./walkthrough)
//   ONLY    a part of a tour's name to keep (e.g. "invoice"), for a quicker run
//   SHOTS   all: a screenshot of every step (default: of the first field and the last)
//   STRICT  1: exit 1 when a tour fails
//
// A step marked optional is left out when its field is not on the page, as the player leaves it out. The report
// names every step left out: one that is left out although the demo company has the field has gone stale too.
//
// The tours are TypeScript that is only data. A Node that reads TypeScript (22.18 or later) loads them as they are;
// for an older one their two marks of type are taken off first.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import * as axeModule from "@axe-core/playwright";

const AxeBuilder = axeModule.AxeBuilder ?? axeModule.default?.default ?? axeModule.default;

const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "walkthrough";
const only = process.env.ONLY ?? "";
const strict = process.env.STRICT === "1";
const everyShot = process.env.SHOTS === "all";
mkdirSync(join(out, "shots"), { recursive: true });

async function load(file) {
  try {
    return await import(pathToFileURL(file).href);
  } catch {
    const js = readFileSync(file, "utf8").replace(/^import type .*$/gm, "").replace(/^(export const \w+): Tour\b/gm, "$1");
    return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
  }
}

const dir = fileURLToPath(new URL("../src/content/assist/tours/", import.meta.url));
const tours = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "index.ts").sort()) {
  const loaded = await load(join(dir, file));
  tours.push(...Object.values(loaded).filter((v) => v && typeof v === "object" && Array.isArray(v.steps)));
}
if (tours.length === 0) throw new Error(`no tours found in ${dir}`);

const failures = [];
const lines = [];

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(400);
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

/** Where the tour stands once it has stopped moving: the step shown, and whether what it points at is there. */
async function standing(page, id) {
  const bubble = page.locator(`[data-tour="${id}"] >> visible=true`).first();
  let last = "";
  let since = Date.now();
  const until = Date.now() + 25_000;
  while (Date.now() < until) {
    const now = await bubble.evaluate((el) => `${el.getAttribute("data-tour-step")}|${el.getAttribute("data-tour-standing")}`).catch(() => "gone|gone");
    if (now !== last) {
      last = now;
      since = Date.now();
    }
    const [, how] = now.split("|");
    // "looking" turns to "found" or "late" by itself; the others are where it rests.
    if (how !== "looking" && how !== "gone" && Date.now() - since >= 700) break;
    if (how === "gone" && Date.now() - since >= 6000) break;
    await page.waitForTimeout(150);
  }
  const [index, how] = last.split("|");
  return { index: index === "gone" ? -1 : Number(index), how };
}

/** The first match on the screen, as the player takes it, with what the test needs to know of it. */
const seen = (page, selector) => page.evaluate((sel) => {
  for (const el of document.querySelectorAll(sel)) {
    if (el.getClientRects().length === 0 || el.closest("[hidden], [inert]") || getComputedStyle(el).visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    el.setAttribute("data-tour-test", "");
    return {
      box: { x: r.left, y: r.top, width: r.width, height: r.height },
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute("type") ?? "",
      name: el.getAttribute("name") ?? "",
      method: (el.closest("form")?.getAttribute("method") ?? "get").toLowerCase(),
      action: el.closest("form")?.hasAttribute("action") ?? false,
      choices: el.tagName === "SELECT" ? [...el.options].map((o) => o.value).filter((v) => v && !v.startsWith("__")) : [],
    };
  }
  return null;
}, selector);

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * Plays one tour once. `pick` is which choice to make in a list (0: the first), and `shown` is filled with the steps
 * that were shown. Returns null when it went through, `{ none }` when the list has no such choice, else what was wrong.
 */
async function play(page, tour, width, pick, shown) {
  const viewport = page.viewportSize();
  shown.length = 0;
  await page.goto(`${base}${tour.start}${tour.start.includes("?") ? "&" : "?"}tour=${tour.id}`, { waitUntil: "domcontentloaded" });
  await settle(page);
  let before = -1;
  for (let turns = 0; turns < tour.steps.length * 2 + 4; turns++) {
    const { index, how } = await standing(page, tour.id);
    if (index < 0) return { what: before < 0 ? "the tour did not start" : `the tour vanished after step ${before + 1}` };
    if (index === before) return { what: `step ${index + 1} (${tour.steps[index].title}): the tour did not go on` };
    const step = tour.steps[index];
    const at = `step ${index + 1} (${step.title})`;
    shown.push(index);
    if (how !== "found") return { what: `${at}: ${step.target} is not on the page (${how})` };

    const bubble = await page.locator(`[data-tour="${tour.id}"] >> visible=true`).first().boundingBox();
    if (!bubble) return { what: `${at}: no bubble` };
    if (bubble.x < -1 || bubble.y < -1 || bubble.x + bubble.width > viewport.width + 1 || bubble.y + bubble.height > viewport.height + 1) {
      return { what: `${at}: the bubble is off the screen (${Math.round(bubble.x)}, ${Math.round(bubble.y)}, ${Math.round(bubble.width)}×${Math.round(bubble.height)})` };
    }
    let target = null;
    if (step.target) {
      await page.waitForTimeout(450);   // the page moving the thing into view, and the ring following it
      target = await seen(page, step.target);
      if (!target) return { what: `${at}: ${step.target} went away` };
      if (target.box.y + target.box.height < 40 || target.box.y > viewport.height - 20) {
        return { what: `${at}: ${step.target} was not brought into the window (it is at ${Math.round(target.box.y)})` };
      }
      const ring = await page.locator("[data-tour-ring] >> visible=true").first().boundingBox().catch(() => null);
      if (!ring) return { what: `${at}: no ring round ${step.target}` };
      const off = Math.max(
        // Of something that reaches under the bar at the top of the window, only the part below the bar is ringed.
        ring.y > target.box.y && ring.y < 220 ? 0 : Math.abs(ring.y + 5 - target.box.y),
        Math.abs(ring.x + 5 - target.box.x),
        Math.abs(ring.x + ring.width - 5 - (target.box.x + target.box.width)),
        Math.abs(ring.y + ring.height - 5 - (target.box.y + target.box.height)),
      );
      if (off > 12) return { what: `${at}: the ring is ${Math.round(off)}px off ${step.target}` };
      // Something small must stay readable beside its bubble; a table that fills the window may have the bubble in its corner.
      const small = target.box.height < viewport.height * 0.4;
      if (small && overlap(bubble, target.box) > 0.2 * target.box.width * target.box.height) return { what: `${at}: the bubble lies over ${step.target}` };
    }

    if (index === 0) {
      if (!(await page.evaluate(() => document.activeElement?.hasAttribute("data-tour-next")))) {
        return { what: `${at}: the cursor is not on Next, so Enter does not walk through the tour` };
      }
      const results = await new AxeBuilder({ page }).include("[data-tour-layer]").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      if (bad.length > 0) return { what: `${at}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes[0]?.target?.join(" ") ?? ""})`).join("; ")}` };
    }
    if (everyShot || index === 1 || index === tour.steps.length - 2) await page.screenshot({ path: join(out, "shots", `tour-${tour.id}-${width}-${index + 1}.png`) });

    before = index;
    if (index === tour.steps.length - 1) {
      await page.locator("[data-tour-next] >> visible=true").first().click();
      await page.waitForTimeout(500);
      if (await page.locator(`[data-tour="${tour.id}"]`).count() > 0) return { what: "Done did not end the tour" };
      return null;
    }
    if (step.needs === "choice") {
      if (!target || target.tag !== "select") return { what: `${at}: a choice is asked for, and ${step.target} is not a list` };
      if (target.choices.length <= pick) return pick ? { none: true } : { what: `${at}: nothing to choose in ${step.target}` };
      await page.locator("[data-tour-test]").first().selectOption(target.choices[pick]);
    } else if (step.needs === "press") {
      // Only a button that shows more of the page: one of a form that only asks (GET, to the page itself), never one that saves.
      const safe = target && target.tag === "button" && target.name !== "intent" && (target.type === "button" || (target.method === "get" && !target.action));
      if (!safe) return { what: `${at}: ${step.target} is not a button a tour may wait for (it could save something)` };
      await page.locator("[data-tour-test]").first().click();
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      await settle(page);
    } else {
      await page.locator("[data-tour-next] >> visible=true").first().click();
    }
    await page.evaluate(() => document.querySelectorAll("[data-tour-test]").forEach((el) => el.removeAttribute("data-tour-test"))).catch(() => {});
  }
  return { what: "the tour went round in circles" };
}

const browser = await chromium.launch();
for (const [width, viewport] of [[1366, { width: 1366, height: 768 }], [390, { width: 390, height: 844 }]]) {
  const { context, page } = await signedInAs(browser, "owner", viewport);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message ?? e)));
  for (const tour of tours.filter((t) => !only || t.id.includes(only))) {
    errors.length = 0;
    let result = null;
    const shown = [];
    // Where a tour waits for a choice in a list, what follows depends on who is chosen (a supplier who is owed nothing
    // has no bills to pay): on the laptop it is played with each of the first three, and each has to go through.
    const picks = width === 1366 && tour.steps.some((s) => s.needs === "choice") ? 3 : 1;
    for (let pick = 0; pick < picks && !result; pick++) {
      const now = [];
      result = await play(page, tour, width, pick, now).catch((e) => ({ what: `the test itself failed: ${String(e.message ?? e).split("\n")[0]}` }));
      if (result?.none) {
        result = null;
        break;
      }
      if (result && pick) result.what = `choice ${pick + 1}: ${result.what}`;
      for (const i of now) if (!shown.includes(i)) shown.push(i);
    }
    if (!result && errors.length > 0) result = { what: `page error: ${errors[0]}` };
    if (result) {
      failures.push({ tour: tour.id, width, what: result.what });
      await page.screenshot({ path: join(out, "shots", `tour-${tour.id}-${width}-failed.png`) }).catch(() => {});
      await page.evaluate(() => window.sessionStorage.removeItem("eb-tour")).catch(() => {});
    }
    const leftOut = result ? [] : tour.steps.filter((_, i) => !shown.includes(i)).map((s) => s.title);
    lines.push(`| ${tour.id} | ${width} | ${shown.length} of ${tour.steps.length} | ${leftOut.join(", ")} | ${result ? `**failed**: ${result.what.replaceAll("|", "\\|")}` : "ok"} |`);
    console.log(`${result ? "FAILED" : "ok    "} ${tour.id} at ${width}${result ? `: ${result.what}` : ""}${leftOut.length ? ` (left out: ${leftOut.join(", ")})` : ""}`);
  }
  await context.close();
}
await browser.close();

const report = ["## Every tour", "", `${tours.length} tours, each played at 1366 and 390 wide. ${failures.length === 0 ? "All went through." : `${failures.length} failed.`}`, "",
  "| Tour | Width | Steps shown | Left out (optional, not on the page) | Result |", "|---|---|---|---|---|", ...lines, ""].join("\n");
writeFileSync(join(out, "tours.md"), report);
writeFileSync(join(out, "tours.json"), JSON.stringify({ tours: tours.length, failures }, null, 1));
if (strict && failures.length > 0) process.exit(1);

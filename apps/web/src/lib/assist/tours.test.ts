import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TOURS, tourById, tourForSection, toursOnPage } from "@/content/assist/tours";
import { pageForSection, sectionById } from "./knowledge";
import { bubbleAt, faults, nextStep, onPage, pageOf, pathOfStart, startHolds, stepFor, type Tour } from "./tours";

/**
 * Every page of the app that has an address of its own (no [part] in it): "/invoices/new". With `records`, the pages
 * of one record too, the record written as a tour writes it: "/invoices/*".
 */
function appPages(records = false): Set<string> {
  const out = new Set<string>();
  const walk = (dir: string, route: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === "page.tsx" && (records || !route.includes("["))) out.add(route.replace(/\[[^\]]+\]/g, "*") || "/");
    }
  };
  walk("src/app/(app)", "");
  return out;
}

/** Everything under src/app and src/components, as text: where a `data-assist` name is drawn. */
function drawn(): string {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (entry.name.endsWith(".tsx")) out.push(readFileSync(join(dir, entry.name), "utf8"));
    }
  };
  walk("src/app");
  walk("src/components");
  return out.join("\n");
}

/** The permissions a role can be given, as the API lists them (apps/api/config/permissions.php, 'grantable'). */
function grantable(): Set<string> {
  const php = readFileSync("../api/config/permissions.php", "utf8");
  const block = php.slice(php.indexOf("'grantable' => ["));
  return new Set([...block.slice(0, block.indexOf("\n    ],")).matchAll(/^\s+'([a-z_.]+)' =>/gm)].map((m) => m[1]));
}

/** What only owners and admins hold and a tour may still be about, as the API tells the web (AssistantSetting::ADMIN_ONLY). */
function adminOnly(): Set<string> {
  const php = readFileSync("../api/app/Domain/Assist/AssistantSetting.php", "utf8");
  const list = /ADMIN_ONLY = \[([^\]]*)\]/.exec(php)?.[1] ?? "";
  return new Set([...list.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]));
}

const tour = (steps: Tour["steps"]): Tour => ({ id: "t", title: "T", start: "/t", section: "a/b#c", may: "x.y", steps });
const plain = { title: "A field", text: "What the field is for, in a sentence." };

describe("the guided tours as written", () => {
  it("are whole: nothing a tour needs is missing", () => {
    expect(TOURS.flatMap(faults)).toEqual([]);
  });

  it("are all listed, each under a name of its own", () => {
    const files = readdirSync("src/content/assist/tours").filter((f) => f !== "index.ts");
    expect(TOURS.length).toBe(files.length);
    expect(new Set(TOURS.map((t) => t.id)).size).toBe(TOURS.length);
    expect(new Set(TOURS.map((t) => t.title)).size).toBe(TOURS.length);
    expect(new Set(TOURS.map((t) => t.section)).size).toBe(TOURS.length);
    for (const t of TOURS) expect(files, t.id).toContain(`${t.id}.ts`);
    for (const t of TOURS) expect(tourById(t.id)).toBe(t);
    expect(tourById("no-such-tour")).toBeNull();
  });

  it("start on a page of the app", () => {
    const pages = appPages();
    expect(pages.size).toBeGreaterThan(100);
    for (const t of TOURS) expect(pages.has(pathOfStart(t.start)), `${t.id} starts on ${t.start}`).toBe(true);
    expect(pathOfStart("/banking?tab=transfer#top")).toBe("/banking");
  });

  it("go on only to pages the app has", () => {
    const pages = appPages(true);
    const named = TOURS.flatMap((t) => t.steps.filter((s) => s.on).map((s) => ({ tour: t.id, on: s.on! })));
    expect(named.length).toBeGreaterThan(5);
    for (const { tour: id, on } of named) expect(pages.has(on), `${id} goes on to ${on}`).toBe(true);
  });

  it("belong to a piece of the guide that says how the task is done, and that leads to a page of the app", () => {
    for (const t of TOURS) {
      const piece = sectionById(t.section);
      expect(piece, `${t.id}: ${t.section} is not a piece of the guide`).not.toBeNull();
      expect(piece!.depth, `${t.id}: ${t.section}`).toBe(2);
      // What is done on one record's page has no page of its own to be taken to: there the tour is the way in.
      const onARecord = t.steps.some((s) => s.on?.includes("*"));
      if (!onARecord) expect(pageForSection(piece!), `${t.id}: ${t.section}`).not.toBeNull();
    }
  });

  it("ask for a permission a role can hold, or one of those owners and admins keep", () => {
    const can = grantable();
    const kept = adminOnly();
    expect(can.size).toBeGreaterThan(40);
    expect([...kept].sort()).toEqual(["company.manage", "users.manage"]);
    for (const name of kept) expect(can.has(name), `${name} is not one a role can be given`).toBe(false);
    for (const t of TOURS) expect(can.has(t.may) || kept.has(t.may), `${t.id} asks for ${t.may}`).toBe(true);
  });

  it("point only at data-assist names that a page draws", () => {
    const source = drawn();
    const names = new Set(TOURS.flatMap((t) => t.steps).flatMap((s) => [...(s.target ?? "").matchAll(/\[data-assist="([a-z-]+)"\]/g)].map((m) => m[1])));
    expect(names.size).toBeGreaterThan(5);
    for (const name of names) {
      // A pop-up's button and a menu's are named from what they open: a pop-up of that name, a menu of that label.
      const popup = /^open-(.+)$/.exec(name)?.[1];
      const menu = /^menu-(.+)$/.exec(name)?.[1];
      const there = popup ? new RegExp(`<ActionDialog[^>]*\\bname="${popup}"`).test(source) && new RegExp(`name[:=] ?"${popup}"`).test(source)
        : menu ? source.includes(`assist="menu-${menu}"`) || new RegExp(`\\bmenu\\("${menu}"`, "i").test(source)
        // A toolbar's panel is handed its name, and its button's (components/report/BarPanel).
        : source.includes(`data-assist="${name}"`) || source.includes(` assist="${name}"`) || source.includes(` summaryAssist="${name}"`);
      expect(there, `data-assist="${name}" is drawn nowhere`).toBe(true);
    }
    expect(source).toContain("data-assist={`open-${name}`}");
    expect(source).toContain("assist={`menu-${");
  });

  it("never wait for a button that saves, approves, sends or deletes", () => {
    for (const t of TOURS) {
      // A button that shows more of the page, a menu's button, or one that opens a pop-up window: named so where drawn.
      for (const s of t.steps.filter((x) => x.needs === "press")) {
        expect(s.target, `${t.id}: ${s.title}`).toMatch(/^\[data-assist="(show|menu|open)-[a-z-]+"\](, \[data-assist="(show|menu|open)-[a-z-]+"\])*$/);
      }
    }
  });

  it("say things once and in plain words", () => {
    for (const t of TOURS) {
      expect(t.steps[0].title, t.id).toBe(t.title);
      for (const s of t.steps) {
        expect(s.text, `${t.id}: ${s.title}`).not.toMatch(/\s{2,}|—|click here/i);
        expect(s.text.trim(), `${t.id}: ${s.title}`).toBe(s.text);
        expect(/[.?!]$/.test(s.text), `${t.id}: ${s.title} ends its sentence`).toBe(true);
      }
    }
  });
});

describe("who is offered a tour", () => {
  it("is offered the tours their role can do, and no others", () => {
    expect(toursOnPage("/invoices/new", [])).toEqual([]);
    expect(toursOnPage("/invoices/new", ["bills.create", "reports.view"])).toEqual([]);
    expect(toursOnPage("/invoices/new", ["invoices.create"]).map((t) => t.id)).toEqual(["new-invoice"]);
    // A list has the tours that begin on it, and a record's page those that go on to it.
    expect(toursOnPage("/invoices", ["*"]).map((t) => t.id)).toEqual(["credit-note", "recurring-invoice"]);
    expect(toursOnPage("/invoices/0198a7c2-5d1e-7b3a-9f10-2c4e6a8b0d12", ["invoices.create"]).map((t) => t.id)).toEqual(["credit-note", "recurring-invoice"]);
    expect(toursOnPage("/invoices/0198a7c2-5d1e-7b3a-9f10-2c4e6a8b0d12", ["payments.pay"]).map((t) => t.id)).toEqual(["customer-refund"]);
    expect(toursOnPage("/audit", ["*"])).toEqual([]);
    expect(tourForSection("sales/invoices#create-an-invoice", ["invoices.view"])).toBeNull();
    expect(tourForSection("sales/invoices#create-an-invoice", ["invoices.create"])?.id).toBe("new-invoice");
    expect(tourForSection("sales/invoices#send-an-invoice", ["*"])).toBeNull();
    // The demonstration has no roles to ask: everything is offered.
    for (const t of TOURS) expect(tourForSection(t.section, ["*"])).toBe(t);
  });
});

describe("what a tour is checked for", () => {
  const whole = tour([plain, { ...plain, target: "#a" }, plain]);

  it("passes a tour that is whole", () => {
    expect(faults(whole)).toEqual([]);
  });

  it("says what a tour lacks", () => {
    const said = (t: Tour) => faults(t).join("\n");
    expect(said({ ...whole, id: "New Invoice" })).toContain("lower-case");
    expect(said({ ...whole, start: "invoices/new" })).toContain("a page of the app");
    expect(said(tour([plain, plain]))).toContain("at least three steps");
    expect(said(tour([{ ...plain, optional: true }, plain, plain]))).toContain("always shown");
    expect(said(tour([plain, plain, { ...plain, target: "#a" }]))).toContain("closing word");
    expect(said(tour([plain, { ...plain, title: "" }, plain]))).toContain("a title");
    expect(said(tour([plain, { ...plain, title: "x".repeat(41) }, plain]))).toContain("a title");
    expect(said(tour([plain, { ...plain, text: "Too short." }, plain]))).toContain("a text");
    expect(said(tour([plain, { ...plain, text: "x".repeat(321) }, plain]))).toContain("a text");
    expect(said(tour([plain, { ...plain, needs: "choice" }, plain]))).toContain("it points at it");
    expect(said(tour([plain, { ...plain, target: "#a", needs: "choice", optional: true }, plain]))).toContain("always on the page");
    expect(said(tour([plain, { ...plain, target: "button[name=\"intent\"]", needs: "press" }, plain]))).toContain("data-assist");
    expect(faults(tour([plain, { ...plain, target: "[data-assist=\"show-open\"]", needs: "press" }, plain]))).toEqual([]);
    expect(faults(tour([plain, { ...plain, target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", needs: "press", unless: "#a" }, plain]))).toEqual([]);
  });

  it("says what a tour that goes on to another page lacks", () => {
    const said = (t: Tour) => faults(t).join("\n");
    const list = { ...plain, target: "#list", needs: "open" as const };
    expect(faults(tour([plain, list, { ...plain, target: "#a", on: "/t/*" }, plain]))).toEqual([]);
    expect(said(tour([{ ...plain, on: "/t/*" }, plain, plain]))).toContain("the first step is on the page the tour starts on");
    expect(said(tour([plain, list, { ...plain, target: "#a", on: "t/*" }, plain]))).toContain("a path of the app");
    expect(said(tour([plain, list, { ...plain, target: "#a", on: "/t//x" }, plain]))).toContain("a path of the app");
    expect(said(tour([plain, { ...plain, target: "#a" }, { ...plain, target: "#b", on: "/t/*" }, plain]))).toContain("says what to open");
    expect(said(tour([plain, list, { ...plain, target: "#a" }, plain]))).toContain("the page the next step is on");
    expect(said(tour([plain, list, { ...plain, target: "#a", on: "/t" }, plain]))).toContain("another page than its own");
    expect(said(tour([plain, { ...plain, target: "#a", unless: "#b" }, plain]))).toContain("only a menu");
    expect(said(tour([plain, { ...plain, target: "[data-assist=\"menu-more\"]", needs: "press", unless: " " }, plain]))).toContain("only a menu");
  });
});

describe("the page a step is on", () => {
  const steps = tour([plain, { ...plain, target: "#list", needs: "open" }, { ...plain, target: "#more", on: "/t/*", needs: "open" },
    { ...plain, target: "#date", on: "/t/*/credit-note" }, { ...plain, target: "#save" }, plain]);

  it("is the one last named, and the tour's first page until one is", () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => pageOf(steps, i))).toEqual(["/t", "/t", "/t/*", "/t/*/credit-note", "/t/*/credit-note", "/t/*/credit-note"]);
    expect(pageOf({ ...steps, start: "/banking?tab=new" }, 0)).toBe("/banking");
    expect(pageOf(steps, 99)).toBe("/t/*/credit-note");
  });

  it("takes a * for one record, never for a page of the app", () => {
    expect(onPage("/invoices/*", "/invoices/0198a7c2-5d1e-7b3a-9f10-2c4e6a8b0d12")).toBe(true);
    expect(onPage("/invoices/*", "/invoices/42")).toBe(true);
    expect(onPage("/invoices/*", "/invoices/new")).toBe(false);
    expect(onPage("/invoices/*", "/invoices/recurring")).toBe(false);
    expect(onPage("/invoices/*", "/invoices")).toBe(false);
    expect(onPage("/invoices/*", "/invoices/42/credit-note")).toBe(false);
    expect(onPage("/invoices/*/credit-note", "/invoices/42/credit-note")).toBe(true);
    expect(onPage("/invoices/*/credit-note", "/invoices/42/edit")).toBe(false);
    expect(onPage("/banking/*/statement", "/banking/7f/statement/")).toBe(true);
    expect(onPage("/invoices", "/invoices")).toBe(true);
    expect(onPage("/invoices", "/bills")).toBe(false);
    expect(onPage("/", "/")).toBe(true);
    expect(onPage("/", "/invoices")).toBe(false);
    expect(onPage("/invoices", "/")).toBe(false);
  });

  it("finds where a tour begins on the page a person is on", () => {
    expect(stepFor(steps, "/t")).toBe(0);
    expect(stepFor(steps, "/t/42")).toBe(2);
    expect(stepFor(steps, "/t/42/credit-note")).toBe(3);
    expect(stepFor(steps, "/elsewhere")).toBe(-1);
    expect(stepFor(steps, "/t/new")).toBe(-1);
  });

  it("knows the tab a tour starts on", () => {
    expect(startHolds("/banking?tab=new", "?tab=new")).toBe(true);
    expect(startHolds("/banking?tab=new", "tab=new&kind=cash")).toBe(true);
    expect(startHolds("/banking?tab=new", "")).toBe(false);
    expect(startHolds("/banking?tab=new", "?tab=transfer")).toBe(false);
    expect(startHolds("/banking?tab=new#top", "?tab=new")).toBe(true);
    expect(startHolds("/reports", "?range=this-month")).toBe(true);
    expect(startHolds("/reports", "")).toBe(true);
  });
});

describe("going through a tour", () => {
  const steps = tour([plain, { ...plain, target: "#a" }, { ...plain, target: "#b", optional: true }, { ...plain, target: "#c", optional: true }, { ...plain, target: "#d" }, plain]);
  const none = () => false;
  const gone = (...targets: string[]) => (s: { target?: string }) => targets.includes(s.target ?? "");

  it("goes one step on and one step back", () => {
    expect(nextStep(steps, 0, 1, none)).toBe(1);
    expect(nextStep(steps, 3, -1, none)).toBe(2);
  });

  it("leaves out a step that is not on this page, either way", () => {
    expect(nextStep(steps, 1, 1, gone("#b"))).toBe(3);
    expect(nextStep(steps, 1, 1, gone("#b", "#c"))).toBe(4);
    expect(nextStep(steps, 4, -1, gone("#b", "#c"))).toBe(1);
    expect(nextStep(steps, 3, -1, gone("#b"))).toBe(1);
  });

  it("never leaves out a step that is always shown, and stays inside the tour", () => {
    expect(nextStep(steps, 3, 1, gone("#d"))).toBe(4);
    expect(nextStep(steps, 0, -1, none)).toBe(0);
    expect(nextStep(steps, 5, 1, none)).toBe(5);
    expect(nextStep(steps, 4, 1, gone("#a", "#b", "#c", "#d"))).toBe(5);
  });

  it("leaves out a menu's step when what the menu holds already stands on the page", () => {
    const menu = tour([plain, { ...plain, target: "[data-assist=\"menu-more\"]", needs: "press", unless: "#convert" }, { ...plain, target: "#convert" }, plain]);
    const onScreen = (...selectors: string[]) => (selector: string) => selectors.includes(selector);
    expect(nextStep(menu, 0, 1, none)).toBe(1);
    expect(nextStep(menu, 0, 1, none, onScreen())).toBe(1);
    expect(nextStep(menu, 0, 1, none, onScreen("#convert"))).toBe(2);
    expect(nextStep(menu, 2, -1, none, onScreen("#convert"))).toBe(0);
    expect(nextStep(menu, 2, -1, none, onScreen("#other"))).toBe(1);
  });
});

describe("where the bubble goes", () => {
  const view = { width: 1366, height: 768 };
  const bubble = { width: 340, height: 220 };
  const over = (at: { top: number; left: number }, box: { top: number; left: number; width: number; height: number }) =>
    at.left < box.left + box.width && at.left + bubble.width > box.left && at.top < box.top + box.height && at.top + bubble.height > box.top;
  const inside = (at: { top: number; left: number }, v = view, b = bubble) => at.left >= 0 && at.top >= 0 && at.left + b.width <= v.width && at.top + b.height <= v.height;

  it("sits under what it points at when there is room", () => {
    const box = { top: 120, left: 300, width: 260, height: 40 };
    expect(bubbleAt(box, bubble, view)).toEqual({ top: 174, left: 300 });
  });

  it("goes above when there is no room under", () => {
    const box = { top: 640, left: 300, width: 260, height: 40 };
    expect(bubbleAt(box, bubble, view)).toEqual({ top: 406, left: 300 });
  });

  it("goes beside something tall, on the side with room", () => {
    const left = { top: 40, left: 20, width: 500, height: 700 };
    expect(bubbleAt(left, bubble, view)).toEqual({ top: 40, left: 534 });
    const right = { top: 40, left: 846, width: 500, height: 700 };
    expect(bubbleAt(right, bubble, view)).toEqual({ top: 40, left: 492 });
  });

  it("takes the lower right corner when what it points at fills the window", () => {
    const box = { top: 10, left: 10, width: 1340, height: 750 };
    expect(bubbleAt(box, bubble, view)).toEqual({ top: 524, left: 1002 });
  });

  it("stays in the window and off what it points at, wherever that is", () => {
    for (let top = -200; top <= 900; top += 55) {
      for (let left = -100; left <= 1300; left += 85) {
        for (const [width, height] of [[40, 30], [260, 40], [600, 300], [1200, 60]]) {
          const box = { top, left, width, height };
          const at = bubbleAt(box, bubble, view);
          expect(inside(at), JSON.stringify(box)).toBe(true);
          // Something wholly in the window and small enough to leave room is never covered.
          const whollyIn = top >= 0 && left >= 0 && top + height <= view.height && left + width <= view.width;
          if (whollyIn && height <= 300) expect(over(at, box), JSON.stringify({ box, at })).toBe(false);
        }
      }
    }
  });

  it("stands in the middle for a tour's own words, and in the corner while it waits for the page", () => {
    expect(bubbleAt(null, bubble, view, { alone: true })).toEqual({ top: 136, left: 513 });
    expect(bubbleAt(null, bubble, view)).toEqual({ top: 524, left: 1002 });
  });

  it("lies along the bottom of a phone, or along the top when it would cover what it points at", () => {
    const phone = { width: 390, height: 844 };
    const small = { width: 374, height: 240 };
    expect(bubbleAt({ top: 100, left: 16, width: 358, height: 44 }, small, phone, { phone: true })).toEqual({ top: 596, left: 8 });
    expect(bubbleAt({ top: 600, left: 16, width: 358, height: 44 }, small, phone, { phone: true })).toEqual({ top: 8, left: 8 });
    expect(bubbleAt(null, small, phone, { phone: true, alone: true })).toEqual({ top: 596, left: 8 });
    for (let top = 0; top <= 800; top += 40) {
      const at = bubbleAt({ top, left: 16, width: 358, height: 44 }, small, phone, { phone: true });
      expect(inside(at, phone, small), String(top)).toBe(true);
    }
  });
});

describe("where a person is in a tour", () => {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  const fresh = async () => {
    vi.resetModules();
    return import("@/components/assist/tour");
  };

  afterEach(() => {
    kept.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is kept for the tab, so a page that loads afresh goes on from the same step", async () => {
    vi.stubGlobal("window", { sessionStorage: storage });
    const first = await fresh();
    first.startTour("new-invoice");
    first.moveTour(3);
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ id: "new-invoice", step: 3 });
    // The page loads afresh: the module starts again and reads what was kept.
    const again = await fresh();
    again.moveTour(4);
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ id: "new-invoice", step: 4 });
    again.stopTour();
    expect(kept.has("eb-tour")).toBe(false);
  });

  it("begins at a step given, or leaves the player to find the step that is on the page", async () => {
    vi.stubGlobal("window", { sessionStorage: storage });
    const store = await fresh();
    store.startTour("credit-note", 2);
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ id: "credit-note", step: 2 });
    store.startTour("credit-note", store.FROM_HERE);
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ id: "credit-note", step: -1 });
    // Kept across a page that loads afresh, until the player has found the step; anything lower is not a step at all.
    const again = await fresh();
    again.moveTour(2);
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ step: 2 });
    kept.set("eb-tour", JSON.stringify({ id: "credit-note", step: -2, at: Date.now() }));
    (await fresh()).moveTour(1);
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ step: -2 });
  });

  it("forgets a tour left standing for half an hour, and anything else kept under its name", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T09:00:00Z"));
    vi.stubGlobal("window", { sessionStorage: storage });
    (await fresh()).startTour("new-bill");
    vi.setSystemTime(new Date("2026-12-22T09:31:00Z"));
    const later = await fresh();
    later.moveTour(2);   // nothing to move: the tour is forgotten
    expect(JSON.parse(kept.get("eb-tour")!)).toMatchObject({ step: 0 });
    kept.set("eb-tour", "{\"id\":7}");
    (await fresh()).moveTour(2);
    expect(kept.get("eb-tour")).toBe("{\"id\":7}");
    kept.set("eb-tour", "not json");
    (await fresh()).moveTour(2);
    expect(kept.get("eb-tour")).toBe("not json");
  });

  it("still runs where the browser keeps nothing", async () => {
    const tourStore = await fresh();   // no window at all, as when storage is switched off
    expect(() => {
      tourStore.startTour("new-invoice");
      tourStore.moveTour(1);
      tourStore.stopTour();
    }).not.toThrow();
  });
});

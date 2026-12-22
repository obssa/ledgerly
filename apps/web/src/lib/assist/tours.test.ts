import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TOURS, tourById, tourForSection, toursOnPage } from "@/content/assist/tours";
import { pageForSection, sectionById } from "./knowledge";
import { bubbleAt, faults, nextStep, pathOfStart, type Tour } from "./tours";

/** Every page of the app that has an address of its own (no [part] in it): "/invoices/new". */
function appPages(): Set<string> {
  const out = new Set<string>();
  const walk = (dir: string, route: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === "page.tsx" && !route.includes("[")) out.add(route || "/");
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

  it("belong to a piece of the guide that says how the task is done, and that leads to a page of the app", () => {
    for (const t of TOURS) {
      const piece = sectionById(t.section);
      expect(piece, `${t.id}: ${t.section} is not a piece of the guide`).not.toBeNull();
      expect(piece!.depth, `${t.id}: ${t.section}`).toBe(2);
      expect(pageForSection(piece!), `${t.id}: ${t.section}`).not.toBeNull();
    }
  });

  it("ask for a permission a role can hold", () => {
    const can = grantable();
    expect(can.size).toBeGreaterThan(40);
    for (const t of TOURS) expect(can.has(t.may), `${t.id} asks for ${t.may}`).toBe(true);
  });

  it("point only at data-assist names that a page draws", () => {
    const source = drawn();
    const names = new Set(TOURS.flatMap((t) => t.steps).flatMap((s) => [...(s.target ?? "").matchAll(/\[data-assist="([a-z-]+)"\]/g)].map((m) => m[1])));
    expect(names.size).toBeGreaterThan(5);
    for (const name of names) expect(source.includes(`data-assist="${name}"`), `data-assist="${name}" is drawn nowhere`).toBe(true);
  });

  it("never wait for a button that saves, approves, sends or deletes", () => {
    for (const t of TOURS) {
      for (const s of t.steps.filter((x) => x.needs === "press")) {
        expect(s.target, `${t.id}: ${s.title}`).toMatch(/^\[data-assist="show-[a-z-]+"\]$/);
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
    expect(toursOnPage("/invoices", ["*"])).toEqual([]);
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

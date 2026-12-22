/**
 * Guided tours: the assistant points at the real fields and buttons of a page, one after the other, and says what
 * each is for. A tour is data (src/content/assist/tours): where it starts and its steps. The person does the typing
 * and the saving; a tour never presses anything.
 */

export interface TourStep {
  /**
   * What it points at, as a CSS selector: an id or a name the page already has, or a `data-assist` name. The first
   * match that is on the screen is taken. None: the bubble stands alone (a tour's opening and closing words).
   */
  target?: string;
  /** What the thing is called on the screen. */
  title: string;
  /** What it is for and what to do with it: a sentence or two. */
  text: string;
  /** Left out when it is not on the page: a field only some companies, roles or settings have. */
  optional?: boolean;
  /**
   * What the person does here before the rest can be shown: choose in the list, press the button, or open a page
   * (a record from a list, a link in a menu). The tour goes on by itself once they have. A button named here only
   * shows more of the page (a search form's button, a menu, a pop-up window); it never saves anything.
   */
  needs?: "choice" | "press" | "open";
  /**
   * The page this step is on, and the steps after it until one names another: "/reports/trial-balance", or the page
   * of one record as "/invoices/*" (the * stands for the record). Left out on a tour's first steps, which are on the
   * page it starts on. The step before it tells the person what to open (needs: "open").
   */
  on?: string;
  /**
   * Left out when this is already on the screen: a menu's button, when what the next step points at stands outside
   * the menu on this record (the main button of a quote that was accepted, an item of More on one that was not).
   */
  unless?: string;
}

export interface Tour {
  /** Its name in a link (?tour=new-invoice) and in the browser's memory of where the person is in it. */
  id: string;
  /** What it shows, as the task is called: "Create an invoice". */
  title: string;
  /** The page of the app it starts on. */
  start: string;
  /** The piece of the guide it belongs to ("sales/invoices#create-an-invoice"): its Show me button is offered there. */
  section: string;
  /** The permission the task needs: the tour is offered only to those whose role has it. */
  may: string;
  steps: TourStep[];
}

/** The path of a page of the app, without what follows a ? or a #. */
export const pathOfStart = (start: string): string => start.split(/[?#]/)[0];

/** The page a step is on: the one last named at or before it, else the page the tour starts on. */
export function pageOf(tour: Tour, index: number): string {
  for (let i = Math.min(index, tour.steps.length - 1); i > 0; i--) {
    const on = tour.steps[i].on;
    if (on) return on;
  }
  return pathOfStart(tour.start);
}

/** Whether a page of the app is the one a step is on. A * is one record: its id always holds a digit, a page's name never does. */
export function onPage(page: string, pathname: string): boolean {
  const want = page.split("/");
  const have = pathname.replace(/\/+$/, "").split("/");
  if (pathname === "/" || page === "/") return page === pathname;
  return want.length === have.length && want.every((part, i) => (part === "*" ? /\d/.test(have[i]) : part === have[i]));
}

/** Whether the address holds what a tour's start asks for after its ? (the tab of a page with tabs). */
export function startHolds(start: string, search: string): boolean {
  const want = new URLSearchParams(start.split("#")[0].split("?")[1] ?? "");
  const have = new URLSearchParams(search);
  return [...want].every(([key, value]) => have.get(key) === value);
}

/** The first step that is on a page of the app, for a tour begun from there; -1 when none of it is. */
export function stepFor(tour: Tour, pathname: string): number {
  return tour.steps.findIndex((_, i) => onPage(pageOf(tour, i), pathname));
}

/**
 * The step to go to from one, forward (1) or back (-1), given which optional steps are not on the page and (`there`)
 * what is on the screen, for the steps left out when something already is.
 */
export function nextStep(
  tour: Tour, from: number, direction: 1 | -1, missing: (step: TourStep) => boolean, there: (selector: string) => boolean = () => false,
): number {
  const leftOut = (step: TourStep) => (step.optional === true && missing(step)) || (step.unless !== undefined && there(step.unless));
  let i = from + direction;
  while (i > 0 && i < tour.steps.length - 1 && leftOut(tour.steps[i])) i += direction;
  return Math.max(0, Math.min(tour.steps.length - 1, i));
}

/** What is wrong with a tour as written, if anything: said by the tests, so a tour cannot be merged half made. */
export function faults(tour: Tour): string[] {
  const out: string[] = [];
  const say = (what: string) => out.push(`${tour.id}: ${what}`);
  if (!/^[a-z][a-z0-9-]*$/.test(tour.id)) say("its id is lower-case letters, digits and dashes");
  if (!tour.start.startsWith("/")) say("it starts on a page of the app");
  if (tour.steps.length < 3) say("it has at least three steps");
  const first = tour.steps[0];
  const last = tour.steps[tour.steps.length - 1];
  if (first?.optional || last?.optional) say("its first and last steps are always shown");
  if (last?.target || last?.needs) say("it ends on a closing word that points at nothing and asks for nothing");
  tour.steps.forEach((step, i) => {
    const at = `step ${i + 1} (${step.title})`;
    if (!step.title.trim() || step.title.length > 40) say(`${at}: a title of up to 40 characters`);
    if (step.text.length < 20 || step.text.length > 320) say(`${at}: a text of 20 to 320 characters`);
    if (step.needs && !step.target) say(`${at}: it asks for something, so it points at it`);
    if (step.needs && step.optional) say(`${at}: what the tour waits for is always on the page`);
    // The only buttons a tour waits for are ones that show more of the page (a search form's button, a menu, a pop-up
    // window). They are named with data-assist where they are drawn (one name, or the same thing's name on a wide
    // and on a narrow screen); the browser test (e2e/tours.mjs) refuses one that could save anything.
    if (step.needs === "press" && !/^\[data-assist="[a-z-]+"\](, \[data-assist="[a-z-]+"\])*$/.test(step.target ?? "")) {
      say(`${at}: the button it waits for is named with data-assist`);
    }
    if (step.unless !== undefined && (step.needs !== "press" || !step.unless.trim())) say(`${at}: only a menu the tour waits for is left out when what it holds is already in view`);
    if (step.on !== undefined) {
      if (i === 0) say(`${at}: the first step is on the page the tour starts on`);
      if (!/^\/[a-z0-9*/-]*$/.test(step.on) || step.on.includes("//")) say(`${at}: the page it is on is a path of the app, with * for a record`);
      if (i > 0 && tour.steps[i - 1].needs !== "open") say(`${at}: the step before one on another page says what to open (needs: "open")`);
    }
    if (step.needs === "open" && tour.steps[i + 1]?.on === undefined) say(`${at}: what it opens is the page the next step is on`);
    if (step.needs === "open" && tour.steps[i + 1]?.on !== undefined && tour.steps[i + 1].on === pageOf(tour, i)) say(`${at}: what it opens is another page than its own`);
  });
  return out;
}

export interface Rect { top: number; left: number; width: number; height: number }

/**
 * Where the bubble goes in the window, so that it sits beside what it points at and never over it: under it, else
 * above, else to its right or left, else in the window's lower right corner (a table that fills the window). With
 * nothing to point at: in the middle for a tour's own words (`alone`), in the corner while it waits for the page.
 * On a phone it lies along the bottom edge, or along the top when what it points at is in the lower half.
 */
export function bubbleAt(
  box: Rect | null, bubble: { width: number; height: number }, view: { width: number; height: number },
  { phone = false, alone = false }: { phone?: boolean; alone?: boolean } = {},
): { top: number; left: number } {
  const edge = phone ? 8 : 12;
  const gap = 14;
  const within = (value: number, most: number) => Math.round(Math.max(edge, Math.min(value, most)));
  const mostLeft = view.width - bubble.width - edge;
  const mostTop = view.height - bubble.height - edge;
  if (phone) {
    const low = box !== null && box.top + box.height / 2 > view.height / 2;
    return { left: edge, top: low ? edge : within(mostTop, mostTop) };
  }
  if (!box) {
    return alone
      ? { left: within((view.width - bubble.width) / 2, mostLeft), top: within(view.height * 0.32 - bubble.height / 2, mostTop) }
      : { left: within(mostLeft - 12, mostLeft), top: within(mostTop - 12, mostTop) };
  }
  const bottom = box.top + box.height;
  const right = box.left + box.width;
  // Kept in the window even when what it points at has been scrolled out of it, so Back, Next and Stop stay in reach.
  if (bottom + gap + bubble.height <= view.height - edge) return { top: within(bottom + gap, mostTop), left: within(box.left, mostLeft) };
  if (box.top - gap - bubble.height >= edge) return { top: within(box.top - gap - bubble.height, mostTop), left: within(box.left, mostLeft) };
  if (right + gap + bubble.width <= view.width - edge) return { left: within(right + gap, mostLeft), top: within(box.top, mostTop) };
  if (box.left - gap - bubble.width >= edge) return { left: within(box.left - gap - bubble.width, mostLeft), top: within(box.top, mostTop) };
  return { left: within(mostLeft - 12, mostLeft), top: within(mostTop - 12, mostTop) };
}

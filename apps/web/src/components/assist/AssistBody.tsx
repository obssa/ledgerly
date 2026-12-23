"use client";

import "./assist.css";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";
import { useNavSettings } from "@/components/app-shell/NavSettings";
import { answers, guideHref, pageForSection, sectionById, sectionForGuideLink, sectionForPage, sectionHtml, sectionsOfPage, START_HERE } from "@/lib/assist/knowledge";
import { leadOf, type Section } from "@/lib/assist/sections";
import { locate, pathOf, settingAllows } from "@/lib/navigation";
import { tourForSection, toursOnPage } from "@/content/assist/tours";
import { pathOfStart, startHolds, stepFor, type Tour } from "@/lib/assist/tours";
import { formOf } from "@/lib/assist/intents";
import { understand } from "@/lib/assist/parse";
import { ActionCard } from "./ActionCard";
import { OnDeviceAnswer, OnDeviceOffer, OnDeviceSwitch, SaySimpler, useReworded } from "./OnDevice";
import { backAssist, closeAssist, showAssist, useAssist } from "./store";
import { KeptNote, useKeepUnanswered } from "./Unanswered";
import { startTour } from "./tour";

/*
 * The inside of the assistant's panel (AssistHost draws its frame). Three views: help on the page open, the answers
 * to a question, and one piece of the guide. Everything shown is the user guide's own text, so it says the same as
 * the guide; the panel never changes the books, it explains and takes the person to the page where they do it.
 */

const eyebrow = "text-[11px] font-bold uppercase tracking-[0.08em] text-muted";

/** "Sales › Create and send invoices": where a piece is in the guide. */
const crumbOf = (s: Section) => (s.depth === 1 ? s.chapter : `${s.chapter} › ${s.title}`);
/** What a piece is called: its heading, or for a whole page the page's title. */
const nameOf = (s: Section) => (s.depth === 1 ? s.title : s.heading);

/** On a phone the panel fills the window: going to a page closes it, so the page is seen. */
const closeOnPhone = () => {
  if (window.matchMedia("(max-width: 639px)").matches) closeAssist();
};

export function AssistBody() {
  const { open, trail } = useAssist();
  const view = trail[trail.length - 1];
  const pathname = usePathname();
  const search = useSearchParams();
  const here = useMemo(() => sectionForPage(pathname, search), [pathname, search]);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [view]);

  return (
    <>
      <form role="search" className="flex gap-2 border-b border-line-soft px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          const question = draft.trim();
          if (question.length >= 2) showAssist({ kind: "answers", question, here: here?.page ?? null });
        }}>
        <label htmlFor="assist-ask" className="sr-only">Ask how to do something</label>
        <input ref={input} id="assist-ask" type="search" autoComplete="off" maxLength={200} value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask how to do something…" className="field h-10 min-w-0 flex-1" />
        <button type="submit" className="btn btn-primary h-10">Ask</button>
      </form>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-4">
        {trail.length > 1 && (
          <button type="button" onClick={backAssist} className="mb-3 inline-flex items-center gap-1 rounded-md py-1 pr-2 text-[13px] font-semibold text-brand hover:underline">
            <Icon name="chevron" className="size-3.5 rotate-180" /> Back
          </button>
        )}
        {view.kind === "page" && <OnThisPage here={here} />}
        {view.kind === "answers" && <Answers key={view.question} question={view.question} here={view.here ?? null} />}
        {view.kind === "section" && <Piece id={view.id} />}
      </div>
    </>
  );
}

/**
 * Show me: starts a guided tour on the real page. The panel closes so the page is seen whole, and the tour's first
 * words are shown there. The page is opened first when the person is somewhere else; on a page the tour comes to
 * later (an invoice's own page, for a tour that begins on the list) it begins with what is there.
 */
function ShowMe({ tour, label = "Show me", primary = true }: { tour: Tour; label?: string; primary?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <button type="button" data-show-me={tour.id} className={primary ? "btn btn-primary" : "btn"}
      onClick={() => {
        const here = stepFor(tour, pathname);
        startTour(tour.id, Math.max(0, here));
        closeAssist();
        // Also when the page is the right one but not its tab (New account on Banking).
        if (here < 0 || (here === 0 && !startHolds(tour.start, window.location.search))) router.push(tour.start);
      }}>
      <Icon name="play" className="size-4" /> {label}
    </button>
  );
}

/** A row that opens a piece of the guide in the panel. */
function PieceRow({ section, note }: { section: Section; note?: string }) {
  return (
    <li>
      <button type="button" onClick={() => showAssist({ kind: "section", id: section.id })}
        className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-ink hover:bg-brand-tint hover:text-brand-dark">
        <span className="min-w-0 flex-1">
          <span className="block">{nameOf(section)}</span>
          {note && <span className="block truncate text-[12px] font-normal text-muted">{note}</span>}
        </span>
        <Icon name="chevron" className="size-3.5 text-faint group-hover:text-brand" />
      </button>
    </li>
  );
}

/** Help on the page open: what it is for, and what can be done on it. */
function OnThisPage({ here }: { here: Section | null }) {
  const { may } = useAssist();
  const pathname = usePathname();
  const tours = toursOnPage(pathname, may);
  if (!here) {
    return (
      <section aria-labelledby="assist-title">
        <p className={eyebrow}>Start here</p>
        <h3 id="assist-title" className="mt-1 text-[17px] font-bold leading-snug">What would you like to do?</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">Type a question above, in your own words, or pick one of these.</p>
        <ul className="mt-3 space-y-0.5">
          {START_HERE.map((id) => sectionById(id)).filter((s): s is Section => s !== null).map((s) => <PieceRow key={s.id} section={s} note={crumbOf(s)} />)}
        </ul>
      </section>
    );
  }
  const others = sectionsOfPage(here.page).filter((s) => s.id !== here.id);
  const lead = here.depth === 1 ? here.heading : leadOf(here, 260);
  return (
    <section aria-labelledby="assist-title">
      <p className={eyebrow}>On this page</p>
      <h3 id="assist-title" className="mt-1 text-[17px] font-bold leading-snug">{nameOf(here)}</h3>
      <p className="mt-0.5 text-[12.5px] text-muted">{crumbOf(here)}</p>
      {lead && <p className="mt-2.5 text-sm leading-relaxed">{lead}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {tours.map((tour) => <ShowMe key={tour.id} tour={tour} label={tours.length > 1 ? `Show me: ${tour.title}` : "Show me"} />)}
        <button type="button" onClick={() => showAssist({ kind: "section", id: here.id })} className={tours.length > 0 ? "btn" : "btn btn-primary"}>
          Read how it works
        </button>
      </div>
      {tours.length > 0 && (
        <p className="mt-2 text-[12.5px] leading-relaxed text-muted">Show me points at each field on this page in turn and says what it is for. You do the typing; it saves nothing.</p>
      )}
      {others.length > 0 && (
        <>
          <h4 className={`mt-6 ${eyebrow}`}>More on {here.title}</h4>
          <ul className="mt-1.5 space-y-0.5">{others.map((s) => <PieceRow key={s.id} section={s} />)}</ul>
        </>
      )}
      <p className="mt-6 border-t border-line-soft pt-3 text-[13px] text-muted">
        Not what you need? Type your question above, or open the <Link href="/guide" target="_blank" className="font-semibold text-brand">user guide</Link>.
      </p>
      <OnDeviceOffer />
      <OnDeviceSwitch />
    </section>
  );
}

/**
 * The answers to a question: what the assistant can do for it, when it is something to do (a form to open filled in,
 * a report, a list, a document), then the best piece of the guide, with up to two more to choose from.
 */
function Answers({ question, here }: { question: string; here: string | null }) {
  const { day } = useAssist();
  const understood = useMemo(() => (day ? understand(question, day) : null), [question, day]);
  // Asked to be walked through something: the guide's answer on it, with its Show me. Asked for a new record: the
  // guide's section on that form, not whatever else the names and figures typed happen to match.
  const asked = understood?.kind === "tour" ? understood.about : understood?.kind === "create" ? `create ${formOf(understood.form).label}` : question;
  const found = useMemo(() => answers(asked, { limit: 3, here }), [asked, here]);
  const [at, setAt] = useState(0);
  // Not understood, and the guide has nothing close: the AI in the browser, where the person has it on, rewords what
  // was typed. Its words go through the same reader and search as anything typed, and are used only when they pass.
  const unsure = found.length === 0 || !found[0].sure;
  const reworded = useReworded(question, day, understood?.kind === "guide" && unsure);
  const better = useMemo(() => (reworded && unsure ? answers(reworded.request, { limit: 3, here }) : null), [reworded, unsure, here]);
  const hits = better && better.length > 0 && better[0].sure ? better : found;
  const doing = understood && understood.kind !== "guide" && understood.kind !== "tour" ? understood
    : reworded && reworded.understood.kind !== "guide" ? reworded.understood : null;
  // A how-to question the guide has no good answer for: kept for the guide, when the company keeps them (166).
  const missed = understood?.kind === "guide" && !doing && (hits.length === 0 || !hits[0].sure);
  useKeepUnanswered(question, missed);
  const action = doing && day ? (
    <>
      {doing !== understood && reworded && <p className="mb-1.5 text-[12px] text-muted">Read with the AI in this browser as “{reworded.request}”. Check it before you go on.</p>}
      <ActionCard understood={doing} day={day} />
    </>
  ) : null;
  if (hits.length === 0 && action) {
    return (
      <section aria-labelledby="assist-title">
        <p className={eyebrow}>You asked</p>
        <h3 id="assist-title" className="mb-3 mt-1 text-[15px] font-bold leading-snug">“{question}”</h3>
        {action}
      </section>
    );
  }
  if (hits.length === 0) {
    return (
      <section aria-labelledby="assist-title">
        <p className={eyebrow}>You asked</p>
        <h3 id="assist-title" className="mt-1 text-[15px] font-bold leading-snug">“{question}”</h3>
        <p role="status" className="mt-3 rounded-lg bg-canvas px-3 py-2.5 text-sm leading-relaxed">
          The guide has nothing on this. Try other words, or fewer: “record a payment”, “VAT return”, “add a user”.
        </p>
        <OnDeviceOffer />
        <KeptNote />
        <p className="mt-3 text-[13px] text-muted">
          Still stuck? See <Link href="/help" onClick={closeOnPhone} className="font-semibold text-brand">Help and support</Link>.
        </p>
      </section>
    );
  }
  const chosen = hits[Math.min(at, hits.length - 1)];
  return (
    <section aria-labelledby="assist-title">
      <p className={eyebrow}>You asked</p>
      <h3 id="assist-title" className="mt-1 text-[15px] font-bold leading-snug">“{question}”</h3>
      {action && <div className="mt-3">{action}</div>}
      {action && <p className={`mb-1 ${eyebrow}`}>From the guide</p>}
      {!action && !hits[0].sure && (
        <p role="status" className="mt-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px] leading-relaxed text-warn">
          Nothing in the guide matches this closely. These are the nearest.
        </p>
      )}
      {missed && hits.length > 0 && <KeptNote />}
      <ol aria-label="Answers" className="mt-3 space-y-1.5">
        {hits.map((hit, i) => (
          <li key={hit.section.id}>
            <button type="button" aria-pressed={i === at} onClick={() => setAt(i)}
              className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left ${i === at ? "border-brand bg-brand-tint" : "border-line bg-surface hover:border-[#c5cec9]"}`}>
              <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${i === at ? "bg-brand text-white" : "bg-canvas text-muted"}`}>{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">{nameOf(hit.section)}</span>
                <span className="block truncate text-[12px] text-muted">{crumbOf(hit.section)}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {!action && <OnDeviceAnswer question={question} sections={hits.map((h) => h.section)} />}
      <div className="mt-5 border-t border-line-soft pt-4">
        <h4 className="text-[17px] font-bold leading-snug">{nameOf(chosen.section)}</h4>
        <PieceBody section={chosen.section} />
      </div>
    </section>
  );
}

/** One piece of the guide. */
function Piece({ id }: { id: string }) {
  const section = sectionById(id);
  if (!section) return <p role="status" className="text-sm text-muted">That part of the guide is no longer there.</p>;
  return (
    <section aria-labelledby="assist-title">
      <p className={eyebrow}>{crumbOf(section)}</p>
      <h3 id="assist-title" className="mt-1 text-[17px] font-bold leading-snug">{nameOf(section)}</h3>
      <PieceBody section={section} />
    </section>
  );
}

/** A piece's text as the guide shows it, with the way to the page where it is done. */
function PieceBody({ section }: { section: Section }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const nav = useNavSettings();
  const { may } = useAssist();
  const html = useMemo(() => sectionHtml(section), [section]);

  // The page where this is done: not offered when the company's settings leave it out of the menu, or when it is open.
  const place = useMemo(() => pageForSection(section), [section]);
  const item = place ? locate(pathOf(place))?.item : null;
  const offered = place !== null && (!item || settingAllows(item, nav));
  const onIt = place !== null && pathOf(place) === pathname
    && [...new URLSearchParams(place.split("?")[1] ?? "")].every(([k, v]) => search.get(k) === v);
  // A guided tour of it, for a person whose role can do it, on a page the company's settings keep in the menu.
  const found = tourForSection(section.depth === 3 ? `${section.page}#${section.parent}` : section.id, may);
  const tourItem = found ? locate(pathOfStart(found.start))?.item : null;
  const tour = found && (!tourItem || settingAllows(tourItem, nav)) ? found : null;

  // Links in the text: into the guide → that piece, here in the panel; to a page of the app → that page; others as written.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as HTMLElement).closest("a");
    const href = link?.getAttribute("href");
    if (!link || !href || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (href.startsWith("#") || href.startsWith("/guide/")) {
      e.preventDefault();
      const target = href.startsWith("#") ? sectionById(`${section.page}${href}`) : sectionForGuideLink(href);
      if (target) showAssist({ kind: "section", id: target.id });
      else window.open(href.startsWith("#") ? `/guide/${section.page}${href}` : href, "_blank", "noopener");
    } else if (href.startsWith("/")) {
      e.preventDefault();
      closeOnPhone();
      router.push(href);
    }
  };

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {tour && <ShowMe tour={tour} />}
        {offered && !onIt && place && (
          <Link href={place} onClick={closeOnPhone} className={`btn no-underline ${tour ? "" : "btn-primary"}`} aria-label={`Take me there: ${item?.label ?? "the page for this"}`}>
            Take me there <Icon name="arrowRight" className="size-4" />
          </Link>
        )}
        {onIt && <span className="rounded-full bg-brand-tint px-2.5 py-1 text-[12.5px] font-semibold text-brand-dark">You are on this page</span>}
        <a href={guideHref(section)} target="_blank" rel="noopener" className="btn no-underline">Open in the guide</a>
      </div>
      <SaySimpler section={section} />
      {/* The guide's own text (src/content/guide, rendered by lib/guide.ts as the guide's pages are): nothing typed by a person. */}
      <div className="assist-prose mt-4" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
    </>
  );
}

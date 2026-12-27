import Link from "@/components/Link";
import { Card } from "@/components/ui";
import { Icon } from "@/components/app-shell/Icon";
import { tourById } from "@/content/assist/tours";
import { openingFact, startProgress, startSteps, type StartFacts, type StartStep } from "@/lib/assist/gettingStarted";
import { getOpeningState } from "@/lib/data";
import { hideGettingStarted, markStartStep } from "./getting-started-actions";

interface Shown {
  /** What the books say of each step; null for a step this person's role cannot do. */
  facts: StartFacts;
  /** The steps the company marked as not needed. */
  skipped: string[];
  /** An owner or admin: may hide the list and mark a step as not needed. */
  canManage: boolean;
  /** What the person's role lets them do: a guided tour is offered for those. */
  may: string[];
}

/**
 * Getting started, on the Overview of a new company: its first steps in order, each ticked when the books say it is
 * done, with a link to where it is done and a guided tour that shows how. A person sees the steps their role can do.
 * Owners and admins can mark the bank accounts, the opening balances or the team as not needed, and hide the list.
 */
export function GettingStarted({ facts, skipped, canManage, may }: Shown) {
  const steps = startSteps(facts, skipped);
  if (steps.length === 0) return null;
  const { settled, of, next } = startProgress(steps);
  const hide = canManage && (
    <form action={hideGettingStarted}>
      <button type="submit" className="btn min-h-9 px-3 text-[13px]" title="Takes this list off the Overview for everyone. Settings, Company brings it back.">Hide this list</button>
    </form>
  );
  if (next === null) {
    return (
      <Card className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2" label="Getting started">
        <p className="flex min-w-0 items-center gap-2.5 text-[13.5px]">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-good-tint text-good"><Icon name="check" className="size-4" /></span>
          <span><b>You are set up.</b> <span className="text-muted">Every first step is done{canManage ? ", so this list can go." : "."}</span></span>
        </p>
        {hide}
      </Card>
    );
  }

  return (
    <Card className="mb-4" label="Getting started">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-[15.5px] font-bold tracking-[-0.01em]">Getting started</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">The first steps for a new company, in the order they are best done. {settled} of {of} done.</p>
        </div>
        {hide}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={of} aria-valuenow={settled}>
        <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((settled / of) * 100)}%` }} />
      </div>
      <ol className="mt-3 grid gap-1.5">
        {steps.map((step, i) => <Step key={step.key} step={step} number={i + 1} isNext={step.key === next.key} canManage={canManage} may={may} />)}
      </ol>
    </Card>
  );
}

/**
 * The same, for a person who enters or locks opening balances: where they stand is the one thing the Overview has not
 * loaded already, so it is asked here, in a part of the page of its own, while the rest is on the screen. 168: done
 * once they are locked; entered and not locked, the step asks to finish them.
 */
export async function GettingStartedWithOpening(props: Shown) {
  const opening = await getOpeningState();
  return <GettingStarted {...props} facts={{ ...props.facts, opening: opening?.takePart ? openingFact(opening) : null }} />;
}

function Step({ step, number, isNext, canManage, may }: { step: StartStep; number: number; isNext: boolean; canManage: boolean; may: string[] }) {
  const tour = tourById(step.tour);
  // The tour is offered where the person's role can do the task, as everywhere else the assistant offers one.
  const showMe = step.state === "todo" && tour && (may.includes(tour.may) || may.includes("*"))
    ? `${tour.start}${tour.start.includes("?") ? "&" : "?"}tour=${tour.id}` : null;
  const settled = step.state !== "todo";
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 ${isNext ? "border-brand/40 bg-brand-tint/40" : "border-line-soft"}`}>
      <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold ${
        step.state === "done" ? "bg-good-tint text-good" : step.state === "skipped" ? "bg-line-soft text-muted" : isNext ? "bg-brand text-white" : "border border-line text-muted"}`}>
        {step.state === "done" ? <Icon name="check" className="size-4" /> : step.state === "skipped" ? "–" : number}
      </span>
      <span className="min-w-[12rem] flex-1">
        <span className={`block text-[13.5px] font-semibold ${settled ? "text-muted" : ""}`}>
          {step.title}
          <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "skipped" ? " (not needed)" : isNext ? " (next)" : ""}</span>
        </span>
        <span className="block text-[12.5px] text-muted">{step.note}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {step.state === "todo" && canManage && step.skippable && (
          <form action={markStartStep}>
            <input type="hidden" name="step" value={step.key} />
            <button type="submit" className="btn min-h-9 px-3 text-[13px]" aria-label={`${step.title}: not needed`}>Not needed</button>
          </form>
        )}
        {step.state === "skipped" && canManage && (
          <form action={markStartStep}>
            <input type="hidden" name="step" value={step.key} />
            <input type="hidden" name="needed" value="yes" />
            <button type="submit" className="btn min-h-9 px-3 text-[13px]" aria-label={`${step.title}: needed after all`}>Needed after all</button>
          </form>
        )}
        {showMe && (
          <Link href={showMe} className="btn min-h-9 px-3 text-[13px]" aria-label={`Show me: ${step.title}`}><Icon name="play" className="size-4" />Show me</Link>
        )}
        {step.state === "todo" && (
          <Link href={step.href} className={`btn min-h-9 px-3 text-[13px] ${isNext ? "btn-primary" : ""}`} aria-label={`${step.action ?? "Open"}: ${step.title}`}>{step.action ?? "Open"}<Icon name="arrowRight" className="size-3.5" /></Link>
        )}
      </span>
    </li>
  );
}

/** While the opening balances are being asked for: the list's shape, so the page below does not jump when it arrives. */
export function GettingStartedLoading() {
  return (
    <Card className="mb-4" label="Getting started">
      <h2 className="text-[15.5px] font-bold tracking-[-0.01em]">Getting started</h2>
      <div aria-busy="true" aria-label="Loading" className="mt-3 grid animate-pulse gap-1.5">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-[52px] rounded-xl bg-line-soft" />)}
      </div>
    </Card>
  );
}

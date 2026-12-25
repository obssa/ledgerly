"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";
import { documentsNumbered, namesOf, type DocumentsFound, type NameList } from "@/app/(app)/assist/actions";
import { groupAmount } from "@/lib/amountFormat";
import { formatDate } from "@/lib/dates";
import { DRAFT_PREFIX, readDraft } from "@/lib/formDraft";
import { give, worthGiving, type Fill } from "@/lib/assist/handoff";
import { formOf, type FormSpec, type Understood } from "@/lib/assist/intents";
import { prepare, type Choice, type Lists, type Looked } from "@/lib/assist/match";
import { DOCUMENTS, documentHref, documentOffer, findOffer, partyHref, reportOffer } from "@/lib/assist/offer";
import type { Day } from "@/lib/assist/when";
import { closeAssist, useAssist } from "./store";

/*
 * What the assistant offers for what was asked, above the guide's answers: a form to open filled in, a report for a
 * period, a list searched, a document by its number, a page. It only opens pages. Nothing is saved, approved, posted,
 * paid, sent or deleted here: the person does that on the page, as they always do. Names are found among the lists our
 * own server returns to this person (so only what their role may see), and when two fit the person chooses.
 */

const eyebrow = "text-[11px] font-bold uppercase tracking-[0.08em] text-muted";
const card = "mb-5 rounded-xl border border-brand/40 bg-brand-tint/40 p-3.5";

const closeOnPhone = () => {
  if (window.matchMedia("(max-width: 639px)").matches) closeAssist();
};

/** "Not used: …": what was typed and is not in what is offered, so nothing is dropped unseen. */
function Unused({ words, label = "Not used" }: { words: (string | null | undefined)[]; label?: string }) {
  const shown = words.filter((w): w is string => Boolean(w && w.trim()));
  if (shown.length === 0) return null;
  return <p className="mt-2 text-[12.5px] text-muted"><b className="font-semibold">{label}:</b> {shown.map((w) => `“${w}”`).join(", ")}</p>;
}

function Refused() {
  return <p role="status" className="mt-2 text-[13px] text-muted">Your role does not have this. Ask an owner or admin if you need it.</p>;
}

/** The lists one form looks names up in, by what was said. */
function listsFor(spec: FormSpec, u: Extract<Understood, { kind: "create" }>): Partial<Record<keyof Lists, NameList>> {
  const lines = (u.said.lines ?? []).some((l) => l.item !== undefined);
  return {
    ...(spec.party && u.said.party !== undefined ? { parties: spec.party === "customer" ? "customers" : "suppliers" } as const : {}),
    ...(spec.fill === "document" && lines ? { items: "items" } as const : {}),
    ...((spec.id === "bill" || spec.id === "expense") && lines ? { categories: "categories" } as const : {}),
    ...(spec.fill === "journal" && (u.said.entries ?? []).length > 0 ? { accounts: "accounts" } as const : {}),
  };
}

/** The lists asked for, fetched once each from our own server. Null while they come. */
function useLists(wanted: Partial<Record<keyof Lists, NameList>>): Lists | null {
  const key = JSON.stringify(wanted);
  const [lists, setLists] = useState<{ key: string; lists: Lists } | null>(null);
  useEffect(() => {
    let gone = false;
    const asked = Object.entries(JSON.parse(key) as Record<string, NameList>);
    Promise.all(asked.map(async ([slot, list]) => [slot, await namesOf(list).catch(() => null)] as const)).then((got) => {
      if (!gone) setLists({ key, lists: Object.fromEntries(got) as Lists });
    });
    return () => { gone = true; };
  }, [key]);
  return lists?.key === key ? lists.lists : null;
}

/** One name looked up: the one that fits, or the ones to choose from. */
function Pick({ label, looked, chosen, onChoose }: { label: string; looked: Looked; chosen: Choice | null; onChoose: (c: Choice) => void }) {
  if (looked.refused) return <p className="text-[13px]"><b>{label}:</b> “{looked.said}”. <span className="text-muted">Your role cannot see this list: choose it on the form.</span></p>;
  if (looked.choices.length === 0) return <p className="text-[13px]"><b>{label}:</b> “{looked.said}”. <span className="font-semibold text-warn">Not found: choose it on the form, or add it there.</span></p>;
  if (looked.sure || looked.choices.length === 1) {
    const one = looked.choices[0];
    return <p className="text-[13px]"><b>{label}:</b> {one.name}{one.note ? <span className="text-muted"> · {one.note}</span> : null}</p>;
  }
  return (
    <fieldset className="text-[13px]">
      <legend><b>{label}:</b> “{looked.said}” fits more than one. Which?</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {looked.choices.map((c) => (
          <button key={c.id} type="button" aria-pressed={chosen?.id === c.id} onClick={() => onChoose(c)}
            className={`rounded-full border px-2.5 py-1 text-[12.5px] font-semibold ${chosen?.id === c.id ? "border-brand bg-brand text-white" : "border-line bg-surface text-ink hover:border-brand"}`}>
            {c.name}{c.note ? <span className={chosen?.id === c.id ? "text-white/80" : "text-muted"}> · {c.note}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** What fits: sure, or chosen by the person; null while they have not chosen. */
const settled = (looked: Looked | null | undefined, chosen: Choice | null | undefined): Choice | null =>
  !looked || looked.refused || looked.choices.length === 0 ? null : looked.sure || looked.choices.length === 1 ? looked.choices[0] : chosen ?? null;

/** Kept unfinished forms of a page in this browser, for this person and company. */
function keptDrafts(scope: string | null, path: string): string[] {
  if (!scope) return [];
  try {
    const s = window.localStorage;
    const prefix = `${DRAFT_PREFIX}${scope}:${path}#`;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(prefix) && readDraft(s.getItem(k))) keys.push(k);
    }
    return keys;
  } catch {
    return [];
  }
}

/** A new record: what was understood, the names it found or the choice between them, and the form to open. */
function CreateCard({ u, spec, day }: { u: Extract<Understood, { kind: "create" }>; spec: FormSpec; day: Day }) {
  const router = useRouter();
  const { scope } = useAssist();
  const wanted = useMemo(() => listsFor(spec, u), [spec, u]);
  const lists = useLists(wanted);
  const ready = useMemo(() => (lists ? prepare(u.said, lists) : null), [lists, u.said]);
  const [chosen, setChosen] = useState<Record<string, Choice>>({});
  const [kept, setKept] = useState<string[] | null>(null);
  const prefs = { calendar: day.calendar, dateFormat: day.dateFormat };
  const said = ready?.said ?? u.said;
  const party = settled(ready?.party, chosen.party);
  // Every name that fits more than one, by the slot its choice is kept under: the form opens once each is chosen.
  const slots: [Looked | null | undefined, string][] = ready === null ? [] : [
    [ready.party, "party"],
    ...ready.items.map((l, i): [Looked | null, string] => [l, `item${i}`]),
    ...ready.categories.map((l, i): [Looked | null, string] => [ready.items[i]?.choices.length ? null : l, `category${i}`]),
    ...ready.accounts.map((l, i): [Looked, string] => [l, `account${i}`]),
  ];
  const waiting = slots.some(([l, slot]) => l && !l.refused && l.choices.length > 1 && !l.sure && !chosen[slot]);

  // A payment opens on the page for who it is from or to: the person types the amount there.
  const paymentHref = spec.fill === "party" && party ? `${spec.href}?${spec.party === "customer" ? "customer" : "supplier"}=${encodeURIComponent(party.id)}` : spec.href;

  const open = (fresh: boolean) => {
    if (fresh) for (const k of keptDrafts(scope, spec.href)) try { window.localStorage.removeItem(k); } catch { /* blocked */ }
    if (fresh && ready && spec.fill !== "open" && spec.fill !== "party") {
      const fill: Fill = {
        form: spec.id, said,
        ...(party ? { party } : {}),
        items: ready.items.map((l, i) => settled(l, chosen[`item${i}`])),
        accounts: ready.accounts.map((l, i) => settled(l, chosen[`account${i}`])),
        categories: ready.categories.map((l, i) => settled(l, chosen[`category${i}`])),
      };
      if (worthGiving(fill)) try { give(window.sessionStorage, fill, Date.now(), scope); } catch { /* blocked: the form opens empty */ }
    }
    closeOnPhone();
    router.push(spec.fill === "party" ? paymentHref : spec.href);
  };
  const start = () => {
    // An unfinished one of this form is never replaced without asking.
    const found = spec.fill === "party" ? [] : keptDrafts(scope, spec.href);
    if (found.length > 0) setKept(found);
    else open(true);
  };

  const lines = said.lines ?? [];
  const entries = said.entries ?? [];
  return (
    <section aria-label="What the assistant can do" className={card}>
      <p className={eyebrow}>New {spec.label}{u.or ? ` or ${formOf(u.or).label}` : ""}</p>
      <div className="mt-2 space-y-1.5">
        {ready?.party && <Pick label={spec.party === "customer" ? "Customer" : "Supplier"} looked={ready.party} chosen={chosen.party ?? null} onChoose={(c) => setChosen((x) => ({ ...x, party: c }))} />}
        {!ready && (u.said.party !== undefined || lines.length > 0 || entries.length > 0) && <p role="status" className="text-[13px] text-muted">Looking up the names…</p>}
        {said.date && <p className="text-[13px]"><b>Date:</b> {formatDate(said.date, prefs)}</p>}
        {said.due && <p className="text-[13px]"><b>Due:</b> {formatDate(said.due, prefs)}</p>}
        {said.currency && <p className="text-[13px]"><b>Currency:</b> {said.currency}</p>}
        {ready && lines.map((l, i) => {
          const item = ready.items[i];
          const category = ready.categories[i];
          const what = item?.choices.length ? item : category?.choices.length ? category : item ?? category;
          const slot = item?.choices.length ? `item${i}` : `category${i}`;
          return (
            <div key={i} className="rounded-lg bg-surface px-2.5 py-1.5">
              {what ? <Pick label={`Line ${i + 1}`} looked={what} chosen={chosen[slot] ?? null} onChoose={(c) => setChosen((x) => ({ ...x, [slot]: c }))} />
                : <p className="text-[13px]"><b>Line {i + 1}</b></p>}
              <p className="text-[12.5px] text-muted">
                {[l.quantity && `Quantity ${l.quantity}${l.unit ? ` ${l.unit}` : ""}`, l.price && `price ${groupAmount(l.price)} each`].filter(Boolean).join(", ") || "Quantity and price as the form gives them"}
              </p>
            </div>
          );
        })}
        {ready && entries.map((e, i) => (
          <div key={i} className="rounded-lg bg-surface px-2.5 py-1.5">
            <Pick label={`Line ${i + 1}`} looked={ready.accounts[i]} chosen={chosen[`account${i}`] ?? null} onChoose={(c) => setChosen((x) => ({ ...x, [`account${i}`]: c }))} />
            <p className="text-[12.5px] text-muted">{e.side === "debit" ? "Debit" : "Credit"} {groupAmount(e.amount)}</p>
          </div>
        ))}
        {said.memo && <p className="text-[13px]"><b>Memo:</b> {said.memo}</p>}
        {said.name && <p className="text-[13px]"><b>Name:</b> {said.name}</p>}
        {said.email && <p className="text-[13px]"><b>Email:</b> {said.email}</p>}
        {said.phone && <p className="text-[13px]"><b>Phone:</b> {said.phone}</p>}
        {said.taxNumber && <p className="text-[13px]"><b>Tax ID:</b> {said.taxNumber}</p>}
        {said.sku && <p className="text-[13px]"><b>Code:</b> {said.sku}</p>}
        {said.service && <p className="text-[13px]"><b>Type:</b> Service</p>}
        {said.price && spec.fill === "product" && <p className="text-[13px]"><b>Sale price:</b> {groupAmount(said.price)}</p>}
        {said.cost && <p className="text-[13px]"><b>Purchase price:</b> {groupAmount(said.cost)}</p>}
        {said.amount && <p className="text-[13px]"><b>Amount said:</b> {groupAmount(said.amount)} <span className="text-muted">(type it on the form)</span></p>}
      </div>
      <Unused words={u.unused} />
      {spec.fill === "open" && Object.keys(u.said).length > 0 && <p className="mt-2 text-[12.5px] text-muted">This form is opened as it is: fill it in there.</p>}
      {kept ? (
        <div role="alertdialog" aria-label={`Unfinished ${spec.label}`} className="mt-3 rounded-lg border border-warn/40 bg-warn-tint px-3 py-2.5">
          <p className="text-[13px] font-semibold text-warn">You have an unfinished {spec.label}. Continue it, or start a new one?</p>
          <p className="mt-0.5 text-[12.5px] text-muted">Starting a new one throws the unfinished one away.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => open(false)}>Continue it</button>
            <button type="button" className="btn" onClick={() => open(true)}>Start a new one</button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={(ready === null && spec.fill !== "open") || waiting} onClick={start}>
            {spec.fill === "open" || spec.fill === "party" ? `Open New ${spec.label}` : `Open New ${spec.label} filled in`} <Icon name="arrowRight" className="size-4" />
          </button>
          {u.or && <OrOpen id={u.or} />}
        </div>
      )}
      {spec.fill !== "open" && spec.fill !== "party" && <p className="mt-2 text-[12.5px] text-muted">You check it and save it. The assistant saves nothing.</p>}
    </section>
  );
}

/** The other form it could be ("a payment": received or made). */
function OrOpen({ id }: { id: Parameters<typeof formOf>[0] }) {
  const spec = formOf(id);
  const { may } = useAssist();
  if (!may.includes(spec.may)) return null;
  return <Link href={spec.href} onClick={closeOnPhone} className="btn no-underline">Or New {spec.label}</Link>;
}

/** One customer's or supplier's documents of a list, when the words name one. */
function PartyLinks({ party, list, label, text, period, day }: { party: "customer" | "supplier"; list: Parameters<typeof partyHref>[0]; label: string; text: string; period: Extract<Understood, { kind: "find" }>["period"]; day: Day }) {
  const wanted = useMemo(() => ({ parties: party === "customer" ? "customers" : "suppliers" } as const), [party]);
  const lists = useLists(wanted);
  if (!lists?.parties) return null;
  const found = prepare({ party: text }, { parties: lists.parties }).party;
  if (!found?.choices.length) return null;
  return (
    <ul className="mt-2 space-y-1">
      {found.choices.map((c) => (
        <li key={c.id}>
          <Link href={partyHref(list, c.id, period, day) ?? "#"} onClick={closeOnPhone} className="text-[13px] font-semibold text-brand hover:underline">
            {label} of {c.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function FindCard({ u, day }: { u: Extract<Understood, { kind: "find" }>; day: Day }) {
  const { may } = useAssist();
  const offer = findOffer(u, day);
  if (!may.includes(offer.list.may)) return <section className={card}><p className={eyebrow}>{offer.list.label}</p><Refused /></section>;
  return (
    <section aria-label="What the assistant can do" className={card}>
      <p className={eyebrow}>{offer.list.label}{offer.period ? `, ${offer.period}` : ""}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href={offer.href} onClick={closeOnPhone} className="btn btn-primary no-underline">
          {offer.searched ? `Find “${offer.text}” in ${offer.list.label}` : `Open ${offer.list.label}`} <Icon name="arrowRight" className="size-4" />
        </Link>
      </div>
      {offer.party && <PartyLinks party={offer.party} list={offer.list.id} label={offer.list.label} text={offer.text} period={u.period} day={day} />}
      <Unused words={[offer.searched || offer.party ? null : offer.text, offer.unread]} label={offer.searched ? "Not used" : "This list has no search; not used"} />
    </section>
  );
}

function ReportCard({ u, day }: { u: Extract<Understood, { kind: "report" }>; day: Day }) {
  const { may } = useAssist();
  const offer = reportOffer(u, day);
  if (!offer) return null;
  if (!may.includes(offer.may)) return <section className={card}><p className={eyebrow}>{offer.label}</p><Refused /></section>;
  return (
    <section aria-label="What the assistant can do" className={card}>
      <p className={eyebrow}>Report</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href={offer.href} onClick={closeOnPhone} className="btn btn-primary no-underline">
          Open {offer.label}{offer.period ? `, ${offer.period}` : ""} <Icon name="arrowRight" className="size-4" />
        </Link>
      </div>
      <Unused words={[offer.unread]} label="Period not used" />
    </section>
  );
}

function DocumentCard({ u }: { u: Extract<Understood, { kind: "document" }> }) {
  const offer = documentOffer(u);
  const [found, setFound] = useState<{ key: string; result: DocumentsFound } | null>(null);
  const key = offer.lookup ? `${offer.lookup.kind ?? ""}|${offer.lookup.number}` : "";
  useEffect(() => {
    if (!offer.lookup) return;
    let gone = false;
    documentsNumbered(offer.lookup.number, offer.lookup.kind).then((result) => { if (!gone) setFound({ key, result }); }, () => { if (!gone) setFound({ key, result: { state: "off" } }); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const result = found?.key === key ? found.result : null;
  const what = offer.lookup?.kind ? DOCUMENTS[offer.lookup.kind].label.toLowerCase() : "document";
  return (
    <section aria-label="What the assistant can do" className={card}>
      <p className={eyebrow}>Number {offer.number}</p>
      {offer.instead && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href={offer.instead.href} onClick={closeOnPhone} className="btn btn-primary no-underline">
            {offer.instead.searched ? `Find ${offer.number} in ${offer.instead.label}` : `Open ${offer.instead.label}`} <Icon name="arrowRight" className="size-4" />
          </Link>
        </div>
      )}
      {offer.lookup && !result && <p role="status" className="mt-2 text-[13px] text-muted">Looking for it…</p>}
      {result?.state === "refused" && <Refused />}
      {result?.state === "off" && <p role="status" className="mt-2 text-[13px] text-muted">It could not be looked up just now. Open the list and find it there.</p>}
      {result?.state === "found" && result.documents.length === 0 && (
        <p role="status" className="mt-2 text-[13px]">No {what} numbered {offer.number} that you can open.</p>
      )}
      {result?.state === "found" && result.documents.length > 0 && (
        <ul className="mt-2 space-y-1">
          {result.documents.map((d) => (
            <li key={d.id}>
              <Link href={documentHref(d.kind, d.id)} onClick={closeOnPhone} className="flex items-baseline gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-[13px] no-underline hover:bg-brand-tint">
                <span className="font-semibold text-ink">{DOCUMENTS[d.kind].label} {d.number}</span>
                <span className="min-w-0 truncate text-muted">{[d.contact, d.reference && `ref ${d.reference}`, d.status.replace(/_/g, " ")].filter(Boolean).join(" · ")}</span>
              </Link>
            </li>
          ))}
          {result.more && <li className="text-[12.5px] text-muted">More fit this number: type it in full to narrow it down.</li>}
        </ul>
      )}
      {!offer.lookup && !offer.instead && <p className="mt-2 text-[13px] text-muted">That is not a document number the assistant can look up.</p>}
    </section>
  );
}

/** The action for what was understood, or nothing when it is a question for the guide. */
export function ActionCard({ understood, day }: { understood: Understood; day: Day }) {
  const { may } = useAssist();
  if (understood.kind === "create") {
    const spec = formOf(understood.form);
    if (!may.includes(spec.may)) {
      const other = understood.or ? formOf(understood.or) : null;
      if (!other || !may.includes(other.may)) return <section className={card}><p className={eyebrow}>New {spec.label}</p><Refused /></section>;
      return <CreateCard u={{ ...understood, form: other.id, or: undefined }} spec={other} day={day} />;
    }
    return <CreateCard key={JSON.stringify(understood)} u={understood} spec={spec} day={day} />;
  }
  if (understood.kind === "report") return <ReportCard u={understood} day={day} />;
  if (understood.kind === "find") return <FindCard u={understood} day={day} />;
  if (understood.kind === "document") return <DocumentCard u={understood} />;
  if (understood.kind === "page") {
    return (
      <section aria-label="What the assistant can do" className={card}>
        <Link href={understood.href} onClick={closeOnPhone} className="btn btn-primary no-underline">Take me there <Icon name="arrowRight" className="size-4" /></Link>
      </section>
    );
  }
  return null;
}

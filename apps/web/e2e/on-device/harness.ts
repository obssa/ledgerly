/*
 * The gate of the AI in the browser (the assistant, step 13), run in a Chrome that has the model: the sealed sets of
 * step 1 (questions for the guide) and step 4 (requests for an action) are each read twice, by the panel's own rules,
 * without the model and with it, and only the scores leave this page. e2e/on-device-gate.mjs serves this page and the
 * sets on this computer alone (127.0.0.1) and keeps the scores. Not a case is shown or sent anywhere.
 */
import { ASSIST_QUESTIONS } from "@/content/assist-bundle";
import { answers } from "@/lib/assist/knowledge";
import { onDeviceStatus, startOnDevice, type OnDeviceModel } from "@/lib/assist/onDevice";
import { understand } from "@/lib/assist/parse";
import { reword, SYSTEM } from "@/lib/assist/reword";
import { dayOf, right, type Case } from "@/lib/assist/saidScore";
import type { Hit } from "@/lib/assist/search";
import type { Day } from "@/lib/assist/when";

interface Row { q: string; page: string; section: string; also?: string[] }

const status = document.getElementById("status")!;
const say = (text: string) => { status.textContent = text; };

/** As search.test.ts: the right piece among the first three, or first; a sub-section counts as its section. */
function placed(row: Row, hits: Hit[]): { first: boolean; three: boolean } {
  const wanted = new Set([`${row.page}#${row.section}`, ...(row.also ?? []).map((a) => (a.includes("#") ? a : `${a}#`))]);
  const ok = (h: Hit) => wanted.has(h.section.id) || (h.section.depth === 3 && wanted.has(`${h.section.page}#${h.section.parent}`));
  return { first: hits.length > 0 && ok(hits[0]), three: hits.some(ok) };
}

const GATE_DAY: Day = { today: "2026-12-22", calendar: "gregorian", dateFormat: "DD/MM/YYYY" };

/** The panel's rule (components/assist/AssistBody.tsx): the model is asked only when the reader did not understand and the guide has nothing close. */
async function searchWith(m: OnDeviceModel | null, q: string): Promise<Hit[]> {
  const found = answers(q, { limit: 3 });
  const unsure = found.length === 0 || !found[0].sure;
  if (!m || !unsure || understand(q, GATE_DAY).kind !== "guide") return found;
  const r = await reword(m, q, GATE_DAY);
  if (!r) return found;
  const better = answers(r.request, { limit: 3 });
  return better.length > 0 && better[0].sure ? better : found;
}

async function actionWith(m: OnDeviceModel | null, c: Case) {
  const day = dayOf(c);
  const got = understand(c.say, day);
  if (!m || got.kind !== "guide") return got;
  // As the panel: only when the guide has nothing close either.
  const found = answers(c.say, { limit: 3 });
  if (found.length > 0 && found[0].sure) return got;
  const r = await reword(m, c.say, day);
  return r && r.understood.kind !== "guide" ? r.understood : got;
}

async function run(model: OnDeviceModel) {
  const { rows, said } = (await (await fetch("/sets")).json()) as { rows: Row[]; said: Case[] };
  const asked = new Set(Object.values(ASSIST_QUESTIONS).flatMap((s) => Object.values(s).flat()).map((q) => q.trim().toLowerCase()));
  const unseen = rows.filter((r) => !asked.has(r.q.trim().toLowerCase()));
  const score = {
    guide: { of: unseen.length, without: { three: 0, first: 0 }, with: { three: 0, first: 0 }, asked: 0 },
    actions: { of: said.length, without: { right: 0, wrong: 0 }, with: { right: 0, wrong: 0 }, asked: 0 },
    ms: 0,
  };
  const started = performance.now();
  for (const [i, row] of unseen.entries()) {
    say(`Guide questions: ${i + 1} of ${unseen.length}`);
    const a = placed(row, await searchWith(null, row.q));
    const calls = { n: 0 };
    const counted: OnDeviceModel = { ...model, prompt: (t, o) => { calls.n++; return model.prompt(t, o); } };
    const b = placed(row, await searchWith(counted, row.q));
    score.guide.asked += calls.n;
    score.guide.without.three += Number(a.three); score.guide.without.first += Number(a.first);
    score.guide.with.three += Number(b.three); score.guide.with.first += Number(b.first);
  }
  for (const [i, c] of said.entries()) {
    say(`Requests: ${i + 1} of ${said.length}`);
    const a = await actionWith(null, c);
    const calls = { n: 0 };
    const counted: OnDeviceModel = { ...model, prompt: (t, o) => { calls.n++; return model.prompt(t, o); } };
    const b = await actionWith(counted, c);
    score.actions.asked += calls.n;
    if (right(c, a)) score.actions.without.right++; else if (a.kind !== "guide") score.actions.without.wrong++;
    if (right(c, b)) score.actions.with.right++; else if (b.kind !== "guide") score.actions.with.wrong++;
  }
  score.ms = Math.round(performance.now() - started);
  await fetch("/score", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(score) });
  say("Done. The scores are in the terminal; you can close this tab.");
}

document.getElementById("go")!.addEventListener("click", async () => {
  const s = await onDeviceStatus();
  if (s === "unavailable") {
    say("This browser has no built-in AI.");
    await fetch("/score", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unavailable: true }) });
    return;
  }
  say(s === "available" ? "Starting the model…" : "Chrome is fetching its model (once; a few gigabytes)…");
  const model = await startOnDevice(SYSTEM, (share) => say(`Chrome is fetching its model: ${Math.round(share * 100)}%`));
  if (!model) return say("The model could not be started.");
  await run(model);
});

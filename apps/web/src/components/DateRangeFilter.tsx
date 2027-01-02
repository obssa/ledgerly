import { AS_OF_PRESETS, RANGE_PRESETS, type AsOfPreset, type RangePreset } from "@/lib/periods";
import { getPeriodContext } from "@/lib/data";
import { PeriodForm } from "./PeriodForm";

type Keep = Record<string, string | string[] | undefined>;

/** Fields the period form sets itself, and paging (a new period starts at the first page). */
const OWN = ["range", "shown", "from", "to", "as_of", "page", "earlier", "before_id"];

/**
 * The page's other choices (account, basis, comparison …) ride along, so changing the period keeps them. Fields the
 * form shows itself (`fields`, e.g. a warehouse select passed as children) are not repeated.
 */
function Kept({ keep, fields = [] }: { keep?: Keep; fields?: string[] }) {
  return <>{Object.entries(keep ?? {}).filter(([k, v]) => typeof v === "string" && v !== "" && !OWN.includes(k) && !fields.includes(k))
    .map(([k, v]) => <input key={k} type="hidden" name={k} value={v as string} />)}</>;
}

/**
 * The report period: a preset (All dates, This month to date, Last fiscal year, Since 30
 * days ago …) or Custom dates. Picking a preset fills its dates, typing a date makes it Custom (components/PeriodForm);
 * underneath a plain GET form, so it works without JavaScript; `shown` tells the server which preset the page was
 * showing, so typed dates count as Custom and a newly picked preset wins (lib/periodParams.ts).
 */
export async function DateRangeFilter({ picked, keep, fields, allowed, label = "Report period", button = "Run report", bar, children }: {
  picked: { preset: RangePreset; from: string | null; to: string | null };
  keep?: Keep;
  /** Names of the fields passed as children, so they are not also kept as hidden inputs. */
  fields?: string[];
  allowed?: readonly RangePreset[];
  label?: string;
  button?: string;
  /** In a report's toolbar (components/report/ReportBar): every child is a panel with its own Run report. */
  bar?: boolean;
  children?: React.ReactNode;
}) {
  const ctx = await getPeriodContext();
  const options = RANGE_PRESETS.filter((p) => !allowed || allowed.includes(p.key)).map((p) => ({ key: p.key, label: p.label, group: p.group }));
  return (
    <PeriodForm kind="range" options={options} picked={picked} ctx={ctx} label={label} button={button} bar={bar} kept={<Kept keep={keep} fields={fields} />}>
      {children}
    </PeriodForm>
  );
}

/** A report at one date: Today, End of last month, End of this quarter … or a date of your own. */
export async function AsOfFilter({ picked, keep, fields, label = "As of", button = "Run report", bar, children }: {
  picked: { preset: AsOfPreset; asOf: string };
  keep?: Keep;
  fields?: string[];
  label?: string;
  button?: string;
  bar?: boolean;
  children?: React.ReactNode;
}) {
  const ctx = await getPeriodContext();
  return (
    <PeriodForm kind="as_of" options={AS_OF_PRESETS.map((p) => ({ key: p.key, label: p.label }))} picked={{ preset: picked.preset, asOf: picked.asOf }} ctx={ctx}
      label={label} button={button} bar={bar} kept={<Kept keep={keep} fields={fields} />}>
      {children}
    </PeriodForm>
  );
}

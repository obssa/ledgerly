"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState, useEffect, useState } from "react";
import type { BankRule } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { bankRuleStep, saveBankRule } from "../actions";
import { LineText } from "@/components/LineText";

const DIRECTION = { any: "Money in or out", in: "Money in", out: "Money out" } as const;

/** A choice; an account also says where it sits (lib/accountTree.ts), a heading being a main account not offered itself. */
type Option = { id: string; label: string; depth?: number; parent?: string | null; heading?: boolean };

/**
 * The rule's own choice stays in the list when it is archived now, so an edit shows what the rule has: where the list
 * shows it as a heading over its sub-accounts, that heading is choosable for it.
 */
const withCurrent = (options: Option[], id: string | null | undefined, label: string | null | undefined): Option[] =>
  !id ? options
    : options.some((o) => o.id === id && o.heading) ? options.map((o) => (o.id === id ? { ...o, heading: false } : o))
    : !options.some((o) => o.id === id) ? [{ id, label: `${label ?? "Archived"} (archived)` }, ...options] : options;

/** An account list's choices: a main account not offered is greyed, and the search box keeps each match under its own. */
const accountOption = (a: Option) => (
  <option key={a.id} value={a.id} disabled={a.heading || undefined} data-depth={a.depth} data-parent={a.parent || undefined}>{a.label}</option>
);

/**
 * 076: a bank rule, new or saved (rule given). From a statement line, its words, account and direction come filled
 * in. The contact goes on the entry a line categorised by the rule posts.
 */
export function BankRuleForm({ money, targets, contacts = [], contains, account, direction, target, classes = [], rule, onSaved }: {
  money: Option[]; targets: Option[]; contains?: string; account?: string; direction?: string;
  /** Where a new rule's lines go, when it was suggested (from a statement line the assistant learned the account of). */
  target?: string;
  /** The company's customers and suppliers. */
  contacts?: Option[];
  /** 114: The class on the lines the rule categorises, when the company has classes. */
  classes?: Option[];
  /** A saved rule to change. */
  rule?: BankRule;
  /** Called when a change to a saved rule went through, or is cancelled. */
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(saveBankRule, undefined);
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const p = rule ? `rule-${rule.id}` : "rule";   // each form's fields have their own ids
  useEffect(() => {
    if (rule && state?.notice) onSaved?.();
  }, [rule, state, onSaved]);
  const moneyOptions = withCurrent(money, rule?.bank_account_id, rule?.bank_account);
  const targetOptions = withCurrent(targets, rule?.target_account_id, rule ? `${rule.target_code} ${rule.target_name}` : null);
  const contactOptions = withCurrent(contacts, rule?.contact_id, rule?.contact_name);
  const classOptions = withCurrent(classes, rule?.class_id, rule?.class_name);
  return (
    <ActionForm id={rule ? `bank-rule-${rule.id}` : "bank-rule-new"} action={action} state={state} pending={pending} resetOnSuccess={!rule}
      className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
      {state?.error && <p role="alert" className="col-span-full rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="col-span-full rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <div>
        <label className="field-label" htmlFor={`${p}-name`}>Name *</label>
        <input className={`field ${bad("name") ? "!border-bad" : ""}`} id={`${p}-name`} name="name" maxLength={120} required defaultValue={rule?.name ?? ""} placeholder="Monthly service charge" />
      </div>
      <div>
        <label className="field-label" htmlFor={`${p}-contains`}>When the description has *</label>
        <input className={`field ${bad("contains") ? "!border-bad" : ""}`} id={`${p}-contains`} name="contains" maxLength={120} required defaultValue={rule?.contains ?? contains ?? ""} placeholder="SERVICE CHARGE" />
      </div>
      <div>
        <label className="field-label" htmlFor={`${p}-direction`}>For</label>
        <select className="field" id={`${p}-direction`} name="direction" defaultValue={rule?.direction ?? (direction === "in" || direction === "out" ? direction : "any")}>
          {Object.entries(DIRECTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor={`${p}-bank`}>On</label>
        <select className={`field ${bad("bank_account_id") ? "!border-bad" : ""}`} id={`${p}-bank`} name="bank_account_id" defaultValue={rule ? (rule.bank_account_id ?? "") : (account ?? "")}>
          <option value="">Any money account</option>
          {moneyOptions.map(accountOption)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor={`${p}-min`}>Amount from</label>
        <input className={`field num ${bad("amount_min") ? "!border-bad" : ""}`} id={`${p}-min`} name="amount_min" inputMode="decimal" defaultValue={rule?.amount_min ?? ""} />
      </div>
      <div>
        <label className="field-label" htmlFor={`${p}-max`}>Amount up to</label>
        <input className={`field num ${bad("amount_max") ? "!border-bad" : ""}`} id={`${p}-max`} name="amount_max" inputMode="decimal" defaultValue={rule?.amount_max ?? ""} />
      </div>
      <div>
        <label className="field-label" htmlFor={`${p}-target`}>Categorise to *</label>
        <select className={`field ${bad("target_account_id") ? "!border-bad" : ""}`} id={`${p}-target`} name="target_account_id" defaultValue={rule?.target_account_id ?? (target && targets.some((t) => t.id === target) ? target : "")} required>
          <option value="" disabled>Choose…</option>
          {targetOptions.map(accountOption)}
        </select>
      </div>
      {contactOptions.length > 0 && (
        <div>
          <label className="field-label" htmlFor={`${p}-contact`}>Contact</label>
          <select className={`field ${bad("contact_id") ? "!border-bad" : ""}`} id={`${p}-contact`} name="contact_id" defaultValue={rule?.contact_id ?? ""}>
            <option value="">No contact</option>
            {contactOptions.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
      )}
      <div>
        <label className="field-label" htmlFor={`${p}-memo`}>Memo</label>
        <LineText className="field" id={`${p}-memo`} name="memo" maxLength={255} defaultValue={rule?.memo ?? ""} placeholder="The line's own words" />
      </div>
      {classOptions.length > 0 && (
        <div>
          <label className="field-label" htmlFor={`${p}-class`}>Class</label>
          <select className={`field ${bad("class_id") ? "!border-bad" : ""}`} id={`${p}-class`} name="class_id" defaultValue={rule?.class_id ?? ""}>
            <option value="">—</option>
            {classOptions.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
      )}
      <div>
        <label className="field-label" htmlFor={`${p}-priority`}>Priority</label>
        <input className={`field num ${bad("priority") ? "!border-bad" : ""}`} id={`${p}-priority`} name="priority" inputMode="numeric" defaultValue={String(rule?.priority ?? 100)} />
      </div>
      <div className="col-span-full flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : rule ? "Save rule" : "Add rule"}</button>
        {rule && onSaved && <button type="button" className="btn" onClick={onSaved}>Cancel</button>}
      </div>
    </ActionForm>
  );
}

/** One rule in the list, with edit, archive, restore and delete for those who review statements. */
export function BankRuleRow({ rule, manage, money, targets, contacts, classes }: {
  rule: BankRule; manage: boolean; money: Option[]; targets: Option[]; contacts: Option[]; classes: Option[];
}) {
  const [state, action, pending] = useActionState(bankRuleStep, undefined);
  const [editing, setEditing] = useState(false);
  const range = rule.amount_min || rule.amount_max
    ? `${rule.amount_min ? formatAmount(rule.amount_min) : "0"} – ${rule.amount_max ? formatAmount(rule.amount_max) : "any"}` : "Any";
  return (
    <>
      <tr className={rule.is_active ? "" : "text-muted"}>
        <td className="font-semibold">{rule.name}{!rule.is_active && <span className="ml-1 font-normal">(archived)</span>}</td>
        <td className="num">&ldquo;{rule.contains}&rdquo; <span className="text-muted">· {DIRECTION[rule.direction]}</span></td>
        <td>{rule.bank_account ?? "Any"}</td>
        <td className="num">{range}</td>
        <td><span className="num">{rule.target_code}</span> {rule.target_name}{rule.class_name ? <span className="text-muted"> · class {rule.class_name}</span> : null}</td>
        <td>{rule.contact_name ?? <span className="text-muted">—</span>}</td>
        <td className="num text-right">{rule.priority}</td>
        <td>
          {manage && (
            <ActionForm action={action} state={state} pending={pending} className="flex gap-1" draft={false}>
              <input type="hidden" name="id" value={rule.id} />
              <button type="button" className="btn !px-2 !py-1 text-[13px]" aria-expanded={editing} onClick={() => setEditing((e) => !e)}>Edit</button>
              <button type="submit" name="step" value={rule.is_active ? "archive" : "restore"} className="btn !px-2 !py-1 text-[13px]" disabled={pending}>
                {rule.is_active ? "Archive" : "Restore"}
              </button>
              <button type="submit" name="step" value="delete" className="btn !px-2 !py-1 text-[13px]" disabled={pending}>Delete</button>
            </ActionForm>
          )}
          {state?.error && <p role="alert" className="mt-1 text-[12px] text-bad">{state.error}</p>}
        </td>
      </tr>
      {manage && editing && (
        <tr>
          <td colSpan={8} className="bg-canvas">
            <h3 className="mb-2 text-[14px] font-bold">Edit the rule &ldquo;{rule.name}&rdquo;</h3>
            <BankRuleForm rule={rule} money={money} targets={targets} contacts={contacts} classes={classes} onSaved={() => setEditing(false)} />
          </td>
        </tr>
      )}
    </>
  );
}

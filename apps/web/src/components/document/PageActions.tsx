"use client";

import { createContext, useActionState, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/lib/forms";
import { ActionForm } from "@/components/ActionForm";
import { announce, closeActions } from "./signals";

/** A server action of the usual shape: what it answered before, the form's data; what it answers now. */
export type PageAction = (state: FormState | undefined, data: FormData) => Promise<FormState>;

type Ran = { of: string; result: FormState };
type Runner = { run: (name: string, data: FormData) => void; ran: Ran | undefined; running: string | null };

const PageContext = createContext<Runner | null>(null);
const FIELD = "_page_action";

/**
 * The actions of a document's page (post, void, reverse, allocate…), held where the page is and not in the form that
 * sends one. A form or a button is often gone once its action went through: the Void form of a voided expense, the Post
 * button of a posted draft. What the action answered is kept here all the same, so the page still says it: the pop-up
 * it was sent from closes, and the page says what was done, once. A refusal stays with what was typed (ActionProblem
 * in the form), or, for a button in the header, is said over the page (PageActionButton).
 *
 * `actions` names each one: usePageAction(name) sends it. The API checks every one of them again.
 */
export function PageActions({ actions, children }: { actions: Record<string, PageAction>; children: ReactNode }) {
  const [running, setRunning] = useState<string | null>(null);
  const [ran, dispatch, pending] = useActionState<Ran | undefined, FormData>(async (before, data) => {
    const of = String(data.get(FIELD) ?? "");
    data.delete(FIELD);
    const act = actions[of];
    if (!act) return { of, result: { error: "This cannot be done here." } };
    return { of, result: await act(before?.of === of ? before.result : undefined, data) };
  }, undefined);

  const seen = useRef(ran);
  useEffect(() => {
    if (ran === seen.current) return;
    seen.current = ran;
    const notice = ran?.result.notice;
    if (!notice) return;
    closeActions();
    announce({ tone: "good", text: notice });
  }, [ran]);

  const run = useCallback((name: string, data: FormData) => {
    data.set(FIELD, name);
    setRunning(name);
    dispatch(data);
  }, [dispatch]);

  return <PageContext.Provider value={{ run, ran, running: pending ? running : null }}>{children}</PageContext.Provider>;
}

/** One of the page's actions, for a form: what sends it, what it answered last, and whether it is under way. */
export function usePageAction(name: string): { action: (data: FormData) => void; state: FormState | undefined; pending: boolean } {
  const page = useContext(PageContext);
  const action = useCallback((data: FormData) => page?.run(name, data), [page, name]);
  return { action, state: page?.ran?.of === name ? page.ran.result : undefined, pending: page?.running === name };
}

/**
 * A button in the page's header that sends one of the page's actions at once (Post, Submit): its hidden fields are in
 * `fields`. It has no form to answer in, so a refusal is said over the page, in red.
 */
export function PageActionButton({ name, fields, label, busy, className = "btn btn-primary" }: {
  name: string;
  fields: Record<string, string>;
  label: string;
  /** What the button says while it works: "Posting…". */
  busy: string;
  className?: string;
}) {
  const { action, state, pending } = usePageAction(name);
  const seen = useRef(state);
  useEffect(() => {
    if (state === seen.current) return;
    seen.current = state;
    if (state?.error) announce({ tone: "bad", text: state.error });
  }, [state]);
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button type="submit" className={className} disabled={pending}>{pending ? busy : label}</button>
    </ActionForm>
  );
}

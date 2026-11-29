"use client";

import { useEffect } from "react";
import { isBarePrefix, normalisePhone, normaliseWebsite, problemFor, type FieldFacts } from "@/lib/validate";

/**
 * Live checks on every form in the app, as a person fills it in. Mounted once in the root layout, like
 * SearchableSelects, so every form gets them without changing:
 *  - leaving a field checks it and says what is wrong right under it; while it is wrong, every keystroke checks it
 *    again, so the message goes the moment the field is right;
 *  - sending a form checks every field first, and stops at the first one that is wrong instead of sending;
 *  - a required field's label gets an asterisk, and in a form with required fields the others say "(optional)";
 *  - websites ("example.com") and phone numbers ("0911…") are written out in full when the field is left.
 * The rules come from the field's own attributes (lib/validate.ts). The API checks everything again; this only makes
 * mistakes visible sooner. A form or field marked data-validate="off" is left alone.
 */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const SKIP_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "file"]);
const shown = new Map<Control, HTMLElement>();
let seq = 0;

function isControl(t: EventTarget | null): t is Control {
  return t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
}

function checkable(el: Control): boolean {
  if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return false;
  if (el.disabled || (el as HTMLInputElement).readOnly) return false;
  if (el.closest('[data-validate="off"]')) return false;
  if (el.closest("[data-select-search]")) return false; // the search box of a dropdown list
  return true;
}

function labelOf(el: Control): string {
  const l = el.labels?.[0];
  const text = l ? Array.from(l.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE || (n instanceof HTMLElement && !n.matches("input, select, textarea"))).map((n) => n.textContent ?? "").join("") : "";
  return (text || el.getAttribute("aria-label") || "").trim();
}

function facts(el: Control): FieldFacts {
  const num = (n: number) => (n >= 0 ? n : undefined);
  const input = el instanceof HTMLInputElement ? el : null;
  return {
    kind: el instanceof HTMLSelectElement ? "select" : el instanceof HTMLTextAreaElement ? "textarea" : el.type,
    value: el.value,
    required: el.required,
    label: labelOf(el),
    validate: el.dataset.validate,
    minLength: input || el instanceof HTMLTextAreaElement ? num((el as HTMLInputElement).minLength) : undefined,
    maxLength: input || el instanceof HTMLTextAreaElement ? num((el as HTMLInputElement).maxLength) : undefined,
    min: input?.min || undefined,
    max: input?.max || undefined,
    pattern: input?.pattern || undefined,
    message: el.dataset.message || el.title || undefined,
    inputMode: el.inputMode || undefined,
    dial: el.dataset.dial || undefined,
  };
}

/** What is wrong with the control, or null. Check boxes and option buttons only have "required". */
function problemOf(el: Control): string | null {
  if (el instanceof HTMLInputElement && el.type === "checkbox") return el.required && !el.checked ? "Tick this box to go on" : null;
  if (el instanceof HTMLInputElement && el.type === "radio") {
    if (!el.required || !el.name) return null;
    const group = el.form ? Array.from(el.form.elements).filter((x): x is HTMLInputElement => x instanceof HTMLInputElement && x.type === "radio" && x.name === el.name) : [el];
    return group.some((r) => r.checked) ? null : "Choose one";
  }
  if (el instanceof HTMLSelectElement && el.multiple) return el.required && el.selectedOptions.length === 0 ? "Choose at least one" : null;
  return problemFor(facts(el));
}

/** Sets the value the way a person's typing would, so React state follows. */
function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * "example.com" → "https://example.com", "0911 234 567" → "+251 911 234 567", when the field is left. When the form is
 * sent, a phone field holding only its country's code ("+251 ") is sent empty.
 */
function tidy(el: Control, sending = false) {
  if (!(el instanceof HTMLInputElement)) return;
  const v = el.value;
  if (sending && el.dataset.validate === "phone" && v !== "" && isBarePrefix(v, el.dataset.dial)) {
    setValue(el, "");
    return;
  }
  const website = el.dataset.validate === "website" || el.type === "url";
  const next = website ? normaliseWebsite(v) : el.dataset.validate === "phone" ? normalisePhone(v, el.dataset.dial) : v;
  if (next !== v && problemFor({ ...facts(el), value: next }) === null) setValue(el, next);
}

/** Where the message goes: the end of the field's own box (the one holding its label), else right after the field. */
function place(el: Control, p: HTMLElement) {
  const label = el.labels?.[0];
  let box: Element | null = null;
  if (label && !label.contains(el)) {
    let a: Element | null = el.parentElement;
    while (a && !a.contains(label)) a = a.parentElement;
    if (a && a.querySelectorAll("input:not([type=hidden]), select, textarea").length === 1 && !(a instanceof HTMLFormElement)) box = a;
  }
  if (box) box.appendChild(p);
  else {
    // after the field (or the small wrapper it sits in with its buttons, such as a date's picker)
    let after: Element = el;
    while (after.parentElement && after.parentElement.querySelectorAll("input:not([type=hidden]), select, textarea").length === 1 && after.parentElement.tagName === "SPAN") after = after.parentElement;
    after.insertAdjacentElement("afterend", p);
  }
}

function describe(el: Control, id: string, on: boolean) {
  const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((x) => x && x !== id);
  if (on) ids.push(id);
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
  else el.removeAttribute("aria-describedby");
}

function show(el: Control, problem: string | null, server = false) {
  const p = shown.get(el);
  if (!problem) {
    if (p) {
      p.remove();
      shown.delete(el);
      describe(el, p.id, false);
    }
    if (el.dataset.problem !== undefined) {
      delete el.dataset.problem;
      el.removeAttribute("aria-invalid");
    }
    return;
  }
  el.dataset.problem = "";
  el.setAttribute("aria-invalid", "true");
  if (el.dataset.validate === "self" && !server) return; // it says its own message
  if (p) {
    p.textContent = problem;
    return;
  }
  const msg = document.createElement("p");
  msg.id = `${el.id || el.name || "field"}-live-${++seq}`;
  msg.className = "field-problem";
  msg.dataset.liveProblem = "";
  msg.textContent = problem;
  place(el, msg);
  shown.set(el, msg);
  describe(el, msg.id, true);
}

/**
 * The API's messages, each under its own field (ActionForm, after a refused save): "address.country" is the field
 * named address.country. The first wrong field takes the focus. Keys that name no field stay in the form's banner.
 */
export function showServerProblems(form: HTMLFormElement, fields: Record<string, string[]>) {
  let first: Control | null = null;
  for (const [name, messages] of Object.entries(fields)) {
    const found = form.elements.namedItem(name) ?? form.elements.namedItem(`${name}__typed`);
    const el = found instanceof RadioNodeList ? found[0] : found;
    if (!isControl(el) || !messages?.[0] || (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type))) continue;
    show(el, messages[0], true);
    first ??= el;
  }
  if (first && !form.contains(document.activeElement)) first.focus();
}

function check(el: Control): boolean {
  const problem = checkable(el) ? problemOf(el) : null;
  show(el, problem);
  return problem === null;
}

/** Required fields get an asterisk; in a form with any, the rest say "(optional)". */
function mark(root: ParentNode) {
  for (const form of Array.from(root.querySelectorAll("form"))) {
    if (!form.dataset.validate) form.noValidate = true; // our messages, not the browser's bubbles
    const controls = Array.from(form.querySelectorAll<Control>("input, select, textarea")).filter((c) => !(c instanceof HTMLInputElement && SKIP_TYPES.has(c.type)));
    const anyRequired = controls.some((c) => c.required);
    for (const c of controls) {
      for (const label of Array.from(c.labels ?? [])) {
        const optionalAlready = /optional/i.test(label.textContent ?? "");
        const choice = c instanceof HTMLInputElement && (c.type === "checkbox" || c.type === "radio");
        const req = c.required && !c.disabled;
        const opt = !req && anyRequired && !choice && !optionalAlready && !c.disabled && !(c as HTMLInputElement).readOnly
          && !c.closest("table") && !c.closest('[data-validate="off"]') && !label.contains(c);
        if (req) label.dataset.req = ""; else delete label.dataset.req;
        if (opt) label.dataset.opt = ""; else delete label.dataset.opt;
      }
    }
  }
  // fields that left the page take their messages with them
  for (const [el, p] of shown) if (!el.isConnected) { p.remove(); shown.delete(el); }
}

export function LiveValidation() {
  useEffect(() => {
    const changed = new WeakSet<Control>();

    const onInput = (e: Event) => {
      if (!isControl(e.target)) return;
      changed.add(e.target);
      if (e.target.dataset.problem !== undefined || (e.target instanceof HTMLSelectElement && e.type === "change")) check(e.target);
    };
    const onLeave = (e: FocusEvent) => {
      const el = e.target;
      if (!isControl(el) || !checkable(el)) return;
      // the search popup of a list takes focus from the list; it checks when the choice is made
      if (e.relatedTarget instanceof Element && e.relatedTarget.closest("[data-select-search]")) return;
      if (el.dataset.validate === "self") return;
      if (!changed.has(el) && !el.required && el.value === "") return;
      tidy(el);
      check(el);
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || form.dataset.validate === "off") return;
      if (e.submitter instanceof HTMLButtonElement && e.submitter.formNoValidate) return;
      if (e.submitter instanceof HTMLInputElement && e.submitter.formNoValidate) return;
      let first: Control | null = null;
      for (const el of Array.from(form.elements)) {
        if (!isControl(el) || !checkable(el) || el.getClientRects().length === 0) continue;
        if (el.dataset.validate === "self") {
          // a field that checks itself (DateInput): let it say its message by leaving it
          if (el.required && el.value.trim() === "") {
            el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
            first ??= el;
          } else if (el.getAttribute("aria-invalid") === "true") first ??= el;
          continue;
        }
        tidy(el, true);
        if (!check(el)) first ??= el;
      }
      if (first) {
        e.preventDefault();
        e.stopImmediatePropagation();
        first.focus();
        first.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };

    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => mark(document));
    });
    mark(document);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["required", "disabled"] });

    document.addEventListener("input", onInput, true);
    document.addEventListener("change", onInput, true);
    document.addEventListener("focusout", onLeave, true);
    window.addEventListener("submit", onSubmit, true); // before React's own listener, so a form that is wrong is not sent
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("change", onInput, true);
      document.removeEventListener("focusout", onLeave, true);
      window.removeEventListener("submit", onSubmit, true);
    };
  }, []);
  return null;
}

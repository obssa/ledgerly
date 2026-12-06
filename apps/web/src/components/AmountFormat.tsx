"use client";

import { useEffect } from "react";
import { formatTyped, padMoney, type Deletion } from "@/lib/amountFormat";

/**
 * Thousands separators in every amount and quantity field, as it is typed: "1234567.5" shows as "1,234,567.5", and a
 * money field shows "1,234,567.50" once it is left. Mounted once in the root layout, like LiveValidation, so every form
 * gets it without changing. An amount field is a text box with inputmode="decimal"; rates, percents and factors are
 * marked data-format="off" (and a few names are known: fx_rate, rate_…, …percent, annual_rate, factor). Quantities and
 * hours (by name or label: qty, quantity, count, hours) are grouped but never padded; data-places="n" says
 * how many decimals a field is written with when it is left (0: as typed).
 *
 * The value is changed during the person's own input event, before React reads it, so React state follows without an
 * extra event. Every place that reads an amount strips the commas first (lib/amountFormat.ts plainAmount).
 */

const OFF_NAME = /^fx_rate|^rate_|percent|annual_rate|factor/i;
const QUANTITY = /(^|[^a-z])(qty|quantity|count|hours)([^a-z]|$)/i;

function amountField(t: EventTarget | null): t is HTMLInputElement {
  if (!(t instanceof HTMLInputElement) || t.type !== "text" || t.inputMode !== "decimal") return false;
  if (t.closest('[data-format="off"]')) return false;
  return !OFF_NAME.test(t.name);
}

/** Decimals the field is written with when it is left: 2 for money, none (as typed) for quantities and hours. */
function placesOf(el: HTMLInputElement): number {
  const given = Number.parseInt(el.dataset.places ?? "", 10);
  if (Number.isFinite(given) && given >= 0) return given;
  return QUANTITY.test(`${el.name} ${el.id} ${el.getAttribute("aria-label") ?? ""}`) ? 0 : 2;
}

/** A field whose value React owns (value= rather than defaultValue=): it changes only through an input event. */
function controlled(el: HTMLInputElement): boolean {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  const props = key ? (el as unknown as Record<string, { value?: unknown } | undefined>)[key] : undefined;
  return props?.value !== undefined;
}

const setNative = (el: HTMLInputElement, value: string) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);

/**
 * Amounts already in a form as it opens (an edit page, a suggested amount) are grouped too: the field's starting value
 * (defaultValue, so a form put back as it opened by form.reset() after a save shows it grouped), and what it shows
 * while that is still the starting value. Only fields React does not own: changing one React owns would need an input
 * event, and that would run its form's own reaction to typing.
 */
function formatStart(el: HTMLInputElement) {
  if (!amountField(el) || el.defaultValue === "" || el === document.activeElement || controlled(el)) return;
  const start = el.defaultValue;
  const next = formatTyped(start).value;
  if (next === start) return;
  const showing = el.value === start;
  el.defaultValue = next;
  if (showing && el.value !== next) setNative(el, next);
}
function formatShown(root: ParentNode) {
  for (const el of Array.from(root.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]'))) formatStart(el);
}

export function AmountFormat() {
  useEffect(() => {
    const before = new WeakMap<HTMLInputElement, string>();
    const typed = new WeakSet<HTMLInputElement>();
    let busy = false;

    const onBeforeInput = (e: Event) => {
      if (amountField(e.target)) before.set(e.target, e.target.value);
    };
    const onInput = (e: Event) => {
      const el = e.target;
      if (busy || !amountField(el)) return;
      const ie = e as InputEvent;
      if (ie.isComposing) return;
      typed.add(el);
      const previous = before.get(el);
      before.delete(el);
      const kind = ie.inputType ?? "";
      const deletion: Deletion | undefined = previous !== undefined && (kind === "deleteContentBackward" || kind === "deleteContentForward")
        ? { previous, direction: kind === "deleteContentBackward" ? "backward" : "forward" }
        : undefined;
      const next = formatTyped(el.value, el.selectionStart ?? el.value.length, deletion);
      if (next.value === el.value) return;
      setNative(el, next.value);
      if (el === document.activeElement) {
        try { el.setSelectionRange(next.caret, next.caret); } catch { /* a box that has no caret */ }
      }
    };
    // Leaving a field that was typed in: money is written with its decimals ("1,234.5" → "1,234.50").
    const onLeave = (e: FocusEvent) => {
      const el = e.target;
      if (!amountField(el) || !typed.has(el)) return;
      typed.delete(el);
      const next = padMoney(el.value, placesOf(el));
      if (next === el.value) return;
      setNative(el, next);
      busy = true;
      try { el.dispatchEvent(new Event("input", { bubbles: true })); } finally { busy = false; }
    };
    // New fields, and new starting values React gives a field (its value attribute), are grouped as they come.
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "attributes") {
          if (r.target instanceof HTMLInputElement) formatStart(r.target);
          continue;
        }
        for (const n of Array.from(r.addedNodes)) {
          if (n instanceof HTMLInputElement) formatStart(n);
          else if (n instanceof Element) formatShown(n);
        }
      }
    });
    formatShown(document);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["value"] });

    // On the window, before LiveValidation and the forms' own listeners, so they see the grouped value.
    window.addEventListener("beforeinput", onBeforeInput, true);
    window.addEventListener("input", onInput, true);
    window.addEventListener("focusout", onLeave, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeinput", onBeforeInput, true);
      window.removeEventListener("input", onInput, true);
      window.removeEventListener("focusout", onLeave, true);
    };
  }, []);
  return null;
}

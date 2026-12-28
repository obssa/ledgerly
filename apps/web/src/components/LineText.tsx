"use client";

import { useLayoutEffect, useRef, type KeyboardEvent, type TextareaHTMLAttributes } from "react";

/**
 * A line's description that can be read in full: a text box one line high, the height of the fields beside it, that
 * grows a line at a time as the words wrap (CSS field-sizing: content; where a browser lacks it, its height is set
 * here), up to about eight lines, then scrolls. It never grows sideways: its width is its column's, whatever is typed
 * (contain: inline-size). Without that, one long word (a link, an account number) made the box as wide as the word
 * and the line table thousands of pixels wide (28 Dec 2026). On a form with a save bar (an entry page), Enter moves on to the next field instead of sending the form, so a
 * half-typed invoice is never sent by it; in a pop-up, or a small form of its own (a reason, a note), Enter sends the
 * form with its button, as the one-line box it replaced did (28 Dec 2026). Shift+Enter starts a new line. It takes the same props as the <input> it replaces (name, value or defaultValue, onChange,
 * maxLength…), so server actions, kept drafts (FormDrafts) and live checks work as before.
 */

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "rows">;

const sizesItself = () => typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content");

/** The height that shows every line (only where the browser does not size the box to its words itself). */
function fit(el: HTMLTextAreaElement) {
  if (sizesItself()) return;
  el.style.height = "auto";
  const cs = getComputedStyle(el);
  el.style.height = `${el.scrollHeight + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)}px`;
}

/** The next (or previous) field on the page after this one, as Tab would reach it. */
function moveOn(from: HTMLElement, back: boolean) {
  const all = Array.from(from.ownerDocument.querySelectorAll<HTMLElement>("input, select, textarea, button, a[href], [tabindex]"))
    .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0 && !el.closest("[inert]") && !(el instanceof HTMLInputElement && el.type === "hidden"));
  const at = all.indexOf(from);
  const next = at < 0 ? null : all[at + (back ? -1 : 1)];
  next?.focus();
}

export function LineText({ className = "", onKeyDown, onInput, value, ...props }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  // A value React gives (a line filled from a product, a kept draft put back) is sized as it comes.
  useLayoutEffect(() => {
    if (box.current) fit(box.current);
  }, [value]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || sizesItself()) return;
    const onResize = () => fit(el);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || e.key !== "Enter" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const el = e.currentTarget;
    const entry = !el.closest("dialog") && (document.documentElement.hasAttribute("data-entry-bar") || el.form?.querySelector("[data-entry-bar]") != null);
    const form = el.form;
    if (!entry && form) {
      // The form's own button, as Enter in a one-line box finds it: the first that sends it.
      const send = Array.from(form.elements).find((f): f is HTMLButtonElement | HTMLInputElement => (f instanceof HTMLButtonElement || f instanceof HTMLInputElement) && f.type === "submit");
      if (send) {
        if (!send.disabled) form.requestSubmit(send);
        return;
      }
    }
    moveOn(el, false);
  };

  return (
    <textarea
      ref={box}
      rows={1}
      value={value}
      {...props}
      onKeyDown={keyDown}
      onInput={(e) => { onInput?.(e); fit(e.currentTarget); }}
      className={`field block max-h-48 resize-none [contain:inline-size] [field-sizing:content] ${className}`}
    />
  );
}

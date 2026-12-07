"use client";

import { useLayoutEffect, useRef, type KeyboardEvent, type TextareaHTMLAttributes } from "react";

/**
 * A line's description that can be read in full: a text box one line high, the height of the fields beside it, that
 * grows a line at a time as the words wrap (CSS field-sizing: content; where a browser lacks it, its height is set
 * here). Enter moves on to the next field, as it would from a one-line box, instead of sending the form; Shift+Enter
 * starts a new line. It takes the same props as the <input> it replaces (name, value or defaultValue, onChange,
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
    moveOn(e.currentTarget, false);
  };

  return (
    <textarea
      ref={box}
      rows={1}
      value={value}
      {...props}
      onKeyDown={keyDown}
      onInput={(e) => { onInput?.(e); fit(e.currentTarget); }}
      className={`field block max-h-48 resize-none [field-sizing:content] ${className}`}
    />
  );
}

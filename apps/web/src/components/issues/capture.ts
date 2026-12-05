"use client";

import { cleanPagePath } from "@/lib/issues";

/**
 * What Report an issue takes from the page in front of the person (API schema 127): a picture of the window as they
 * see it, the page's address with its open tab, its heading, and a few details of the browser that help find a fault.
 * Nothing is taken from form fields or storage.
 */

/** Elements marked so are never in the picture: the Report an issue button and panel. */
export const SKIP_ATTRIBUTE = "data-issue-skip";

const recentErrors: string[] = [];
let listening = false;

/** Keeps the page's last few error messages (text only), from when the button is first shown. */
export function listenForErrors(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const keep = (message: string) => {
    recentErrors.push(message.slice(0, 300));
    if (recentErrors.length > 5) recentErrors.shift();
  };
  window.addEventListener("error", (e) => keep(e.message || "Error"));
  window.addEventListener("unhandledrejection", (e) => keep(e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : "Unhandled rejection"));
}

/** The open tabs of the page (its own, then a tab inside it), as "Payments" or "Reports › Compare". */
function openTabs(): string | null {
  const labels = [...document.querySelectorAll<HTMLElement>('main .seg-item[aria-current="page"], main [role="tab"][aria-selected="true"]')]
    .map((el) => [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join("").trim() || el.innerText.trim())
    .filter((t) => t !== "");
  return labels.length === 0 ? null : [...new Set(labels)].join(" › ").slice(0, 100);
}

export interface PageFacts {
  path: string;
  title: string;
  tab: string | null;
  heading: string | null;
  context: Record<string, unknown>;
}

export function pageFacts(): PageFacts {
  const heading = document.querySelector("main h1")?.textContent?.trim().slice(0, 200) || null;
  return {
    path: cleanPagePath(location.pathname, location.search, location.hash),
    title: document.title.slice(0, 200),
    tab: openTabs(),
    heading,
    context: {
      heading,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      screen: `${window.screen.width}x${window.screen.height}`,
      pixel_ratio: String(Math.round((window.devicePixelRatio || 1) * 100) / 100),
      browser: navigator.userAgent,
      language: navigator.language,
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      build: process.env.NEXT_PUBLIC_BUILD_ID ?? null,
      errors: [...recentErrors],
    },
  };
}

/**
 * A picture of the window as it is now: the part of the page scrolled to, menus and the top bar where they stick.
 * Drawn from the page itself (no screen-sharing prompt), at most 1920 pixels wide. Null when the browser cannot.
 */
export async function captureWindow(): Promise<HTMLCanvasElement | null> {
  const { domToCanvas } = await import("modern-screenshot");
  const width = window.innerWidth;
  const height = window.innerHeight;
  const [x, y] = [window.scrollX, window.scrollY];

  // A sticky element (the top bar, the menu) is drawn where it sticks now, not where it would sit unscrolled.
  const shifted: HTMLElement[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (getComputedStyle(el).position !== "sticky") continue;
    const stuck = el.getBoundingClientRect();
    const before = el.style.position;
    el.style.position = "static";
    const natural = el.getBoundingClientRect();
    el.style.position = before;
    const [dx, dy] = [Math.round(stuck.left - natural.left), Math.round(stuck.top - natural.top)];
    if (dx !== 0 || dy !== 0) {
      el.setAttribute("data-issue-shift", `${dx},${dy}`);
      shifted.push(el);
    }
  }

  try {
    return await domToCanvas(document.documentElement, {
      width,
      height,
      scale: Math.min(window.devicePixelRatio || 1, 2, 1920 / Math.max(width, 1)),
      backgroundColor: getComputedStyle(document.body).backgroundColor || "#ffffff",
      timeout: 8000,
      filter: (node) => !(node instanceof Element && node.hasAttribute(SKIP_ATTRIBUTE)),
      style: { transform: `translate(${-x}px, ${-y}px)` },
      onCloneEachNode: (cloned) => {
        if (!(cloned instanceof HTMLElement)) return;
        const shift = cloned.getAttribute("data-issue-shift");
        if (!shift) return;
        const [dx, dy] = shift.split(",").map(Number);
        cloned.style.position = "relative";
        cloned.style.left = `${dx}px`;
        cloned.style.top = `${dy}px`;
        cloned.removeAttribute("data-issue-shift");
      },
    });
  } catch {
    return null;
  } finally {
    for (const el of shifted) el.removeAttribute("data-issue-shift");
  }
}

/** The picture with its marks, as WebP where the browser makes it (PNG otherwise), for sending. */
export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((webp) => {
      if (webp && webp.type === "image/webp") return resolve(webp);
      canvas.toBlob((png) => resolve(png), "image/png");
    }, "image/webp", 0.85);
  });
}

/** The recording type this browser makes: WebM or Ogg with Opus, or MP4 (Safari). */
export function recordingType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
}

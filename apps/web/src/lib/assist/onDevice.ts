/**
 * The AI some browsers carry on the person's own computer (the assistant, step 13): Chrome's built-in model, reached
 * through its Prompt API. Every call to it is in this one file, with the names Chrome's documentation gives
 * (developer.chrome.com/docs/ai/prompt-api, read 22 Dec 2026: `LanguageModel`, `availability()`, `create()` with
 * `initialPrompts` and `monitor`, `prompt()` with `responseConstraint`, `contextUsage`, `contextWindow`,
 * `measureContextUsage()`, `clone()`, `destroy()`), because this part of browsers is still changing.
 *
 * The model is the browser's, not ours: Chrome fetches it once, after the person clicks, and it runs on their computer.
 * The page sends nothing anywhere to use it. Nothing it writes is used as a figure or acted on unchecked
 * (lib/assist/reword.ts checks every answer before the panel shows it).
 */

export type OnDeviceStatus = "unavailable" | "downloadable" | "downloading" | "available";

/** A message to the model. */
export interface Turn { role: "system" | "user" | "assistant"; content: string }

/** What the panel uses of a session: kept this small so a stand-in can take its place in tests. */
export interface OnDeviceModel {
  /** An answer to one prompt; with a JSON Schema, an answer the browser has held to that shape. */
  prompt(text: string, options?: { schema?: object; signal?: AbortSignal }): Promise<string>;
  /** How much of the model's room a prompt would take, and the room there is; null when the browser does not say. */
  room(text: string): Promise<{ needs: number; window: number } | null>;
  destroy(): void;
}

// The browser's own types: not in TypeScript's library yet, so only what is used here.
interface LanguageModelSession {
  prompt(input: string, options?: { responseConstraint?: object; omitResponseConstraintInput?: boolean; signal?: AbortSignal }): Promise<string>;
  measureContextUsage?(input: string, options?: object): Promise<number>;
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  clone?(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>;
  destroy(): void;
}
interface DownloadMonitor { addEventListener(type: "downloadprogress", listener: (e: { loaded: number }) => void): void }
interface LanguageModelApi {
  availability(options?: object): Promise<OnDeviceStatus>;
  create(options?: { initialPrompts?: Turn[]; expectedInputs?: object[]; expectedOutputs?: object[]; monitor?: (m: DownloadMonitor) => void; signal?: AbortSignal }): Promise<LanguageModelSession>;
}

/** English in, English out: the only language the app has. */
const LANGUAGES = { expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] };

function api(): LanguageModelApi | null {
  if (typeof self === "undefined" || !("LanguageModel" in self)) return null;
  return (self as unknown as { LanguageModel: LanguageModelApi }).LanguageModel;
}

/** Whether this browser has the model, can fetch it, is fetching it, or has none. Asks nothing of the network. */
export async function onDeviceStatus(): Promise<OnDeviceStatus> {
  const lm = api();
  if (!lm) return "unavailable";
  try {
    const s = await lm.availability(LANGUAGES);
    return s === "available" || s === "downloadable" || s === "downloading" ? s : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * A session with the model. When the browser has still to fetch it, this must be called from the person's click
 * (Chrome asks for that); `progress` hears how far the fetch has come, from 0 to 1.
 */
export async function startOnDevice(system: string, progress?: (share: number) => void, signal?: AbortSignal): Promise<OnDeviceModel | null> {
  const lm = api();
  if (!lm) return null;
  let session: LanguageModelSession;
  try {
    session = await lm.create({
      ...LANGUAGES,
      initialPrompts: [{ role: "system", content: system }],
      monitor: progress ? (m) => m.addEventListener("downloadprogress", (e) => progress(Math.max(0, Math.min(1, e.loaded)))) : undefined,
      signal,
    });
  } catch {
    return null;
  }
  return {
    // Each question on its own: a copy of the session that holds only the system words, so one answer never leans on
    // the last and the session's room is not used up.
    prompt: async (text, options) => {
      const one = typeof session.clone === "function" ? await session.clone({ signal: options?.signal }) : session;
      try {
        return await one.prompt(text, { ...(options?.schema ? { responseConstraint: options.schema } : {}), signal: options?.signal });
      } finally {
        if (one !== session) one.destroy();
      }
    },
    room: async (text) => {
      if (typeof session.measureContextUsage !== "function" || typeof session.contextWindow !== "number") return null;
      try {
        return { needs: (session.contextUsage ?? 0) + (await session.measureContextUsage(text)), window: session.contextWindow };
      } catch {
        return null;
      }
    },
    destroy: () => session.destroy(),
  };
}

// ---- The person's choice, kept for this browser ---------------------------------------------------------------------

const KEY = "evenbooks.assist.on-device";

/** Yes, no, or not asked yet. Kept in this browser only: another browser or computer asks again. */
export function onDeviceChoice(): "yes" | "no" | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "yes" || v === "no" ? v : null;
  } catch {
    return null;
  }
}

export function chooseOnDevice(choice: "yes" | "no" | null): void {
  try {
    if (choice === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, choice);
  } catch {
    // A browser that keeps nothing asks again next time.
  }
}

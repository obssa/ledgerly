/**
 * When a signed-in session ends, worked out in the browser (components/SessionTimer.tsx). The API is what ends it
 * (config/security.php idle_minutes, sanctum.expiration); this only warns in time and signs out cleanly.
 *  - Idle: an hour without the person doing anything, in any tab of the app.
 *  - Absolute: 12 hours after signing in, however busy.
 */

export const WARN_BEFORE_MS = 5 * 60_000;
/** While the person is active, the API is told this often, so a long form typed without saving does not count as idle. */
export const KEEP_ALIVE_MS = 4 * 60_000;
export const ACTIVITY_KEY = "eb-activity";

export type SessionPhase =
  | { kind: "fine" }
  | { kind: "warn-idle"; leftMs: number }
  | { kind: "warn-end"; leftMs: number; endsAt: number }
  | { kind: "idle" }
  | { kind: "ended" };

/** What the session is doing at `now`, from the last activity (in any tab) and the session's fixed end. */
export function sessionPhase(now: number, lastActivity: number, idleMinutes: number, endsAt: number | null): SessionPhase {
  if (endsAt !== null && now >= endsAt) return { kind: "ended" };
  const idleMs = idleMinutes * 60_000;
  const idleLeft = idleMinutes > 0 ? lastActivity + idleMs - now : Infinity;
  if (idleLeft <= 0) return { kind: "idle" };
  const endLeft = endsAt === null ? Infinity : endsAt - now;
  if (endLeft <= WARN_BEFORE_MS && endLeft <= idleLeft) return { kind: "warn-end", leftMs: endLeft, endsAt: endsAt! };
  if (idleLeft <= WARN_BEFORE_MS) return { kind: "warn-idle", leftMs: idleLeft };
  return { kind: "fine" };
}

/** "4:05" */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The latest of the activity times kept by this tab and the others (shared storage). */
export function latest(...times: (number | null | undefined)[]): number {
  return Math.max(0, ...times.map((t) => (typeof t === "number" && Number.isFinite(t) ? t : 0)));
}

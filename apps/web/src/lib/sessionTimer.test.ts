import { describe, expect, it } from "vitest";
import { clock, latest, sessionPhase } from "./sessionTimer";

const MIN = 60_000;

describe("session timer", () => {
  const t0 = 1_000_000_000_000;

  it("is fine while the person is active", () => {
    expect(sessionPhase(t0 + 10 * MIN, t0, 60, t0 + 12 * 60 * MIN)).toEqual({ kind: "fine" });
  });

  it("warns five minutes before an idle sign-out, then signs out", () => {
    expect(sessionPhase(t0 + 56 * MIN, t0, 60, null)).toEqual({ kind: "warn-idle", leftMs: 4 * MIN });
    expect(sessionPhase(t0 + 60 * MIN, t0, 60, null)).toEqual({ kind: "idle" });
  });

  it("warns before the session's fixed end however active, then ends it", () => {
    const end = t0 + 12 * 60 * MIN;
    expect(sessionPhase(end - 3 * MIN, end - 4 * MIN, 60, end)).toEqual({ kind: "warn-end", leftMs: 3 * MIN, endsAt: end });
    expect(sessionPhase(end, end, 60, end)).toEqual({ kind: "ended" });
  });

  it("can have no idle limit", () => {
    expect(sessionPhase(t0 + 300 * MIN, t0, 0, null)).toEqual({ kind: "fine" });
  });

  it("writes the time left as minutes and seconds, and takes the latest activity of any tab", () => {
    expect(clock(4 * MIN + 5_000)).toBe("4:05");
    expect(clock(-1)).toBe("0:00");
    expect(latest(5, null, 9, Number.NaN)).toBe(9);
  });
});

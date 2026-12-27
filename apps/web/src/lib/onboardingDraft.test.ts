import { describe, expect, it } from "vitest";
import { DRAFT_LIMITS, draftFrom } from "./onboardingDraft";
import { draftResult } from "./onboardingDraftStatus";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

describe("the set-up form kept as a draft", () => {
  it("keeps each field no longer than the API keeps it, so one long value never fails the whole save", () => {
    const d = draftFrom(form({ legal_name: "  Abebe Trading  ", phone: "+251 911 000 000 ext 1234 5678 9012", tin: "0".repeat(50), email: "a@b.et" }));
    expect(d.legal_name).toBe("Abebe Trading");
    expect(d.phone).toHaveLength(DRAFT_LIMITS.phone);
    expect(d.tin).toHaveLength(DRAFT_LIMITS.tin);
    expect(d.email).toBe("a@b.et");
  });

  it("keeps a ticked box as 1, leaves empty fields out, and ignores fields it does not keep", () => {
    expect(draftFrom(form({ vat_registered: "on", trading_name: " ", password: "secret" }))).toEqual({ vat_registered: "1" });
    expect(draftFrom(form({ track_classes: "on", track_locations: "" }))).toEqual({ track_classes: "1" });
  });

  it("does not keep a phone that is only a calling code", () => {
    expect(draftFrom(form({ phone: "+251 ", legal_name: "Abebe Trading" }))).toEqual({ legal_name: "Abebe Trading" });
  });

  it("keeps the chart of accounts chosen: the standard one or the company's own", () => {
    expect(draftFrom(form({ chart: "own", industry: "services" }))).toEqual({ chart: "own", industry: "services" });
  });

  it("keeps a date only once it reads as one", () => {
    expect(draftFrom(form({ conversion_date: "2026-07-01" })).conversion_date).toBe("2026-07-01");
    expect(draftFrom(form({ conversion_date: "early next year" })).conversion_date).toBeUndefined();
  });

  it("tells a refusal, an outage and a signed-out session apart", () => {
    expect(draftResult(204)).toBe("saved");
    expect(draftResult(401)).toBe("signed_out");
    expect(draftResult(403)).toBe("signed_out");
    expect(draftResult(422)).toBe("refused");
    expect(draftResult(503)).toBe("unavailable");
    expect(draftResult(429)).toBe("unavailable");
  });
});

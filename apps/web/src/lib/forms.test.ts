import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { confirmStateFromError, formStateFromError, text } from "./forms";

describe("a save the API wants confirmed first", () => {
  const warnings = [{ kind: "reconciled", account_code: "1010", account_name: "Bank", statement_date: "2026-05-31" }];
  const ask = new ApiError(409, "Confirm first.", { type: "NeedsConfirmation", message: "Confirm first.", warnings });

  it("is passed to the form as what to confirm, not as a refusal", () => {
    expect(confirmStateFromError(ask)).toEqual({ confirm: warnings });
    expect(formStateFromError(ask)).toEqual({ confirm: warnings });
  });

  it("leaves every other 409 to be a refusal", () => {
    const stale = new ApiError(409, "Changed.", { type: "StaleVersion", message: "Someone else changed this." });
    expect(confirmStateFromError(stale)).toBeNull();
    expect(formStateFromError(stale)).toEqual({ error: "Someone else changed this.", fields: {} });
    expect(confirmStateFromError(new Error("network"))).toBeNull();
  });
});

describe("formStateFromError", () => {
  it("shows the API's first validation message and keeps the field errors", () => {
    const err = new ApiError(422, "The given data was invalid.", {
      message: "The given data was invalid.",
      errors: { email: ["These credentials do not match our records."] },
    });
    expect(formStateFromError(err)).toEqual({
      error: "These credentials do not match our records.",
      fields: { email: ["These credentials do not match our records."] },
    });
  });

  it("shows the lockout message", () => {
    const err = new ApiError(429, "Too many", { errors: { email: ["Too many sign-in attempts. Try again in 15 minutes."] } });
    expect(formStateFromError(err).error).toBe("Too many sign-in attempts. Try again in 15 minutes.");
  });

  it("never shows server details for other failures", () => {
    expect(formStateFromError(new ApiError(500, "SQLSTATE[...] secret"))).toEqual({
      error: "Something went wrong on our side (error 500). Nothing was saved. Try again in a minute.",
      code: "ServerError",
    });
    expect(formStateFromError(new ApiError(500, "x", { message: "SQLSTATE secret", type: "ServerError", reference: "<b>" })).error).not.toContain("SQLSTATE");
  });

  it("gives the API's reference of a fault, so support finds the log line", () => {
    const err = new ApiError(500, "Something went wrong", { type: "ServerError", reference: "3FA9C21B", message: "Something went wrong on our side." });
    expect(formStateFromError(err)).toEqual({
      error: "Something went wrong on our side. Nothing was saved. Try again; if it happens again, send support the reference 3FA9C21B from Help and support.",
      code: "ServerError",
    });
  });

  it("says could not be reached only when Evenbooks is down or the connection failed", () => {
    const down = "Evenbooks could not be reached. Try again in a minute.";
    expect(formStateFromError(new TypeError("fetch failed")).error).toBe(down);
    expect(formStateFromError(Object.assign(new TypeError("terminated"), { cause: { code: "ECONNRESET" } })).error).toBe(down);
    for (const status of [502, 503, 504]) expect(formStateFromError(new ApiError(status, "Bad Gateway")).error).toBe(down);
  });

  it("says a record is gone on a 404", () => {
    expect(formStateFromError(new ApiError(404, "Not found.", { message: "Not found." })).error).toBe(
      "Evenbooks could not find this: it may have been removed. Reload the page and try again.",
    );
  });

  it("logs a fault of this app under a reference it shows", () => {
    const logged: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => { logged.push(args); };
    try {
      const state = formStateFromError(new RangeError("Invalid time value"));
      const reference = /reference ([0-9A-F]{8}) /.exec(state.error ?? "")?.[1];
      expect(reference).toBeDefined();
      expect(state.code).toBe("ServerError");
      expect(String(logged[0]?.[0])).toContain(`[${reference}]`);
    } finally {
      console.error = original;
    }
  });
});

describe("text", () => {
  it("trims and treats blank as not given", () => {
    const form = new FormData();
    form.set("a", "  Hana  ");
    form.set("b", "   ");
    expect(text(form, "a")).toBe("Hana");
    expect(text(form, "b")).toBeUndefined();
    expect(text(form, "missing")).toBeUndefined();
  });
});

describe("text() of a date field", () => {
  const form = (entries: [string, string][]) => { const f = new FormData(); for (const [k, v] of entries) f.append(k, v); return f; };

  it("reads what was typed the company's way, before the stored value, with or without JavaScript", () => {
    expect(text(form([["issue_date", "2026-11-01"], ["issue_date__typed", "27/11/2026"], ["__date_prefs", "DD/MM/YYYY|gregorian"]]), "issue_date")).toBe("2026-11-27");
    expect(text(form([["due_date", ""], ["due_date__typed", "12/31/2026"], ["__date_prefs", "MM/DD/YYYY|gregorian"]]), "due_date")).toBe("2026-12-31");
    expect(text(form([["d", ""], ["d__typed", "17/03/2019"], ["__date_prefs", "DD/MM/YYYY|ethiopian"]]), "d")).toBe("2026-11-26");
  });

  it("passes on a date it cannot read, for the API to refuse; an emptied field is not given", () => {
    expect(text(form([["d", "2026-11-01"], ["d__typed", "31/02/2026"], ["__date_prefs", "DD/MM/YYYY|gregorian"]]), "d")).toBe("31/02/2026");
    expect(text(form([["d", "2026-11-01"], ["d__typed", "  "], ["__date_prefs", "DD/MM/YYYY|gregorian"]]), "d")).toBeUndefined();
    expect(text(form([["d", "2026-11-01"]]), "d")).toBe("2026-11-01");
  });
});

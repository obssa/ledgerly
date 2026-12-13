import { describe, expect, it } from "vitest";
import {
  acknowledgedCopy, acknowledgeOf, askInstead, canProceed, confirmationOf, confirmEffects, confirmFacts, confirmTitle, kindsOf,
  parseAcknowledged, proceedLabel, warningsFor, withAcknowledged, type EditWarning,
} from "./editWarnings";

const reconciled: EditWarning = { kind: "reconciled", account_code: "1010", account_name: "Bank", reconciliation_id: "r1", statement_date: "2026-05-31" };
const matched: EditWarning = { kind: "matched", account_code: "1010", account_name: "Bank", statement_date: "2026-05-12" };
const closed: EditWarning = { kind: "closed_period", closed_until: "2026-03-31" };
const day = (iso: string) => iso.split("-").reverse().join("/");

describe("what is confirmed", () => {
  it("names each kind once, in the fixed order, and drops what it does not know", () => {
    expect(kindsOf([closed, reconciled, { ...reconciled, account_code: "1020" }, { kind: "closed_year" }])).toEqual(["reconciled", "closed_period"]);
    expect(kindsOf(null)).toEqual([]);
  });

  it("does not ask a reversal about closed books", () => {
    expect(warningsFor("reverse", [reconciled, closed])).toEqual([reconciled]);
    expect(warningsFor("void", [reconciled, closed])).toEqual([reconciled, closed]);
    expect(warningsFor("edit", [{ kind: "closed_year" }])).toEqual([]);
  });

  it("lets nobody proceed past a warning that is not theirs to confirm", () => {
    expect(canProceed([reconciled, { ...closed, can_proceed: true }])).toBe(true);
    expect(canProceed([reconciled, { ...closed, can_proceed: false, ask: "Ask an owner or admin." }])).toBe(false);
    expect(askInstead([{ ...closed, can_proceed: false, ask: "Ask an owner or admin." }])).toBe("Ask an owner or admin.");
    expect(askInstead([{ ...closed, can_proceed: false }])).toContain("Ask an owner or admin");
  });
});

describe("from the page to the edit form", () => {
  it("reads only the fixed kinds from the address", () => {
    expect(parseAcknowledged("closed_period,reconciled")).toEqual(["reconciled", "closed_period"]);
    expect(parseAcknowledged("reconciled, reconciled ,closed_year,<script>")).toEqual(["reconciled"]);
    expect(parseAcknowledged("")).toEqual([]);
    expect(parseAcknowledged(undefined)).toEqual([]);
  });

  it("adds what was confirmed to the address of the next page", () => {
    expect(withAcknowledged("/invoices/1/edit", ["reconciled", "closed_period"])).toBe("/invoices/1/edit?ack=reconciled,closed_period");
    expect(withAcknowledged("/invoices/1/edit?from=list", ["matched"])).toBe("/invoices/1/edit?from=list&ack=matched");
    expect(withAcknowledged("/invoices/1/edit", [])).toBe("/invoices/1/edit");
  });

  it("gives the request its acknowledge list, or nothing", () => {
    const form = new FormData();
    expect(acknowledgeOf(form)).toEqual({});
    form.append("acknowledge", "matched");
    form.append("acknowledge", "anything");
    form.append("acknowledge", "reconciled");
    expect(acknowledgeOf(form)).toEqual({ acknowledge: ["reconciled", "matched"] });
  });
});

describe("a save sent again after the pop-up", () => {
  it("carries every field as typed and adds what was confirmed", () => {
    const file = new File(["x"], "receipt.pdf");
    const data = new FormData();
    data.append("reason", "Wrong amount");
    data.append("lines[0][amount]", "120.00");
    data.append("lines[1][amount]", "80.00");
    data.append("attachment", file);
    data.append("acknowledge", "closed_period");

    const again = acknowledgedCopy(data, [reconciled, matched]);

    expect(again.get("reason")).toBe("Wrong amount");
    expect(again.get("lines[0][amount]")).toBe("120.00");
    expect(again.get("lines[1][amount]")).toBe("80.00");
    expect((again.get("attachment") as File).name).toBe("receipt.pdf");
    expect(again.getAll("acknowledge")).toEqual(["reconciled", "matched", "closed_period"]);
    // What was sent the first time is left as it was.
    expect(data.getAll("acknowledge")).toEqual(["closed_period"]);
  });

  it("names a kind once however often it is confirmed", () => {
    const data = new FormData();
    data.append("acknowledge", "reconciled");
    expect(acknowledgedCopy(data, [reconciled, { ...reconciled, account_code: "1020" }]).getAll("acknowledge")).toEqual(["reconciled"]);
  });
});

describe("the server's answer", () => {
  it("is a confirmation only when it is 409 NeedsConfirmation with warnings", () => {
    expect(confirmationOf(409, { type: "NeedsConfirmation", message: "Confirm first.", warnings: [reconciled, { kind: "other" }, null] })).toEqual([reconciled]);
    expect(confirmationOf(409, { type: "StaleVersion", message: "Someone else changed this." })).toBeNull();
    expect(confirmationOf(422, { type: "NeedsConfirmation", warnings: [reconciled] })).toBeNull();
    expect(confirmationOf(409, { type: "NeedsConfirmation" })).toBeNull();
    expect(confirmationOf(409, null)).toBeNull();
  });
});

describe("the wording", () => {
  it("titles the pop-up by what applies", () => {
    expect(confirmTitle([reconciled])).toBe("This transaction is reconciled");
    expect(confirmTitle([matched])).toBe("This transaction is matched to a bank statement");
    expect(confirmTitle([closed])).toBe("This period is closed");
    expect(confirmTitle([closed, reconciled, matched])).toBe("This transaction is reconciled and its period is closed");
    expect(confirmTitle([matched, closed])).toBe("This transaction is matched to a bank statement and its period is closed");
  });

  it("states each fact once, with the account and the date as the company writes dates", () => {
    expect(confirmFacts([closed, matched, reconciled, reconciled], day)).toEqual([
      "Bank account 1010 Bank is reconciled through 31/05/2026.",
      "A bank statement line of bank account 1010 Bank, dated 12/05/2026, is matched to this transaction.",
      "The books are closed through 31/03/2026.",
    ]);
    expect(confirmFacts([{ kind: "reconciled" }, { kind: "closed_period" }], day)).toEqual(["The account is reconciled.", "The books are closed."]);
  });

  it("says what going ahead does, for the action", () => {
    expect(confirmEffects([reconciled, matched, closed], "edit")).toHaveLength(3);
    expect(confirmEffects([reconciled], "edit")[0]).toContain("only if the amount, the account or the date on the bank side changes");
    expect(confirmEffects([reconciled], "void")[0]).toContain("when you void it");
    expect(confirmEffects([matched], "reverse")).toEqual(["The statement line goes back to be reviewed."]);
    expect(confirmEffects([closed], "edit")[0]).toContain("opened for this change and closed again");
    expect(proceedLabel("edit")).toBe("Yes, edit it");
    expect(proceedLabel("void")).toBe("Yes, void it");
    expect(proceedLabel("reverse")).toBe("Yes, reverse it");
    // Closed books: a void is dated the first open day, unless the books are reopened for it (deposits, transfers).
    expect(confirmEffects([closed], "void")[0]).toContain("dated the first open day");
    expect(confirmEffects([{ ...closed, reopens: true }], "void")[0]).toContain("opened for this change and closed again");
    expect(confirmEffects([closed], "undo")[0]).toContain("opened for this change and closed again");
    expect(confirmEffects([reconciled], "undo")[0]).toContain("when you undo it");
    expect(proceedLabel("undo")).toBe("Yes, undo it");
  });
});

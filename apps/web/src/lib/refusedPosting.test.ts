import { describe, expect, it } from "vitest";
import { aboveApprovalLimit, notPostedLine, packRefusal, refusalReason, unpackRefusal } from "./refusedPosting";

const ID = "0b9c2f4e-7a1d-4c3b-9e8f-1a2b3c4d5e6f";
const OTHER = "11111111-2222-4333-8444-555555555555";
const refused = (status: number, body?: unknown) => Object.assign(new Error("refused"), { status, body });

describe("a draft that was saved but not posted", () => {
  it("gives the API's own reason for a rule of the books", () => {
    expect(refusalReason(refused(422, { message: "The period to 31 Dec 2026 is closed.", type: "PeriodClosed" }))).toBe("The period to 31 Dec 2026 is closed.");
    expect(refusalReason(refused(422, { message: "Add what was paid for before posting the expense.", errors: { lines: ["…"] } }))).toBe("Add what was paid for before posting the expense.");
  });

  it("starts the reason as a sentence, as it follows one on the page", () => {
    const locked = "the opening balances are locked as at 07/07/2026, so nothing on or before that date can be posted, changed or voided. Record the correction dated after it.";
    expect(refusalReason(refused(422, { message: locked, type: "OpeningLocked" }))).toBe(`T${locked.slice(1)}`);
    expect(notPostedLine(refusalReason(refused(422, { message: locked, type: "OpeningLocked" })))).toMatch(/^Saved as a draft, not posted\. The opening balances are locked as at 07\/07\/2026, /);
  });

  it("says so in our words when the role may not post, or someone else saved first", () => {
    expect(refusalReason(refused(403, { message: "This action is unauthorized." }))).toBe("Your role cannot post this.");
    expect(refusalReason(refused(409, { message: "Stale." }))).toBe("Someone else changed it just now. Open it again, then post it.");
  });

  it("gives nothing when the server failed or the line dropped", () => {
    expect(refusalReason(refused(500, { message: "Server Error" }))).toBe("");
    expect(refusalReason(new Error("fetch failed"))).toBe("");
    expect(refusalReason(refused(422, null))).toBe("");
    expect(refusalReason(refused(422, { message: 7 }))).toBe("");
  });

  it("keeps the reason on one line of at most 300 characters", () => {
    expect(refusalReason(refused(422, { message: "First line.\r\n\tSecond   line.\u0007" }))).toBe("First line. Second line.");
    const long = refusalReason(refused(422, { message: "a".repeat(500) }));
    expect(long).toHaveLength(300);
    expect(long.endsWith("…")).toBe(true);
  });

  it("knows the approval limit from any other refusal", () => {
    expect(aboveApprovalLimit(refused(422, { message: "INV-1 is above the approval limit; someone other than its creator must approve it.", type: "AboveApprovalLimit" }))).toBe(true);
    expect(aboveApprovalLimit(refused(422, { message: "The period is closed.", type: "PeriodClosed" }))).toBe(false);
    expect(aboveApprovalLimit(refused(403, { type: "AboveApprovalLimit" }))).toBe(false);
    expect(aboveApprovalLimit(new Error("no"))).toBe(false);
    expect(aboveApprovalLimit(null)).toBe(false);
  });

  it("keeps the reason for the one document it was about", () => {
    const kept = packRefusal(ID.toUpperCase(), "The period is closed: reopen it first.");
    expect(kept).toBe(`${ID}:The period is closed: reopen it first.`);
    expect(unpackRefusal(kept, ID)).toBe("The period is closed: reopen it first.");
    expect(unpackRefusal(kept, ID.toUpperCase())).toBe("The period is closed: reopen it first.");
    expect(unpackRefusal(kept, OTHER)).toBeNull();
  });

  it("keeps nothing without a reason or for an id that is not one", () => {
    expect(packRefusal(ID, "")).toBeNull();
    expect(packRefusal(ID, " \n ")).toBeNull();
    expect(packRefusal("../invoices", "The period is closed.")).toBeNull();
  });

  it("reads nothing from a cookie that is not ours", () => {
    expect(unpackRefusal(undefined, ID)).toBeNull();
    expect(unpackRefusal("", ID)).toBeNull();
    expect(unpackRefusal("no colon here", ID)).toBeNull();
    expect(unpackRefusal(`${ID}:`, ID)).toBeNull();
    expect(unpackRefusal(`${ID}:ok`, "not-an-id")).toBeNull();
    expect(unpackRefusal(`${ID}:one\ntwo`, ID)).toBe("one two");
  });

  it("says why on the draft's page, or where to look", () => {
    expect(notPostedLine("The period is closed.")).toBe("Saved as a draft, not posted. The period is closed.");
    expect(notPostedLine(null)).toBe("Saved as a draft but not posted. Click Post to see why.");
  });
});

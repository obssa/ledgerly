import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The second half of a save that posts (2 Jan 2027): the draft is already saved, so a refused posting never loses it.
 * What the page is told is a fixed flag; the reason is kept apart, for that document only.
 */
const state = { kept: [] as { id: string; error: unknown }[] };

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("./session", () => ({
  keepRefusal: async (id: string, error: unknown) => {
    state.kept.push({ id, error });
  },
}));

const { postSaved } = await import("./postSaved");

const ID = "0b9c2f4e-7a1d-4c3b-9e8f-1a2b3c4d5e6f";
const refused = (status: number, body?: unknown) => Object.assign(new Error("refused"), { status, body });
const closed = refused(422, { message: "Books are closed until 2026-12-31; cannot post an entry dated 2026-12-30.", type: "PeriodLocked" });
const aboveLimit = refused(422, { message: "INV-7 is above the approval limit; someone other than its creator must approve it.", type: "AboveApprovalLimit" });

beforeEach(() => {
  state.kept = [];
});

describe("posting what was just saved", () => {
  it("says nothing when it posts", async () => {
    const send = vi.fn();
    expect(await postSaved(ID, async () => ({ id: ID }), send)).toBe("");
    expect(send).not.toHaveBeenCalled();
    expect(state.kept).toEqual([]);
  });

  it("keeps the draft and the reason when a rule of the books refuses", async () => {
    const send = vi.fn();
    expect(await postSaved(ID, async () => { throw closed; }, send)).toBe("posted=0");
    expect(send).not.toHaveBeenCalled();   // only the approval limit sends it on
    expect(state.kept).toEqual([{ id: ID, error: closed }]);
  });

  it("sends an invoice or bill above its maker's limit for approval in the same step", async () => {
    const send = vi.fn(async () => ({ id: ID }));
    expect(await postSaved(ID, async () => { throw aboveLimit; }, send)).toBe("posted=sent");
    expect(send).toHaveBeenCalledTimes(1);
    expect(state.kept).toEqual([]);
  });

  it("leaves an expense above the limit as a draft with the reason: it has no approval step", async () => {
    expect(await postSaved(ID, async () => { throw aboveLimit; })).toBe("posted=0");
    expect(state.kept).toEqual([{ id: ID, error: aboveLimit }]);
  });

  it("keeps the first reason when it could not be sent for approval either", async () => {
    const send = vi.fn(async () => { throw refused(422, { message: "INV-7 is awaiting approval already.", type: "LedgerException" }); });
    expect(await postSaved(ID, async () => { throw aboveLimit; }, send)).toBe("posted=0");
    expect(state.kept).toEqual([{ id: ID, error: aboveLimit }]);
  });

  it("keeps the draft when the server or the line failed", async () => {
    const down = new Error("fetch failed");
    expect(await postSaved(ID, async () => { throw down; })).toBe("posted=0");
    expect(state.kept).toEqual([{ id: ID, error: down }]);
  });

  it("asks for a new sign-in when the session ended between the save and the posting", async () => {
    await expect(postSaved(ID, async () => { throw refused(401); })).rejects.toThrow("REDIRECT /sign-in");
    await expect(postSaved(ID, async () => { throw aboveLimit; }, async () => { throw refused(401); })).rejects.toThrow("REDIRECT /sign-in");
    expect(state.kept).toEqual([]);
  });
});

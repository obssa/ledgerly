import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A lost authenticator reset by support staff (145, SECURITY.md S8d): the form's action finds the account first, for
 * the confirm step that names it, and resets only when the confirm step sends it. Nothing is reset on the first step,
 * for the staff member's own account, for an account without an authenticator, or without a reason and a check.
 */
const calls: string[] = [];
const state = { token: "a".repeat(64) as string | null, account: { name: "Hana Owner", email: "hana@example.test", authenticator: true, recovery_codes: 0,
  companies: [{ name: "Abyssinia Coffee", role: "owner" }], own_account: false }, fail: null as unknown };

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));
vi.mock("next/cache", () => ({ refresh: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("@/lib/staff", () => ({
  STAFF_COOKIE: "ledgerly_staff",
  STAFF_COOKIE_OPTIONS: {},
  staffToken: async () => state.token,
  staffApi: {
    findAccount: async (_token: string, email: string) => {
      calls.push(`find ${email}`);
      if (state.fail) throw state.fail;
      return state.account;
    },
    resetAuthenticator: async (_token: string, body: { email: string; reason: string; checked: string }) => {
      calls.push(`reset ${body.email}`);
      if (state.fail) throw state.fail;
      return { reset: true, name: "Hana Owner", email: body.email, sign_ins_ended: 2, recovery_codes_removed: 0, companies_told: 1, emailed: true };
    },
  },
}));

const { ApiError } = await import("@/lib/api");
const { staffResetAuthenticator } = await import("./actions");

const REASON = "Phone lost on 9 December, no recovery codes left";
const CHECKED = "Called back on the phone number on the company profile";
function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}
const filled = (step: string) => form({ step, email: " Hana@Example.test ", reason: REASON, checked: CHECKED });

beforeEach(() => {
  calls.length = 0;
  state.token = "a".repeat(64);
  state.account = { ...state.account, authenticator: true, own_account: false };
  state.fail = null;
});

describe("resetting a lost authenticator from the staff console", () => {
  it("the first step names the account and resets nothing", async () => {
    const next = await staffResetAuthenticator(undefined, filled("check"));
    expect(next.account?.name).toBe("Hana Owner");
    expect(next.typed).toEqual({ email: "hana@example.test", reason: REASON, checked: CHECKED });
    expect(next.done).toBeUndefined();
    expect(calls).toEqual(["find hana@example.test"]);
  });

  it("the confirm step resets and says what was done", async () => {
    const next = await staffResetAuthenticator(undefined, filled("reset"));
    expect(next.done).toMatchObject({ reset: true, email: "hana@example.test", sign_ins_ended: 2, emailed: true });
    expect(calls).toEqual(["reset hana@example.test"]);
  });

  it("a reason and how the person was checked are needed before anything is asked of the API", async () => {
    expect((await staffResetAuthenticator(undefined, form({ step: "reset", email: "hana@example.test", reason: "Lost", checked: CHECKED }))).error).toMatch(/why/);
    expect((await staffResetAuthenticator(undefined, form({ step: "reset", email: "hana@example.test", reason: REASON, checked: "" }))).error).toMatch(/how you checked/);
    expect((await staffResetAuthenticator(undefined, form({ step: "check", email: "", reason: REASON, checked: CHECKED }))).error).toMatch(/email/);
    expect(calls).toEqual([]);
  });

  it("the staff member's own account and an account without an authenticator stop at the first step", async () => {
    state.account = { ...state.account, own_account: true };
    expect((await staffResetAuthenticator(undefined, filled("check"))).error).toMatch(/your own account/);
    state.account = { ...state.account, own_account: false, authenticator: false };
    const next = await staffResetAuthenticator(undefined, filled("check"));
    expect(next.error).toMatch(/no authenticator app/);
    expect(next.account).toBeUndefined();
    expect(next.typed?.reason).toBe(REASON);
  });

  it("the API's refusal is shown and what was typed is kept; an ended sign-in goes to the staff sign-in page", async () => {
    state.fail = new ApiError(422, "Unprocessable", { errors: { email: ["No account with that email address."] } });
    const next = await staffResetAuthenticator(undefined, filled("check"));
    expect(next).toMatchObject({ error: "No account with that email address.", typed: { email: "hana@example.test" } });
    state.fail = new ApiError(401, "Sign in as staff.");
    await expect(staffResetAuthenticator(undefined, filled("reset"))).rejects.toMatchObject({ to: "/staff/sign-in" });
    state.token = null;
    await expect(staffResetAuthenticator(undefined, filled("check"))).rejects.toMatchObject({ to: "/staff/sign-in" });
  });
});

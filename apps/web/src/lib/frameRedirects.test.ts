import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * On 30 Nov 2026 a new owner (no authenticator app yet) was stuck after creating a company: every request for the
 * company is refused until the app is set up, so pages send the person to Sign-in security. But the frame around
 * every page (the date format, the subscription notice) asked for the company too and sent them there as well, from
 * the security page itself: it reloaded without end, seen as a flickering page and then "This page didn't load".
 */
const state: { here: string | null; settings: () => Promise<unknown> } = { here: null, settings: async () => ({}) };

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(state.here === null ? {} : { "x-evenbooks-path": state.here }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("./session", () => ({ getSession: async () => ({ token: "token", companyId: "company-1", name: "Hana" }) }));
vi.mock("./api", async (original) => {
  const real = await original<typeof import("./api")>();
  return { ...real, isDemoMode: () => false, ledgerly: { ...real.ledgerly, companySettings: () => state.settings() } };
});

const { ApiError } = await import("./api");
const data = await import("./data");
const { withPath } = await import("../proxy");

const needsAuthenticator = () => Promise.reject(new ApiError(403, "Set up an authenticator app", { type: "MfaEnrolmentRequired" }));
const notInRole = () => Promise.reject(new ApiError(403, "Forbidden"));
const redirectOf = (error: unknown) => (error as { to?: string }).to;

beforeEach(() => {
  state.here = "/security";
  state.settings = needsAuthenticator;
});

describe("the frame around every page never sends anyone away", () => {
  it("an owner without an authenticator gets the default date format, not a redirect", async () => {
    await expect(data.getDatePrefs()).resolves.toMatchObject({ calendar: "gregorian", dateFormat: "DD/MM/YYYY" });
    await expect(data.getDateFormatter()).resolves.toHaveProperty("date");
  });

  it("a role refused the company settings gets the defaults too, never 'not in your role' from the frame", async () => {
    state.here = "/no-access";
    state.settings = notInRole;
    await expect(data.getDatePrefs()).resolves.toMatchObject({ calendar: "gregorian" });
  });

  it("the security page can tell the person why they are there, and under which rule", async () => {
    await expect(data.getMfaRequired()).resolves.toBe("owners_admins");   // the default, when the API does not say
    state.settings = () => Promise.reject(new ApiError(403, "Set up an authenticator app", { type: "MfaEnrolmentRequired", policy: "everyone" }));
    await expect(data.getMfaRequired()).resolves.toBe("everyone");
    state.settings = () => Promise.reject(new ApiError(403, "Set up an authenticator app", { type: "MfaEnrolmentRequired", policy: "owners_admins" }));
    await expect(data.getMfaRequired()).resolves.toBe("owners_admins");
    state.settings = async () => ({ timezone: "Africa/Addis_Ababa" });
    await expect(data.getMfaRequired()).resolves.toBeNull();
  });
});

describe("a page's own data still sends where it must", () => {
  it("another page goes to Sign-in security", async () => {
    state.here = "/settings";
    const error = await data.getCompanySettings().catch((e: unknown) => e);
    expect(redirectOf(error)).toBe("/security");
  });

  it("a page never redirects to itself: it fails once instead of reloading without end", async () => {
    state.here = "/security";
    const error = await data.getCompanySettings().catch((e: unknown) => e);
    expect(redirectOf(error)).toBeUndefined();
    expect(String(error)).toContain("sends to itself");
  });

  it("from a form's action (no page address), the redirect happens as before", async () => {
    state.here = null;
    const error = await data.getCompanySettings().catch((e: unknown) => e);
    expect(redirectOf(error)).toBe("/security");
  });
});

describe("the proxy names the page being loaded", () => {
  it("for a page load, replacing whatever the browser sent under that name", () => {
    const h = withPath(new NextRequest("https://app.example/security?x=1", { headers: { "x-evenbooks-path": "/elsewhere" } }));
    expect(h.get("x-evenbooks-path")).toBe("/security");
  });

  it("not for a form's action, which may come back to its own page", () => {
    const post = withPath(new NextRequest("https://app.example/security", { method: "POST", headers: { "next-action": "abc", "x-evenbooks-path": "/security" } }));
    expect(post.get("x-evenbooks-path")).toBeNull();
  });
});

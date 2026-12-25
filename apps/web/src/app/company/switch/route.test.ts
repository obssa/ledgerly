import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Switching company (25 Dec 2026): a plain post answered with a redirect, so the browser loads a fresh page and nothing
 * of the company before is left on screen. Only from this site's own pages, only to a company of the person's own
 * list, and only on to a path of this site.
 */
const state = { token: "t" as string | null, selected: [] as string[], fail: null as unknown };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({
  getSession: async () => ({ token: state.token, companyId: "a", name: "Hana", demo: null }),
  selectCompany: async (id: string) => { state.selected.push(id); },
}));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  ledgerly: {
    companies: async () => {
      if (state.fail) throw state.fail;
      return { data: [{ id: "a", legal_name: "Abyssinia Coffee" }, { id: "b", legal_name: "East Capital" }] };
    },
  },
}));

const { ApiError } = await import("@/lib/api");
const { POST } = await import("./route");

function post(fields: Record<string, string>, headers: Record<string, string> = { origin: "https://app.evenbooks.net", host: "app.evenbooks.net" }): Request {
  const body = new URLSearchParams(fields);
  return new Request("http://internal:3000/company/switch", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", ...headers } });
}

beforeEach(() => {
  state.token = "t";
  state.selected = [];
  state.fail = null;
});

describe("POST /company/switch", () => {
  it("opens the company asked for on a fresh page, at its overview", async () => {
    const res = await POST(post({ company_id: "b" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(state.selected).toEqual(["b"]);
  });

  it("goes on to a page of this site when one is given, and never to another site", async () => {
    expect((await POST(post({ company_id: "b", next: "/bills/7?tab=history" }))).headers.get("location")).toBe("/bills/7?tab=history");
    for (const next of ["//evil.example", "https://evil.example/", "/\\evil.example", "javascript:alert(1)"]) {
      expect((await POST(post({ company_id: "b", next }))).headers.get("location")).toBe("/");
    }
  });

  it("refuses a post from another site, or with no origin", async () => {
    expect((await POST(post({ company_id: "b" }, { origin: "https://evil.example", host: "app.evenbooks.net" }))).status).toBe(403);
    expect((await POST(post({ company_id: "b" }, { host: "app.evenbooks.net" }))).status).toBe(403);
    expect((await POST(post({ company_id: "b" }, { origin: "null", host: "app.evenbooks.net" }))).status).toBe(403);
    expect(state.selected).toEqual([]);
  });

  it("takes the public host from the proxy when there is one", async () => {
    const res = await POST(post({ company_id: "b" }, { origin: "https://app.evenbooks.net", host: "127.0.0.1:3000", "x-forwarded-host": "app.evenbooks.net" }));
    expect(res.status).toBe(303);
    expect(state.selected).toEqual(["b"]);
  });

  it("never opens a company that is not in the person's own list", async () => {
    const res = await POST(post({ company_id: "someone-elses" }));
    expect(res.headers.get("location")).toBe("/");
    expect(state.selected).toEqual([]);
    await POST(post({}));
    expect(state.selected).toEqual([]);
  });

  it("sends someone signed out, or whose session ended, to sign in", async () => {
    state.token = null;
    expect((await POST(post({ company_id: "b" }))).headers.get("location")).toBe("/sign-in");
    state.token = "t";
    state.fail = new ApiError(401, "Unauthenticated.", {});
    expect((await POST(post({ company_id: "b" }))).headers.get("location")).toBe("/sign-in?reason=ended");
    expect(state.selected).toEqual([]);
  });
});

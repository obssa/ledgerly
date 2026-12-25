import { NextResponse, type NextRequest } from "next/server";
import { CHANGED, COMPANY_HEADER, leftBehind, NOW_HEADER } from "@/lib/companyGuard";

/**
 * Sends anyone without a session to the sign-in page before a page renders. The cookie is only checked for
 * presence here; the API decides whether the token is valid, and a page that gets a 401 back goes to
 * sign-in too (src/lib/data.ts). In demo mode (no LEDGERLY_API_URL) every page is open.
 *
 * One company in a browser (src/lib/companyGuard.ts): a request from a tab still showing another company than the
 * browser's is refused here, before any page renders or any form is saved, and every answer says the browser's company.
 */
export function proxy(request: NextRequest) {
  if (process.env.LEDGERLY_API_URL && !request.cookies.has("ledgerly_token")) {
    return NextResponse.redirect(new URL("/sign-in", publicOrigin(request)));
  }
  const now = request.cookies.get("ledgerly_company")?.value;
  if (leftBehind(request.headers.get(COMPANY_HEADER), now)) {
    return NextResponse.json({ type: CHANGED }, { status: 409, headers: { "Cache-Control": "no-store", [NOW_HEADER]: now ?? "" } });
  }
  const response = NextResponse.next({ request: { headers: withPath(request) } });
  if (now) response.headers.set(NOW_HEADER, now);
  return response;
}

/**
 * The address being shown, for src/lib/data.ts, which never redirects a page to itself. Set here and only here
 * (whatever a browser sent under that name is replaced), and only for page loads: a form's action may come back to
 * its own page on purpose.
 */
export function withPath(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.delete("x-evenbooks-path");
  if (request.method === "GET" && !request.headers.has("next-action")) headers.set("x-evenbooks-path", request.nextUrl.pathname);
  return headers;
}

/**
 * Behind Cloudflare and the host's proxy, request.url carries the server's internal address. LEDGERLY_WEB_URL
 * (shared/web.env on the server) names the public one; without it, the forwarding headers are used.
 */
function publicOrigin(request: NextRequest): string {
  if (process.env.LEDGERLY_WEB_URL) return process.env.LEDGERLY_WEB_URL;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? request.nextUrl.protocol.replace(":", "");
  return host ? `${proto}://${host}` : request.nextUrl.origin;
}

export const config = {
  // Everything except the signed-out pages (Help among them: whoever cannot sign in needs it most), Next.js assets and
  // static files.
  matcher: ["/((?!sign-in|sign-up|forgot-password|reset-password|verify-email|invitation|quote$|invoice$|invoice/pdf$|help$|staff|guide|_next/|favicon\\.ico|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|css|js)$).*)"],
};

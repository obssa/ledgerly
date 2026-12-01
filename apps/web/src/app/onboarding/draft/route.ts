import { ApiError, ledgerly } from "@/lib/api";
import { draftFrom } from "@/lib/onboardingDraft";
import { getSession } from "@/lib/session";

/*
 * Keeps the company set-up form as typed so far (115). A route rather than a Server Function: a Server Function is
 * named by the build, so a tab left open across a release kept failing to save ("check your connection", 1 Dec 2026),
 * while this address never changes. Only this site's own pages may call it (the Origin is checked, as for the logo and
 * attachments); the session decides whose draft it is. The answer is a status only, never text from the request.
 */
export async function PUT(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response(null, { status: 403 });
  const { token } = await getSession();
  if (!token) return new Response(null, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new Response(null, { status: 422 });
  }
  try {
    await ledgerly.saveOnboardingDraft(draftFrom(form), token);
    return new Response(null, { status: 204 });
  } catch (error) {
    // Signed out, or an account that keeps no drafts (the demo), or a value refused: said as such, nothing else.
    if (error instanceof ApiError && [401, 403, 422].includes(error.status)) return new Response(null, { status: error.status });
    return new Response(null, { status: 503 });
  }
}

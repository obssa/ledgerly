import { ApiError, ledgerly } from "@/lib/api";
import { fromThisSite } from "@/lib/companySwitch";
import { samePath } from "@/lib/practice";
import { getSession, selectCompany } from "@/lib/session";

/**
 * Switches the company this browser works in (the switcher, Your companies). A plain form post answered with a
 * redirect, so the browser loads a fresh page: nothing the old company put on screen (an open form, a hidden page, the
 * assistant's answers) is carried into the new one, as a switch inside the page could do (25 Dec 2026).
 *
 * Only this site's own pages may ask (the Origin is checked, as for the set-up draft and attachments), only for a
 * company in the person's own list, and only on to a path of this site (lib/practice samePath). Redirects are
 * relative: behind the host's proxy, request.url carries the server's internal address.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request.headers)) return new Response(null, { status: 403 });
  const { token } = await getSession();
  if (!token) return to("/sign-in");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return to("/");
  }
  const id = typeof form.get("company_id") === "string" ? String(form.get("company_id")) : "";
  let companies;
  try {
    companies = (await ledgerly.companies(token)).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return to("/sign-in?reason=ended");
    return to("/");
  }
  if (!id || !companies.some((c) => c.id === id)) return to("/");
  await selectCompany(id);
  return to(samePath(form.get("next")));
}

function to(path: string): Response {
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
}

import "server-only";
import { ApiError, apiUpload } from "@/lib/api";
import { sendError } from "@/lib/issues";
import { getSession } from "@/lib/session";

/**
 * Report an issue (127): a report, or the reporter's answer, from the page's own script. A route rather than a Server
 * Function, so a screenshot and a voice message of up to 5 MB each pass on as they are. Only this site's pages are
 * taken (the Origin is checked, the session cookie is SameSite=Lax); only the known fields go on to the API, which
 * checks every file by its content, the permission and whose report it is. The answer is JSON with a sentence for the
 * reporter, never the API's own text.
 */
const FIELDS = ["page_path", "page_title", "tab_label", "note", "context", "status", "body", "voice_ms"] as const;
const FILES = ["screenshot", "voice"] as const;

export async function forwardIssue(request: Request, path: string): Promise<Response> {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ error: "Forbidden." }, { status: 403 });
  const { token, companyId } = await getSession();
  if (!token || !companyId) return Response.json({ error: sendError(401, null) }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: sendError(413, null) }, { status: 413 });
  }
  const body = new FormData();
  for (const name of FIELDS) {
    const value = form.get(name);
    if (typeof value === "string" && value !== "") body.append(name, value);
  }
  for (const name of FILES) {
    const file = form.get(name);
    if (file instanceof File && file.size > 0) body.append(name, file, file.name || name);
  }

  try {
    return Response.json(await apiUpload(path, body, { token, companyId }));
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
      return Response.json({ error: sendError(error.status, error.body) }, { status: error.status });
    }
    throw error;
  }
}

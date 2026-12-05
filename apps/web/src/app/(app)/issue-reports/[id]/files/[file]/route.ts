import { ApiError, apiFile } from "@/lib/api";
import { getSession } from "@/lib/session";

/*
 * A screenshot or voice message of one's own report (127), shown on the report's page. The API sends it only to its
 * reporter; this passes it on as a picture or a recording of its own type, never sniffed, cached or run.
 */
const KEPT = ["image/png", "image/jpeg", "image/webp", "audio/webm", "audio/ogg", "audio/mp4"];

export async function GET(_: Request, { params }: { params: Promise<{ id: string; file: string }> }): Promise<Response> {
  const { id, file } = await params;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return new Response("Sign in to open the file.", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(file)) return new Response("Not found.", { status: 404 });
  try {
    const res = await apiFile(`issue-reports/${encodeURIComponent(id)}/files/${encodeURIComponent(file)}`, { token, companyId });
    const type = res.headers.get("content-type") ?? "";
    const kept = KEPT.find((t) => type.startsWith(t)) ?? "application/octet-stream";
    return new Response(res.body, {
      headers: {
        "Content-Type": kept,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
      return new Response("Not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    throw error;
  }
}

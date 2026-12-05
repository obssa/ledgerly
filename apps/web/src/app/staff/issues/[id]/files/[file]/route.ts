import { ApiError } from "@/lib/api";
import { staffFile, staffToken } from "@/lib/staff";

/*
 * A report's screenshot or voice message for the staff console (127). The API checks the staff token and the address;
 * this passes the file on as a picture or a recording of its own type, never sniffed, cached or run.
 */
const KEPT = ["image/png", "image/jpeg", "image/webp", "audio/webm", "audio/ogg", "audio/mp4"];

export async function GET(_: Request, { params }: { params: Promise<{ id: string; file: string }> }): Promise<Response> {
  const token = await staffToken();
  if (!token) return new Response("Sign in as staff.", { status: 401 });
  const { id, file } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(file)) return new Response("Not found.", { status: 404 });
  try {
    const res = await staffFile(token, `staff/issues/${encodeURIComponent(id)}/files/${encodeURIComponent(file)}`);
    const type = res.headers.get("content-type") ?? "";
    return new Response(res.body, {
      headers: {
        "Content-Type": KEPT.find((t) => type.startsWith(t)) ?? "application/octet-stream",
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) return new Response("Not found.", { status: 404 });
    throw error;
  }
}

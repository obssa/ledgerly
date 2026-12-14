import { ApiError, apiFile } from "@/lib/api";
import { getSession } from "@/lib/session";
import { deliveryNoteRefusal } from "@/lib/deliveryNotes";

/**
 * 153: a delivery note on paper (no prices), opened in the browser to print: for a posted invoice or cash sale, or a
 * delivery note (DN-). The API builds it from the company's own records and checks who may see it; this passes it on.
 */
export async function deliveryNoteFile(path: string, id: string): Promise<Response> {
  const text = (said: string, status: number) => new Response(said, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const { token, companyId } = await getSession();
  if (!token || !companyId) return text("Sign in to print the delivery note.", 401);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return text("Not found.", 404);
  try {
    const file = await apiFile(path, { token, companyId });
    const disposition = file.headers.get("content-disposition") ?? "";
    const name = /filename="?([A-Za-z0-9._-]+\.pdf)"?/.exec(disposition)?.[1] ?? "delivery-note.pdf";
    return new Response(file.body, {
      // Inline: it opens in a tab of its own, to print or save.
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) return text(deliveryNoteRefusal(error.status, error.body), error.status);
    throw error;
  }
}

import { ApiError, apiFile } from "@/lib/api";
import { getSession } from "@/lib/session";
import { fileNameOf } from "@/lib/documentPdf";

/**
 * A document on paper (invoice, credit note, quote, sales order, purchase order, receipt, delivery note), as the API prints it. The
 * API builds it from the company's own records and checks who may see it; this passes it on. `?view=1` opens it in a
 * tab of its own to print (Print), otherwise it is saved (Download PDF).
 */
export async function documentFile(request: Request, path: string, id: string, what: string): Promise<Response> {
  const text = (said: string, status: number) => new Response(said, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const { token, companyId } = await getSession();
  if (!token || !companyId) return text(`Sign in to print the ${what}.`, 401);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return text("Not found.", 404);
  const view = new URL(request.url).searchParams.get("view") === "1";
  try {
    const file = await apiFile(path, { token, companyId });
    const name = fileNameOf(file.headers.get("content-disposition"), what);
    return new Response(file.body, {
      headers: {
        "Content-Type": "application/pdf", "Content-Disposition": `${view ? "inline" : "attachment"}; filename="${name}"`,
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
      return text(error.status === 404 ? "Not found." : `Your role cannot open this ${what}.`, error.status);
    }
    throw error;
  }
}


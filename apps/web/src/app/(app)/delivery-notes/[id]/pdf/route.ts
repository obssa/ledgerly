import { documentFile } from "@/lib/documentFile";

/*
 * A delivery note (DN-) on paper: what left on it, ordered, delivered and outstanding, its load; no prices or cost; a
 * void one marked VOID. ?view=1 opens it to print, otherwise it is saved. Printing moves and posts nothing. The API
 * builds it and checks who may see it (invoices.view).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return documentFile(request, `delivery-notes/${encodeURIComponent(id)}/pdf`, id, "delivery note");
}

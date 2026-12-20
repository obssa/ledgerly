import { documentFile } from "@/lib/documentFile";

/* The cash sale on paper, as a sales receipt (DocumentPdf in the API): ?view=1 opens it to print, otherwise it is saved. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return documentFile(request, `sales-receipts/${encodeURIComponent(id)}/pdf`, id, "receipt");
}

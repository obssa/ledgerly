import { documentFile } from "@/lib/documentFile";

/* The sales order on paper (DocumentPdf in the API): ?view=1 opens it to print, otherwise it is saved. A draft is marked DRAFT. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return documentFile(request, `sales-orders/${encodeURIComponent(id)}/pdf`, id, "sales order");
}

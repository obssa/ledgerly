import { documentFile } from "@/lib/documentFile";

/* A payment received on paper, as a payment receipt (PaymentReceiptPdf in the API): ?view=1 opens it to print, otherwise it is saved. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return documentFile(request, `payments-received/${encodeURIComponent(id)}/pdf`, id, "receipt");
}

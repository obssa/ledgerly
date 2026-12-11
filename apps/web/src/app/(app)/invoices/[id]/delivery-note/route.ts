import { deliveryNoteFile } from "@/lib/deliveryNoteFile";

/*
 * 153: a delivery note for a posted invoice, on paper: its goods, no prices. It moves and posts nothing (the invoice took
 * its stock out). The API builds it and checks who may see it (invoices.view).
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return deliveryNoteFile(`invoices/${encodeURIComponent(id)}/delivery-note.pdf`, id);
}

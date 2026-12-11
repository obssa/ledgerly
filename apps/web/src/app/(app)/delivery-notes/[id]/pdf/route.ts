import { deliveryNoteFile } from "@/lib/deliveryNoteFile";

/*
 * 153: a delivery note (DN-) on paper: what left on it, no prices or cost; a void one marked VOID. Printing moves and
 * posts nothing. The API builds it and checks who may see it (invoices.view).
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return deliveryNoteFile(`delivery-notes/${encodeURIComponent(id)}/pdf`, id);
}

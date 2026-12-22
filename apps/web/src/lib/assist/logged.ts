import "server-only";
import { ledgerly } from "@/lib/api";
import { PREPARED_FIELD } from "./prepared";

/** The records the assistant prepares, as the API names them. */
export type PreparedKind = "invoice" | "bill" | "expense" | "quote" | "sales_order" | "journal_entry" | "customer" | "supplier" | "product";

/**
 * After a new record is saved from a form the assistant filled in: logged as prepared with the assistant, once, on
 * the record's own history. The API is sent the record's kind and id only, finds it among this company's records,
 * and checks that this person has just saved it; nothing the person typed to the assistant goes with it.
 *
 * It never stands in the way of a save: the record is saved already, and whatever goes wrong here is left at that.
 */
export async function preparedWithAssistant(form: FormData, kind: PreparedKind, id: string | null | undefined, ctx: { token: string; companyId: string }): Promise<void> {
  if (form.get(PREPARED_FIELD) !== "1" || !id) return;
  try {
    await ledgerly.assistPrepared(kind, id, ctx);
  } catch {
    // Switched off since the form opened, a role that may not see what it saved, the API away: the save stands.
  }
}

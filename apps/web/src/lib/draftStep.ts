import "server-only";
import { ledgerly, type DraftKind, type PostedDraft, type TransactionDraftDetail } from "./api";
import { text } from "./forms";

type Ctx = { token: string; companyId: string };

/**
 * Save draft on the forms whose documents cannot hold one (138, E2), done for a form's post action with the body it
 * built (the payload):
 *  - Save draft (intent=draft): kept as a new draft, or over the one reopened (draft_id, read at draft_version);
 *  - posting a reopened draft: the draft is saved as the form stands and posted through the form's own endpoint, in
 *    one step, and is gone;
 *  - otherwise null: the form posts as it always did.
 */
export async function draftStep(kind: DraftKind, form: FormData, body: Record<string, unknown>, ctx: Ctx):
  Promise<{ saved: TransactionDraftDetail } | { posted: PostedDraft } | null> {
  const id = text(form, "draft_id") ?? null;
  const version = Number(text(form, "draft_version"));
  const lock = Number.isInteger(version) && version > 0 ? { lock_version: version } : {};
  if (form.get("intent") === "draft") {
    return { saved: await ledgerly.saveTransactionDraft(id, id ? { payload: body, ...lock } : { kind, payload: body }, ctx) };
  }
  if (id) return { posted: await ledgerly.postTransactionDraft(id, { payload: body, ...lock }, ctx) };
  return null;
}

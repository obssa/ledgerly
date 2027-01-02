import "server-only";
import { redirect } from "next/navigation";
import { aboveApprovalLimit } from "./refusedPosting";
import { keepRefusal } from "./session";

type Failed = { status?: unknown } | null | undefined;

/**
 * The second half of a save that posts (Save and close, Save and new), the same for every document: the draft is
 * saved, now it is posted. What comes back is the flag for the address of the page that opens, never text:
 *
 *   ""            posted;
 *   "posted=0"    refused (a closed period, a rule of the books, a role that may not post): the draft stays, and why is
 *                 kept five minutes for its page (lib/session keepRefusal);
 *   "posted=sent" above its maker's approval limit, and sent for approval in the same step (`sendForApproval`, for the
 *                 documents that can wait for approval; an expense or a cash sale has no such step and stays a draft).
 *
 * Call it from a Server Function only: it sets a cookie.
 */
export async function postSaved(id: string, post: () => Promise<unknown>, sendForApproval?: () => Promise<unknown>): Promise<"" | "posted=0" | "posted=sent"> {
  try {
    await post();
    return "";
  } catch (error) {
    if ((error as Failed)?.status === 401) redirect("/sign-in");
    if (sendForApproval && aboveApprovalLimit(error)) {
      try {
        await sendForApproval();
        return "posted=sent";
      } catch (second) {
        if ((second as Failed)?.status === 401) redirect("/sign-in");
        // Not sent either: the draft's page says why it was not posted, and offers both again.
      }
    }
    await keepRefusal(id, error);
    return "posted=0";
  }
}

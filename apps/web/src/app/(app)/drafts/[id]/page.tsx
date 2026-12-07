import { notFound, redirect } from "next/navigation";
import { getTransactionDraft } from "@/lib/data";
import { reopenHref } from "@/lib/transactionDrafts";

export const metadata = { title: "Draft" };

/** E2: a draft opens in its own form (a payment for its customer, a refund on what it refunds), filled in as saved. */
export default async function OpenDraftPage({ params }: PageProps<"/drafts/[id]">) {
  const { id } = await params;
  const draft = await getTransactionDraft(id);
  if (!draft) notFound();
  redirect(reopenHref(draft));
}

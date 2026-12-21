import { notFound, redirect } from "next/navigation";
import { Card, PageTitle } from "@/components/ui";
import { getExpenseClaim, getExpenseClaims } from "@/lib/data";
import { ClaimForm } from "../../ClaimForms";

export const metadata = { title: "Change expense claim" };

/** 163: a draft claim changed by the one who made it, before it is sent for approval. Once sent, it goes back to its page. */
export default async function EditExpenseClaimPage({ params }: PageProps<"/expense-claims/[id]/edit">) {
  const { id } = await params;
  const [claim, claims] = await Promise.all([getExpenseClaim(id), getExpenseClaims()]);
  if (!claim) notFound();
  if (!claims) redirect("/no-access");
  if (!claim.can?.edit) redirect(`/expense-claims/${encodeURIComponent(claim.id)}`);
  return (
    <>
      <PageTitle title="Change expense claim" />
      <Card className="max-w-[900px]" label="Change expense claim">
        <ClaimForm accounts={claims.options.accounts} above={claims.options.accounts_above} taxRates={claims.options.tax_rates} kinds={claims.options.kinds} claim={claim} />
      </Card>
    </>
  );
}

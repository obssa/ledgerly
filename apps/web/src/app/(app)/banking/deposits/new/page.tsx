import { PageTitle, Pill } from "@/components/ui";
import { getBankDepositOptions, getTransactionDraft } from "@/lib/data";
import { DepositForm } from "../DepositForm";

export const metadata = { title: "Bank deposit" };

/**
 * A bank deposit: payments waiting in undeposited funds and other money, banked together (131). With ?draft=, a deposit
 * saved as a draft (E2) opens again as it was saved.
 */
export default async function NewBankDepositPage({ searchParams }: PageProps<"/banking/deposits/new">) {
  const q = await searchParams;
  const [options, found] = await Promise.all([getBankDepositOptions(), typeof q.draft === "string" ? getTransactionDraft(q.draft) : null]);
  const draft = found?.kind === "deposit" ? found : null;
  const saved = typeof q.saved === "string" && /^\d{1,9}$/.test(q.saved) ? q.saved : null;

  return (
    <>
      <PageTitle title={draft ? <>Bank deposit <Pill>Draft</Pill></> : "Bank deposit"} />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p>
        : !options.can.create ? <p className="text-[14px] text-muted">Your role cannot make deposits.</p>
          : <DepositForm key={draft ? `draft-${draft.id}` : saved ?? "new"} options={options} saved={saved} draft={draft} />}
    </>
  );
}

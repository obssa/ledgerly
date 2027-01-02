import { PageTitle, Pill } from "@/components/ui";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { getBankDepositOptions, getCompanyDay, getTransactionDraft } from "@/lib/data";
import { trackedColumns } from "@/lib/trackedColumns";
import { DepositForm } from "../DepositForm";

export const metadata = { title: "Bank deposit" };

/**
 * A bank deposit: payments waiting in undeposited funds and other money, banked together (131). With ?draft=, a deposit
 * saved as a draft (E2) opens again as it was saved. Customize, in the title row, opens the class, location and project
 * columns of its lines (Settings › Forms, 2 Jan 2027); one turned off is not on the form.
 */
export default async function NewBankDepositPage({ searchParams }: PageProps<"/banking/deposits/new">) {
  const q = await searchParams;
  const [options, found, day] = await Promise.all([getBankDepositOptions(), typeof q.draft === "string" ? getTransactionDraft(q.draft) : null, getCompanyDay()]);
  const draft = found?.kind === "deposit" ? found : null;
  const saved = typeof q.saved === "string" && /^\d{1,9}$/.test(q.saved) ? q.saved : null;

  return (
    <>
      <PageTitle title={draft ? <>Bank deposit <Pill>Draft</Pill></> : "Bank deposit"} actions={options?.can.create ? <CustomizeFormLink section="form-columns" /> : undefined} />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p>
        : !options.can.create ? <p className="text-[14px] text-muted">Your role cannot make deposits.</p>
          : <DepositForm key={draft ? `draft-${draft.id}` : saved ?? "new"} options={options} saved={saved} draft={draft}
            columns={trackedColumns(day.formContent, "bank_deposit")} />}
    </>
  );
}

import { AccountOptions } from "@/components/AccountOptions";
import type { NamedAccount } from "@/lib/accountTree";

/**
 * The Paid from list of a supplier's payment: the bank, wallet and cash accounts, then, apart, the other accounts an
 * owner or admin marked as able to pay bills. With none marked, the list is as it always was.
 */
export function PayingAccountOptions<T extends NamedAccount & { bank: boolean }>({ accounts, above, label }: {
  accounts: T[]; above?: NamedAccount[]; label?: (a: T & { depth: number }) => string;
}) {
  const money = accounts.filter((a) => a.bank);
  const others = accounts.filter((a) => !a.bank);
  if (others.length === 0) return <AccountOptions accounts={money} all={above} label={label} />;
  return (
    <>
      <optgroup label="Bank, wallet and cash"><AccountOptions accounts={money} all={above} label={label} /></optgroup>
      <optgroup label="Other accounts that can pay bills"><AccountOptions accounts={others} all={above} label={label} /></optgroup>
    </>
  );
}

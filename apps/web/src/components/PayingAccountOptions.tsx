import { AccountOptions } from "@/components/AccountOptions";
import type { NamedAccount } from "@/lib/accountTree";

/**
 * The Paid from list of a supplier's payment: the bank, wallet and cash accounts, then, apart, the other accounts an
 * owner or admin marked as able to pay bills. With none marked, the list is as it always was. Those listed but not
 * choosable (kept in another currency) are greyed, with why (`refused`) and a transfer from them.
 */
export function PayingAccountOptions<T extends NamedAccount & { bank: boolean }>({ accounts, above, label, refused }: {
  accounts: T[]; above?: NamedAccount[]; label?: (a: T & { depth: number }) => string; refused?: Record<string, string | undefined>;
}) {
  const money = accounts.filter((a) => a.bank);
  const others = accounts.filter((a) => !a.bank);
  if (others.length === 0) return <AccountOptions accounts={money} all={above} label={label} refused={refused} transfers />;
  return (
    <>
      <optgroup label="Bank, wallet and cash"><AccountOptions accounts={money} all={above} label={label} refused={refused} transfers /></optgroup>
      <optgroup label="Other accounts that can pay bills"><AccountOptions accounts={others} all={above} label={label} refused={refused} transfers /></optgroup>
    </>
  );
}

import { Segmented } from "@/components/ui";

export type AccountView = "register" | "statement" | "reconcile" | "cheques" | "petty" | "counts" | "details";

/**
 * The pages of one money account, as tabs: its register, the statement lines to review, reconciling, (for a bank
 * account) cheques, (for cash) petty cash and cash counts, and its details. Undeposited funds has only its register,
 * so no tabs. Petty cash, cash counts and details are views of the register's page (?tab=).
 */
export function AccountTabs({ id, current, kind }: { id: string; current: AccountView; kind?: string }) {
  if (kind === "undeposited_funds") return null;
  const base = `/banking/${encodeURIComponent(id)}`;
  const items = [
    { key: "register", href: base, label: "Register", active: current === "register" },
    { key: "statement", href: `${base}/statement`, label: "Statement lines", active: current === "statement" },
    { key: "reconcile", href: `${base}/reconcile`, label: "Reconcile", active: current === "reconcile" },
    ...(kind === undefined || kind === "bank" ? [{ key: "cheques", href: `${base}/cheques`, label: "Cheques", active: current === "cheques" }] : []),
    ...(kind === "cash" ? [
      { key: "petty", href: `${base}?tab=petty`, label: "Petty cash", active: current === "petty" },
      { key: "counts", href: `${base}?tab=counts`, label: "Cash counts", active: current === "counts" },
    ] : []),
    { key: "details", href: `${base}?tab=details`, label: "Details", active: current === "details" },
  ];
  return <Segmented label="This account" items={items} />;
}

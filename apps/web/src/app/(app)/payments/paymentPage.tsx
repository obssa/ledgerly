import type { ReactNode } from "react";
import { OpenAction } from "@/components/document/ActionDialog";
import { ASK_ADMIN, type FixOption } from "@/components/document/FixOptions";
import type { Summary } from "@/lib/documentActions";

/*
 * What the pages of a payment received, a payment made and a refund share: the figures beside it, and the ways to put
 * it right in its Fix a mistake pop-up.
 */

type Money = { amount: string; unallocated?: string; withholding?: string; fee?: string; status: string };

/** The amount, large, and under it what is not applied yet, the tax withheld and the bank's fee, when there are any. */
export function paymentRows(p: Money, label: string): Summary {
  const rows: Summary["rows"] = [];
  if (p.unallocated && Number(p.unallocated) !== 0) rows.push({ label: "Not applied yet", amount: p.unallocated });
  if (p.withholding && Number(p.withholding) !== 0) rows.push({ label: "Tax withheld", amount: p.withholding });
  if (p.fee && Number(p.fee) !== 0) rows.push({ label: "Bank fee", amount: p.fee });
  return { open: { label, amount: p.amount }, rows, idle: p.status === "reversed" ? "reversed" : null, total: p.amount };
}

/** Edit it in place with a reason (147), or why it cannot be; and reverse it, when it should not stand at all. */
export function paymentFixes({ noun, canCorrect, blocked, canReverse, editButton, changes, reverse }: {
  noun: "payment" | "refund";
  canCorrect: boolean;
  blocked?: string | null;
  canReverse: boolean;
  editButton: ReactNode;
  /** What an edit can change. */
  changes: string;
  /** When reversing is the way, and what it does. */
  reverse: string;
}): (FixOption | false)[] {
  return [
    canCorrect
      ? { title: `Edit this ${noun}`, action: editButton, text: `${changes} Say why, and save. The ${noun} keeps its number and shows the new figures; the version before stays in its Activity.` }
      : blocked ? { title: `This ${noun} cannot be edited as it is`, text: blocked }
      : { title: `Edit this ${noun}`, text: ASK_ADMIN(noun) },
    canReverse && { title: `Reverse the ${noun}`, action: <OpenAction name="reverse">Reverse</OpenAction>, text: reverse },
  ];
}

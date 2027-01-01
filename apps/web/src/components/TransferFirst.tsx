"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/Link";
import { greyedCurrencies, transferHref } from "@/lib/transferFirst";

/**
 * Under a Paid from list with accounts greyed for their currency (1 Jan 2027): how to pay from one all the same, with a
 * link to the transfer. Said here as well as in the list, for a phone (its own list shows no reason) and the keyboard.
 * The transfer opens in a new tab, so the payment stays as it is; back on this tab, the balances are read again.
 */
export function TransferFirst({ accounts, refused, base, to }: {
  accounts: readonly { id: string; currency?: string | null }[]; refused: Record<string, string | undefined>; base: string;
  /** The account chosen now: where the money is wanted. */
  to?: string;
}) {
  const router = useRouter();
  useEffect(() => {
    let left = false;
    // The list's own link (SearchableSelects) is outside this form, so any link marked as one counts.
    const onClick = (e: MouseEvent) => { if (e.target instanceof Element && e.target.closest("a[data-transfer-first]")) left = true; };
    const onBack = () => {
      if (!left || document.visibilityState !== "visible") return;
      left = false;
      router.refresh();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [router]);

  const held = greyedCurrencies(accounts, refused, base);
  if (!held) return null;
  const greyed = accounts.filter((a) => refused[a.id]);
  return (
    <p className="mt-1.5 text-[13px] text-muted" data-transfer-note="">
      Paying from {/^[AEIO]/.test(held) ? "an" : "a"} {held} account?{" "}
      <Link href={transferHref(greyed.length === 1 ? greyed[0].id : null, to)} target="_blank" data-transfer-first="" className="font-semibold text-brand hover:underline">Transfer the money first</Link>
    </p>
  );
}

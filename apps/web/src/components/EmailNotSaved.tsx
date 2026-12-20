import { savedEmailIfOther, splitEmails } from "@/lib/invoice";

/**
 * Said under a To box when the email goes somewhere other than the address saved on the customer: where it goes, and
 * that the customer's record keeps its own address. Nothing when it is the saved address, or none is saved.
 */
export function EmailNotSaved({ typed, saved, name, what }: { typed: string; saved: string | null | undefined; name: string; what: string }) {
  const other = savedEmailIfOther(typed, saved);
  if (!other) return null;
  return (
    <p role="note" className="mt-1.5 rounded-lg bg-warn-tint px-3 py-2 text-[12.5px] leading-snug">
      This is not the email saved for {name || "this customer"} (<span className="font-semibold">{other}</span>). This {what} goes to{" "}
      <span className="font-semibold">{splitEmails(typed).join(", ")}</span>. The saved email stays as it is.
    </p>
  );
}

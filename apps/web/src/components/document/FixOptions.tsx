import type { ReactNode } from "react";

export type FixOption = { title: string; text: ReactNode; action?: ReactNode };

/**
 * "Fix a mistake" in its pop-up: the ways to put this document right in the state it is in (edit it, credit it, void
 * it), each with what it does, and the button that does it when this member may.
 */
export function FixOptions({ options }: { options: (FixOption | false | null | undefined)[] }) {
  return (
    <ul className="grid gap-2">
      {options.filter((o): o is FixOption => Boolean(o)).map((o) => (
        <li key={o.title} className="rounded-xl border border-line-soft p-3">
          <div className="text-[13.5px] font-semibold">{o.title}</div>
          <p className="mt-0.5 text-[13px] text-muted">{o.text}</p>
          {o.action && <div className="mt-2">{o.action}</div>}
        </li>
      ))}
    </ul>
  );
}

/** What a member without the right to edit a posted document is told, in place of the Edit button. */
export const ASK_ADMIN = (noun: string) =>
  `Only an Owner, Admin, Accountant or Bookkeeper, or a custom role with "Edit posted invoices and bills", can edit a posted ${noun}. Ask your admin.`;

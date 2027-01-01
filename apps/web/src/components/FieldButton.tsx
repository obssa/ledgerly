import type { ReactNode } from "react";

/**
 * A button in a row of labelled fields: level with the fields, not with their labels. The row lines its cells up at
 * the top, so that a field with a hint or a balance under it stays level with the others (1 Jan 2027); the button then
 * needs the height of a label over it. On a phone, where the fields are one under the other, it has none.
 */
export function FieldButton({ children }: { children: ReactNode }) {
  return (
    <div>
      <span aria-hidden="true" className="field-label invisible max-sm:hidden">&nbsp;</span>
      {children}
    </div>
  );
}

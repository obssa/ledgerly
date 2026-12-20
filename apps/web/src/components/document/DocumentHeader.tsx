import type { ReactNode } from "react";
import { PageCrumbs } from "@/components/app-shell/PageCrumbs";
import { ConfirmLink } from "@/components/ConfirmEdit";
import type { EditWarning } from "@/lib/editWarnings";
import type { MenuGroup } from "@/lib/documentActions";
import { AllInOne, MENU_ITEM, Menus } from "./DocumentMenu";
import { DocumentNotice } from "./DocumentNotice";
import { StickyBar } from "./StickyBar";

/**
 * The head of a document's page (an invoice, a bill): where it is in the menu, what it is and its number, its status,
 * and everything that can be done with it in one row. The row has one main button, the thing most people came to do
 * (Receive payment, Pay this bill, Approve and post), Edit, and short menus for the rest (Send, Print, More), each
 * item opening a pop-up or a page. It stays in sight while the page scrolls.
 *
 * On a phone the same buttons are a bar at the foot of the screen: the main button, and one Actions menu holding
 * Edit and every menu under its own heading. Only the title is printed.
 */
export function DocumentHeader({ crumbs, title, status, note, primary, edit, menus = [] }: {
  crumbs?: ReactNode | ReactNode[];
  /** "Invoice INV-0042": the words and the number. */
  title: ReactNode;
  /** The status, as a Pill. Not printed. */
  status?: ReactNode;
  /** Small, after the status: a second number the document is known by ("Ref BILL-0042"). */
  note?: ReactNode;
  /** The main button, or the two of a decision (Reject, Approve and post). Leave out when there is nothing to do. */
  primary?: ReactNode;
  /** Edit: asked about first when the document is reconciled, matched or in closed books (ConfirmLink). */
  edit?: { href: string; label: string; warnings?: readonly EditWarning[] | null } | null;
  menus?: MenuGroup[];
}) {
  const acts = Boolean(primary) || Boolean(edit) || menus.length > 0;
  return (
    <>
      <div className="mt-2"><PageCrumbs trail={crumbs} /></div>
      <StickyBar>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h1 className="min-w-0 text-[24px] font-bold leading-tight tracking-[-0.02em]">
            {title}{status ? <> <span className="inline-block align-middle print:hidden">{status}</span></> : null}
            {note ? <span className="ml-2 align-middle text-[13px] font-normal tracking-normal text-muted">{note}</span> : null}
          </h1>
          {acts && (
            // data-sticky-actions: the Report an issue button stands clear of a bar at the foot of the screen.
            <div data-sticky-actions="" className="flex items-center gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-line max-md:bg-surface max-md:px-4 max-md:py-2.5 max-md:shadow-[0_-8px_20px_-14px_rgba(12,36,32,0.35)] print:hidden">
              <div className="hidden items-center gap-2 md:flex">
                {edit && <ConfirmLink href={edit.href} warnings={edit.warnings} className="btn">{edit.label}</ConfirmLink>}
                <Menus groups={menus} />
              </div>
              {(edit || menus.length > 0) && (
                <div className="md:hidden">
                  <AllInOne groups={menus} first={edit ? <ConfirmLink href={edit.href} warnings={edit.warnings} className={MENU_ITEM}>{edit.label}</ConfirmLink> : undefined} />
                </div>
              )}
              {/* On a phone the main button stands at the far end of the bar, under the thumb. */}
              {primary && <div className="flex items-center gap-2 max-md:ml-auto max-md:min-w-0">{primary}</div>}
            </div>
          )}
        </div>
      </StickyBar>
      <DocumentNotice />
    </>
  );
}

/** Room at the foot of the page for the phone's action bar, so the last lines are not behind it: put last on the page. */
export function BarSpace() {
  return <div aria-hidden="true" className="h-10 md:hidden print:hidden" />;
}

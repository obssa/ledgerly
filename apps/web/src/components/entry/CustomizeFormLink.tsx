import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";

/**
 * Customize this form: which fields the sales and purchase forms show, in Settings › Forms. It stands in the page's
 * title row, on the right (PageTitle `actions`), on every page of the shared document form (InvoiceForm): invoices,
 * quotes, sales orders, cash sales, bills, expenses and purchase orders, new and edited (28 Dec 2026). On a phone it
 * goes under the title; from a tablet up it stays in the form's title bar as the form scrolls. Anyone may open the
 * page; whoever cannot change settings sees them without the means to change them.
 *
 * The bank deposit and the journal entry have it too (2 Jan 2027), opening at their own part of that page
 * (`section="form-columns"`): the class, location and project columns of their lines.
 */
export function CustomizeFormLink({ section = "form-content" }: { section?: "form-content" | "form-columns" }) {
  return (
    <Link href={`/settings/forms#${section}`} className="btn print:hidden">
      <Icon name="settings" className="size-4" /> Customize this form
    </Link>
  );
}

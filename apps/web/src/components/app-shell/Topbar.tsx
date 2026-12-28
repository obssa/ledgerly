import { Suspense, type ReactNode } from "react";
import { CommandPalette } from "./CommandPalette";
import { DismissMenus } from "./DismissMenus";
import { EntryClose } from "@/components/entry/EntryShell";
import { MenuButton } from "./Sidebar";
import { NewMenu, SectionTabs } from "./SectionNav";
import { InstallButton } from "@/components/InstallApp";

/**
 * The bar over every page: the company being worked in, the search that opens anything (Ctrl+K), Install app (components/InstallApp), Help (the assistant, components/assist),
 * the "+ New" menu and who is signed in; under it,
 * the tabs of the section being worked in. Where you are is the one breadcrumb under the tabs (PageTitle, PageCrumbs).
 */
export function Topbar({ user, company, help }: { user: ReactNode; company?: ReactNode; help?: ReactNode }) {
  return (
    <div className="print:hidden">
      <header className="flex flex-wrap items-center gap-3">
        <MenuButton />
        {/* The company being worked in, and the switcher: here from a laptop up, in the phone menu below that. */}
        <div className="hidden min-w-0 flex-1 md:block">{company && <div className="hidden lg:block">{company}</div>}</div>
        <div className="order-last w-full md:order-none md:w-[min(420px,40vw)]">
          <CommandPalette />
        </div>
        <div className="ml-auto flex items-center gap-2 md:ml-0">
          <InstallButton />
          {help}
          <NewMenu />
          {user}
          {/* While a form fills the window (an entry page): Close, at the top right, back to where it was opened from. It
              reads the address, so it comes after the page is drawn. */}
          <Suspense fallback={null}>
            <EntryClose />
          </Suspense>
        </div>
      </header>
      <SectionTabs />
      <DismissMenus />
    </div>
  );
}

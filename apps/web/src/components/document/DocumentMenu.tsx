import { Fragment, type ReactNode } from "react";
import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";
import type { MenuGroup, MenuItem } from "@/lib/documentActions";
import { OpenAction } from "./ActionDialog";
import { PrintPage } from "./PrintPage";

/** One row of a menu: as tall as a finger needs, the whole row its target. */
export const MENU_ITEM = "flex min-h-9 w-full cursor-pointer items-center rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-ink no-underline hover:bg-canvas";
const DANGER = "!text-bad hover:!bg-bad-tint";

function Item({ item }: { item: MenuItem }) {
  switch (item.kind) {
    case "link":
      // A file, or a page that opens beside this one, is a plain link: the app's own link would try to load it as a page.
      return item.newTab || item.download
        ? <a href={item.href} className={MENU_ITEM} {...(item.newTab ? { target: "_blank", rel: "noopener" } : {})}>{item.label}</a>
        : <Link href={item.href} className={MENU_ITEM}>{item.label}</Link>;
    case "action":
      return <OpenAction name={item.name} className={`${MENU_ITEM} ${item.danger ? DANGER : ""}`}>{item.label}</OpenAction>;
    case "print":
      return <PrintPage title={item.title} className={MENU_ITEM}>{item.label}</PrintPage>;
    case "note":
      return <p className="px-2.5 py-2 text-[12.5px] text-muted">{item.text}</p>;
  }
}

/** The items of one menu. What cannot be taken back lightly (Void) stands last, under a line of its own. */
export function MenuItems({ items }: { items: MenuItem[] }) {
  return (
    <>
      {items.map((item, i) => {
        const danger = item.kind === "action" && item.danger;
        return (
          <Fragment key={`${item.kind}-${"label" in item ? item.label : i}`}>
            {danger && i > 0 && <div aria-hidden="true" className="my-1 border-t border-line-soft" />}
            <Item item={item} />
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * A drop-down menu: a button that opens a short list. A <details>, as the top bar's menus are, so it opens without
 * the page's JavaScript; a click anywhere else or Escape closes it (components/app-shell/DismissMenus). `up` for a
 * menu in a bar at the foot of the screen: its list opens over the bar, never below the screen. `assist` names its
 * button for the assistant's guided tours (data-assist="menu-more").
 */
export function Menu({ label, up = false, align = "right", assist, children }: { label: ReactNode; up?: boolean; align?: "left" | "right"; assist?: string; children: ReactNode }) {
  return (
    <details data-menu="" className="group relative">
      <summary data-assist={assist} className="btn cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        {label}
        <Icon name="chevron" className={`size-3.5 text-muted ${up ? "-rotate-90 group-open:rotate-90" : "rotate-90 group-open:-rotate-90"}`} />
      </summary>
      <div className={`absolute z-40 max-h-[min(70dvh,480px)] w-[min(17rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-[0_16px_48px_rgba(12,36,32,0.18)] motion-safe:animate-[pop-in_140ms_ease-out] ${align === "left" ? "left-0" : "right-0"} ${up ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"}`}>
        {children}
      </div>
    </details>
  );
}

/** Each menu as its own button (Send, Print, More): from a tablet's width up. */
export function Menus({ groups }: { groups: MenuGroup[] }) {
  return <>{groups.map((g) => <Menu key={g.label} label={g.label} assist={`menu-${g.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}><MenuItems items={g.items} /></Menu>)}</>;
}

/** Every menu in one, under its own heading: the single Actions button of a phone. `first` is drawn above them (Edit). */
export function AllInOne({ groups, first }: { groups: MenuGroup[]; first?: ReactNode }) {
  return (
    <Menu label="Actions" up align="left" assist="menu-actions">
      {first}
      {groups.map((g, i) => (
        <Fragment key={g.label}>
          {(i > 0 || Boolean(first)) && <div aria-hidden="true" className="my-1 border-t border-line-soft" />}
          <p className="px-2.5 pb-0.5 pt-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-muted">{g.label}</p>
          <MenuItems items={g.items} />
        </Fragment>
      ))}
    </Menu>
  );
}

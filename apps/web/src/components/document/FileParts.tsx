import type { ReactNode } from "react";

/* The parts every file control is drawn from (FilePicker, AttachFiles), so they look and behave as one. */

const icon = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/** An arrow into a tray: choosing a file to send. */
export function UploadIcon({ className = "size-[18px]" }: { className?: string }) {
  return <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} {...icon}><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>;
}

/** A sheet with a folded corner; a picture has a hill and a sun in it. */
export function FileIcon({ picture = false, className = "size-[18px]" }: { picture?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} {...icon}>
      {picture
        ? <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 16l4.5-4.5 4 4L15 13l5 5M15.5 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" />
        : <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4" />}
    </svg>
  );
}

/** Whether a file is a picture, by its type or, when the browser gives none, its ending. */
export function isPicture(file: { name: string; type?: string }): boolean {
  return (file.type ?? "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
}

/** The frame files are dropped on: dashed at rest, the brand's colour while a file is held over it. */
export function dropZoneClass(over: boolean, disabled = false): string {
  return `rounded-xl border-2 border-dashed px-3.5 py-3 transition-colors ${disabled ? "border-line bg-canvas opacity-70" : over ? "border-brand bg-brand-tint" : "border-[#c9d3ce] bg-canvas/60 hover:border-[#9fb0a9]"}`;
}

/**
 * One file as a chip: what it is, its name and size, and what is happening to it. `problem` in red (it will not be
 * sent, or was refused); `progress` (0 to 1) as a bar while it goes. `action` is the button at its end (Remove).
 */
export function FileChip({ name, size, picture, problem, progress, href, action }: {
  name: string; size: string; picture: boolean; problem?: string | null; progress?: number | null; href?: string; action?: ReactNode;
}) {
  const sending = typeof progress === "number";
  return (
    <li className={`relative flex min-w-0 items-center gap-2.5 overflow-hidden rounded-[10px] border px-2.5 py-1.5 text-[13px] ${problem ? "border-[#f3b5ae] bg-bad-tint/50" : "border-line bg-surface"}`}>
      <span className={problem ? "text-bad" : "text-muted"}><FileIcon picture={picture} /></span>
      <span className="min-w-0 flex-1">
        {href
          ? <a href={href} className="block truncate font-semibold text-brand hover:underline" title={name}>{name}</a>
          : <span className="block truncate font-semibold" title={name}>{name}</span>}
        <span className={`block truncate text-[12px] ${problem ? "font-semibold text-bad" : "text-muted"}`}>
          {problem ?? (sending ? `Sending… ${Math.round((progress ?? 0) * 100)}%` : size)}
        </span>
      </span>
      {action}
      {sending && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-line-soft">
          <span className="block h-full bg-brand transition-[width] duration-150" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
        </span>
      )}
    </li>
  );
}

/** The small button at the end of a chip. 28px square: a target a finger finds (WCAG 2.2, 24px at least). */
export const CHIP_BUTTON = "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";

export function CrossIcon() {
  return <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;
}

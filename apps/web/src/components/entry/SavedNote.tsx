import Link from "@/components/Link";
import { savedLine, savedNote, type SavedKind } from "@/lib/savedNote";
import { refusalFor } from "@/lib/session";

/**
 * Over an empty form opened by Save and new: what was just saved, with a link to it (lib/savedNote). When it could not
 * be posted it says so, with the reason the API gave (kept five minutes for that document, lib/session); when it went
 * for approval, or the step after saving was refused, it says that. Nothing on a form opened on its own.
 */
export async function SavedNote({ kind, query }: { kind: SavedKind; query: Record<string, string | string[] | undefined> }) {
  const saved = savedNote(kind, query);
  if (!saved) return null;
  const { lead, tail } = savedLine(kind, saved, saved.state === "draft" ? await refusalFor(saved.id) : null);
  const fine = saved.state === "saved" || saved.state === "sent";
  return (
    <p role="status" data-saved-note={saved.state} className={`mb-4 rounded-lg px-3 py-2 text-[13px] font-semibold ${fine ? "bg-good-tint text-good" : "bg-warn-tint text-warn"}`}>
      {lead}{" "}
      <Link href={saved.href} data-saved-open="" className="underline underline-offset-2 hover:no-underline">Open it</Link>
      <span className="font-normal"> · {tail}</span>
    </p>
  );
}

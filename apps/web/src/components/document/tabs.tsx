import Link from "@/components/Link";
import { DocumentHistoryPanel } from "@/components/DocumentHistoryPanel";
import { TagsBody, hasTags } from "@/app/(app)/tags/TagsPanel";
import type { Attachment, AttachmentKind, TagKind, TransactionTags } from "@/lib/api";
import type { DocumentHistory } from "@/lib/history";
import { AttachFiles } from "./AttachFiles";
import type { RailTab } from "./RailTabs";

/*
 * The tabs most documents have beside them (components/document/DocumentRail): what happened to it, its files and its
 * tags. Each is left out when there is nothing to show this member: null comes back, and railTabs drops it.
 */

type Maybe<T> = T | null | false | undefined;

/** The tabs that apply, in the order given. */
export function railTabs(...tabs: Maybe<RailTab>[]): RailTab[] {
  return tabs.filter((t): t is RailTab => Boolean(t));
}

/** Activity: every change, who and when, to the second, and a way to the audit log. Opens first. */
export function activityTab(id: string, history: DocumentHistory | null): RailTab | null {
  return history
    ? { key: "activity", label: "Activity", content: <DocumentHistoryPanel bare history={history} auditHref={`/audit?subject_id=${encodeURIComponent(id)}`} /> }
    : null;
}

/** Files: what is kept with it (a receipt, the supplier's invoice, a signed copy), and adding more. */
export function filesTab(kind: AttachmentKind, id: string, files: { data: Attachment[]; can: { add: boolean } } | null, { canAdd = true, flag }: { canAdd?: boolean; flag?: string | string[] } = {}): RailTab | null {
  return files
    ? {
      key: "files", label: "Files", count: files.data.length,
      content: <AttachFiles kind={kind} documentId={id} files={files.data} canAdd={files.can.add && canAdd} flag={typeof flag === "string" ? flag : undefined} />,
    }
    : null;
}

/** Tags: ticked and saved by whoever may; everyone else reads them. */
export function tagsTab(kind: TagKind, id: string, tags: TransactionTags | null, demo?: boolean): RailTab | null {
  return hasTags(tags)
    ? {
      key: "tags", label: "Tags", count: tags.data.length,
      content: <>
        <TagsBody kind={kind} id={id} tags={tags} demo={demo} />
        <p className="mt-3 text-[13px] text-muted">Tags are made and renamed in <Link href="/tags" className="font-semibold text-brand hover:underline">Manage tags</Link>.</p>
      </>,
    }
    : null;
}

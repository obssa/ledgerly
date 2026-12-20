import { Card } from "@/components/ui";
import { AttachFiles } from "@/components/document/AttachFiles";
import type { AttachmentKind } from "@/lib/api";
import { getAttachments } from "@/lib/data";

/**
 * SECURITY.md S7, Module 3: the files kept with an expense, expense claim or journal entry (063, 086), each opened
 * through the API after the document's permission, and adding more (components/document/AttachFiles: PDF, PNG, JPEG or
 * WebP, up to 10 MB each). An invoice and a bill keep theirs under the Files tab of their own panel.
 */
export async function AttachmentsPanel({ kind, documentId, flag, demo }: { kind: AttachmentKind; documentId: string; flag?: string; demo?: boolean }) {
  const list = await getAttachments(kind, documentId);
  if (list === null) return null;

  return (
    <Card label="Attachments">
      <h2 className="mb-2 text-[17px] font-bold">Attachments</h2>
      <AttachFiles kind={kind} documentId={documentId} files={list.data} canAdd={list.can.add && !demo} flag={flag} />
    </Card>
  );
}

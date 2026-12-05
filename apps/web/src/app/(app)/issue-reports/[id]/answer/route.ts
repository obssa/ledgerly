import { forwardIssue } from "@/lib/issueUpload";

/* The reporter's answer on their own report: confirm, close, reopen (with what is still wrong, and maybe a new screenshot or voice message), withdraw. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "That report is not found." }, { status: 404 });
  return forwardIssue(request, `issue-reports/${encodeURIComponent(id)}/answer`);
}

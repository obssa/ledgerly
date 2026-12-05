import { forwardIssue } from "@/lib/issueUpload";

/* A new report from the Report an issue panel: its screenshot, voice message, note and page (lib/issueUpload.ts). */
export async function POST(request: Request): Promise<Response> {
  return forwardIssue(request, "issue-reports");
}

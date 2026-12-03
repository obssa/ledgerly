import { isTemplateKind } from "@/lib/imports";
import { templateCsv, templateFileName, templateXlsx } from "@/lib/importTemplates";

/**
 * Module 1: an import's sample file to download (?format=xlsx for Excel, CSV otherwise). It holds no company data, only
 * the columns and sample rows (lib/import-samples.json), so it needs no call to the API.
 */
export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }): Promise<Response> {
  const { kind } = await params;
  if (!isTemplateKind(kind)) return new Response("No such template.", { status: 404 });
  const format = new URL(request.url).searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const disposition = `attachment; filename="${templateFileName(kind, format)}"`;
  if (format === "xlsx") {
    return new Response(templateXlsx(kind).buffer as ArrayBuffer, {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": disposition, "Cache-Control": "no-store" },
    });
  }
  return new Response(templateCsv(kind), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": disposition, "Cache-Control": "no-store" } });
}

import { describe, expect, it } from "vitest";
import { fileNameOf, pdfHref } from "./documentPdf";

describe("fileNameOf", () => {
  it("keeps the API's safe file name and falls back to what the document is", () => {
    expect(fileNameOf('attachment; filename="QT-00012.pdf"', "quote")).toBe("QT-00012.pdf");
    expect(fileNameOf('attachment; filename="../../etc/passwd"', "quote")).toBe("quote.pdf");
    expect(fileNameOf(null, "sales order")).toBe("sales-order.pdf");
  });
});

describe("pdfHref", () => {
  it("opens the PDF to print, or saves it", () => {
    expect(pdfHref("/quotes/abc", true)).toBe("/quotes/abc/pdf?view=1");
    expect(pdfHref("/quotes/abc", false)).toBe("/quotes/abc/pdf");
  });
});

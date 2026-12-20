import { describe, expect, it } from "vitest";
import { ATTACH_MAX_BYTES, accepted, fileProblem, fileSize, firstRefusal, flagText, problemFlag, roomLeft, withAttachmentFlag } from "./attachFiles";

const file = (name: string, type: string, size = 2048) => ({ name, type, size });

describe("fileSize", () => {
  it("reads as kilobytes under a megabyte, never 0 for a file that has something in it", () => {
    expect(fileSize(1)).toBe("1 KB");
    expect(fileSize(340 * 1024)).toBe("340 KB");
    expect(fileSize(1024 * 1024 - 1)).toBe("1024 KB");
  });

  it("reads as megabytes from one megabyte up", () => {
    expect(fileSize(1024 * 1024)).toBe("1 MB");
    expect(fileSize(1.25 * 1024 * 1024)).toBe("1.3 MB");
  });

  it("says 0 KB for nothing, or for a size that is not a number", () => {
    expect(fileSize(0)).toBe("0 KB");
    expect(fileSize(Number.NaN)).toBe("0 KB");
  });
});

describe("fileProblem, for an attachment", () => {
  it("takes a PDF and the three kinds of picture", () => {
    for (const type of ["application/pdf", "image/png", "image/jpeg", "image/webp"]) expect(fileProblem(file("a", type))).toBeNull();
  });

  it("judges a file the browser gives no type by its ending", () => {
    expect(fileProblem(file("scan.PDF", ""))).toBeNull();
    expect(fileProblem(file("photo.jpeg", ""))).toBeNull();
    expect(fileProblem(file("notes", ""))).toBe("Not a PDF, PNG, JPEG or WebP file.");
  });

  it("refuses other kinds, whatever they are called", () => {
    expect(fileProblem(file("invoice.pdf", "text/html"))).toBe("Not a PDF, PNG, JPEG or WebP file.");
    expect(fileProblem(file("sheet.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))).toBe("Not a PDF, PNG, JPEG or WebP file.");
  });

  it("refuses an empty file and one over 10 MB, and takes one of exactly 10 MB", () => {
    expect(fileProblem(file("a.pdf", "application/pdf", 0))).toBe("This file is empty.");
    expect(fileProblem(file("a.pdf", "application/pdf", ATTACH_MAX_BYTES))).toBeNull();
    expect(fileProblem(file("a.pdf", "application/pdf", ATTACH_MAX_BYTES + 1))).toBe("Too large: 10 MB at most.");
  });
});

describe("problemFlag", () => {
  it("is the upload route's own flag for a file not worth sending, and nothing for one that may go", () => {
    expect(problemFlag(file("a.pdf", "application/pdf", 0))).toBe("none");
    expect(problemFlag(file("a.pdf", "application/pdf", ATTACH_MAX_BYTES + 1))).toBe("large");
    expect(problemFlag(file("notes.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))).toBe("type");
    expect(problemFlag(file("receipt.jpg", "image/jpeg"))).toBeNull();
    expect(problemFlag(file("scan.PDF", ""))).toBeNull();
  });

  it("has words for each of its flags", () => {
    for (const flag of ["none", "large", "type"]) expect(flagText(flag)).not.toBe(flagText("failed"));
  });
});

describe("fileProblem, for a form with its own list of kinds", () => {
  const rules = { accept: ".csv,.xlsx,text/csv", maxBytes: 5 * 1024 * 1024 };

  it("takes a file by its ending or by its type", () => {
    expect(fileProblem(file("Opening.XLSX", ""), rules)).toBeNull();
    expect(fileProblem(file("export", "text/csv"), rules)).toBeNull();
  });

  it("refuses what the list does not name, and what is over the form's own size", () => {
    expect(fileProblem(file("scan.pdf", "application/pdf"), rules)).toBe("Not a kind of file that is taken here.");
    expect(fileProblem(file("big.csv", "text/csv", 6 * 1024 * 1024), rules)).toBe("Too large: 5 MB at most.");
  });
});

describe("accepted", () => {
  it("takes anything when no kinds are named", () => {
    expect(accepted(file("x.bin", ""), undefined)).toBe(true);
    expect(accepted(file("x.bin", ""), " ")).toBe(true);
  });

  it("understands a whole family of types", () => {
    expect(accepted(file("x", "image/png"), "image/*")).toBe(true);
    expect(accepted(file("x", "application/pdf"), "image/*")).toBe(false);
  });
});

describe("roomLeft", () => {
  it("counts the files kept and those still going against the 20 a document keeps", () => {
    expect(roomLeft(0, 0)).toBe(20);
    expect(roomLeft(18, 1)).toBe(1);
    expect(roomLeft(20, 3)).toBe(0);
  });
});

describe("what the upload answered", () => {
  it("has words for every flag, and reads an unknown one as a file that did not arrive", () => {
    expect(flagText("added")).toBe("Attached.");
    expect(flagText("large")).toBe("A file of 10 MB at most.");
    expect(flagText("something-new")).toBe("The file did not arrive: check your connection and try again.");
  });

  it("picks the first refusal among several files", () => {
    expect(firstRefusal(["added", "added"])).toBeNull();
    expect(firstRefusal(["added", "type", "large"])).toBe("type");
    expect(firstRefusal([])).toBeNull();
  });

  it("adds the flag to an address and keeps what it carried", () => {
    expect(withAttachmentFlag("/invoices/abc", null)).toBe("/invoices/abc");
    expect(withAttachmentFlag("/invoices/abc", "large")).toBe("/invoices/abc?attachment=large");
    expect(withAttachmentFlag("/invoices/abc?posted=0", "type")).toBe("/invoices/abc?posted=0&attachment=type");
  });
});

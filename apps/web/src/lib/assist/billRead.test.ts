import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { amountOf, billFill, billNotes, dateOf, readBill, supplierOf } = await import("./billRead");
const { pdfText } = await import("@/lib/pdfRead");

/** A one-page PDF written by hand (Helvetica 9 pt), each piece at its [x, y]. */
function pdf(lines: Piece[]): Uint8Array {
  const content = lines.map(([x, y, t]) => `BT /F1 9 Tf ${x} ${y} Td (${t}) Tj ET`).join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [5 0 R] /Count 1 >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 3 0 R >> >> >>"];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

type Piece = [x: number, y: number, text: string];
/** Pieces of text on page 1 as a PDF gives them, each 5 points wide per character. */
const page = (list: Piece[]) => list.map(([x, y, text]) => ({ page: 1, x, y, w: text.length * 5, text }));

const TODAY = "2026-12-23";

/** A bill as a supplier's own software prints one: letterhead, number and date, a table of lines, then the totals. */
const BILL = page([
  [40, 760, "Selam Office Supplies PLC"], [40, 746, "TIN: 0012345678"], [400, 746, "Invoice No: INV-2026/0412"],
  [400, 732, "Date: 18/12/2026"], [40, 700, "Bill to: Abyssinia Coffee Export"], [40, 686, "TIN 0098765432"],
  [40, 650, "Description"], [260, 650, "Qty"], [320, 650, "Unit price"], [430, 650, "Amount"],
  [40, 636, "A4 paper, 80 g"], [260, 636, "10"], [320, 636, "450.00"], [430, 636, "4,500.00"],
  [40, 622, "Toner cartridge"], [260, 622, "2"], [320, 622, "2,750.00"], [430, 622, "5,500.00"],
  [40, 608, "black, for the office printer"],
  [320, 580, "Sub total"], [430, 580, "10,000.00"],
  [320, 566, "VAT 15%"], [430, 566, "1,500.00"],
  [320, 552, "Grand total"], [430, 552, "11,500.00"],
]);

const SUPPLIERS = [
  { id: "s1", name: "Selam Office Supplies PLC", also: "0012345678" },
  { id: "s2", name: "Blue Nile Trading", also: "0011112222" },
  { id: "s3", name: "Selam Bakery", also: null },
];

describe("reading a bill's PDF", () => {
  it("finds the number, the date, the lines and totals that add up, and the supplier by tax number", () => {
    const read = readBill(BILL, TODAY);
    expect(read).toMatchObject({ number: "INV-2026/0412", date: "2026-12-18", subtotal: "10000.00", vat: "1500.00", total: "11500.00" });
    expect(read.lines).toEqual([
      { description: "A4 paper, 80 g", quantity: "10", price: "450.00", amount: "4500.00" },
      { description: "Toner cartridge black, for the office printer", quantity: "2", price: "2750.00", amount: "5500.00" },
    ]);
    // Our own tax number is printed too (bill to): only a supplier's counts.
    const who = supplierOf(read, SUPPLIERS);
    expect(who).toEqual({ sure: { id: "s1", name: "Selam Office Supplies PLC", note: "0012345678" }, maybe: [] });

    const fill = billFill(read, who.sure)!;
    expect(fill.form).toBe("bill");
    expect(fill.party).toEqual(who.sure);
    expect(fill.said).toEqual({ party: "Selam Office Supplies PLC", date: "2026-12-18", lines: [
      { item: "A4 paper, 80 g", quantity: "10", price: "450.00" },
      { item: "Toner cartridge black, for the office printer", quantity: "2", price: "2750.00" },
    ] });
    // Never a total: the form works it out, and the bill's is shown beside it.
    expect(JSON.stringify(fill)).not.toContain("11500");
    expect(billNotes(read, who)).toEqual([]);
  });

  it("puts one line of the amount before VAT when the lines do not add up, and says so", () => {
    const wrong = BILL.map((p) => (p.text === "5,500.00" ? { ...p, text: "5,400.00" } : p));
    const read = readBill(wrong, TODAY);
    expect(read.lines).toEqual([]);
    expect(read.subtotal).toBe("10000.00");
    expect(billFill(read, null)!.said.lines).toEqual([{ item: "As on bill INV-2026/0412", quantity: "1", price: "10000.00" }]);
    expect(billNotes(read, { sure: null, maybe: [] })).toEqual([
      "No supplier of yours was found on the bill (by tax number or name): choose the supplier, or add them first.",
      "Its lines were not read one by one, so it has one line of the amount before VAT: split it if you like.",
    ]);
  });

  it("takes the total and the VAT when the subtotal printed does not add up with them", () => {
    const read = readBill(BILL.map((p) => (p.text === "10,000.00" ? { ...p, text: "10,100.00" } : p)), TODAY);
    expect(read).toMatchObject({ subtotal: "10000.00", vat: "1500.00", total: "11500.00" });
  });

  it("reads a till receipt with no table: its FS number, its date, and the total less the VAT", () => {
    const read = readBill(page([
      [40, 760, "BLUE NILE TRADING"], [40, 746, "TIN 0011112222"], [40, 732, "FS No. 00004417"], [40, 718, "2026-12-20  14:32"],
      [40, 690, "COFFEE BEANS 5KG"], [300, 690, "*2,300.00"], [40, 660, "TXBL1"], [300, 660, "2,000.00"],
      [40, 646, "VAT 15%"], [300, 646, "300.00"], [40, 632, "TOTAL"], [300, 632, "2,300.00"], [40, 618, "CASH"], [300, 618, "2,300.00"],
    ]), TODAY);
    expect(read).toMatchObject({ number: "00004417", date: "2026-12-20", subtotal: "2000.00", vat: "300.00", total: "2300.00", lines: [] });
    expect(supplierOf(read, SUPPLIERS).sure?.id).toBe("s2");
  });

  it("does not take a date that could be read two ways, or one in another calendar", () => {
    const two = readBill(page([[40, 700, "Invoice no 77"], [40, 686, "Date 03/04/2026"], [40, 600, "Total"], [300, 600, "100.00"]]), TODAY);
    expect(two).toMatchObject({ date: null, datePrinted: "03/04/2026", total: "100.00", subtotal: "100.00", vat: null });
    expect(billNotes(two, { sure: null, maybe: [] })).toContain("The date on the bill, 03/04/2026, was not taken (it could be read two ways, or is in another calendar): enter it.");
    // 14/04/2019 in the Ethiopian calendar is 2026 in the Gregorian one: years ago if read as Gregorian.
    expect(readBill(page([[40, 686, "Date: 14/04/2019"]]), TODAY)).toMatchObject({ date: null, datePrinted: "14/04/2019" });
  });

  it("finds the supplier by name when no tax number is printed, and asks when two fit", () => {
    const read = readBill(page([[40, 760, "Blue Nile Trading"], [40, 600, "Total"], [300, 600, "100.00"]]), TODAY);
    expect(supplierOf(read, SUPPLIERS).sure?.id).toBe("s2");
    const both = readBill(page([[40, 760, "Selam Bakery and Selam Office Supplies PLC"]]), TODAY);
    expect(supplierOf(both, SUPPLIERS)).toMatchObject({ sure: null, maybe: [{ id: "s1" }, { id: "s3" }] });
    expect(billNotes(both, supplierOf(both, SUPPLIERS))[0]).toBe("The bill could be from Selam Office Supplies PLC or Selam Bakery: choose the supplier.");
  });

  it("gives nothing to fill from a PDF with nothing on it it can use", () => {
    const read = readBill(page([[40, 700, "Thank you for your business"]]), TODAY);
    expect(billFill(read, null)).toBeNull();
  });
});

describe("a real PDF, through the reader the server uses", () => {
  it("reads the same bill from the file", async () => {
    const lines: Piece[] = [
      [40, 760, "Selam Office Supplies PLC"], [40, 746, "TIN: 0012345678"], [400, 746, "Invoice No: INV-2026/0412"], [400, 732, "Date: 18/12/2026"],
      [40, 650, "Description"], [260, 650, "Qty"], [320, 650, "Unit price"], [430, 650, "Amount"],
      [40, 636, "A4 paper"], [260, 636, "10"], [320, 636, "450.00"], [430, 636, "4,500.00"],
      [320, 580, "Sub total"], [430, 580, "4,500.00"], [320, 566, "VAT 15%"], [430, 566, "675.00"], [320, 552, "Grand total"], [430, 552, "5,175.00"],
    ];
    const read = readBill(await pdfText(pdf(lines)), TODAY);
    expect(read).toMatchObject({ number: "INV-2026/0412", date: "2026-12-18", subtotal: "4500.00", vat: "675.00", total: "5175.00",
      lines: [{ description: "A4 paper", quantity: "10", price: "450.00", amount: "4500.00" }] });
    expect(supplierOf(read, SUPPLIERS).sure?.id).toBe("s1");
  });
});

describe("amounts and dates as printed", () => {
  it.each([["1,250.5", "1250.50"], ["ETB 300", "300.00"], ["4,500.00", "4500.00"], ["12,34", null], ["-5.00", null], ["abc", null]])("%s", (text, want) => {
    expect(amountOf(text)).toBe(want);
  });
  it.each([
    ["2026-12-18", "2026-12-18"], ["18/12/2026", "2026-12-18"], ["12/18/2026", "2026-12-18"], ["05/05/26", "2026-05-05"],
    ["18 Dec 2026", "2026-12-18"], ["December 18, 2026", "2026-12-18"], ["03/04/2026", null], ["31/02/2026", null],
  ])("%s", (text, want) => {
    expect(dateOf(text)?.day ?? null).toBe(want);
  });
});

import { describe, expect, it } from "vitest";
import { blankDepositLine, cleanAmount, depositLinesBody, depositLinesFrom, depositTotals, newDepositLine, rowOfSentLine } from "./deposit";

const line = (more: Partial<ReturnType<typeof newDepositLine>>) => ({ ...newDepositLine(), ...more });

describe("bank deposit form", () => {
  it("adds the payments chosen and the other funds, less the cash back", () => {
    const t = depositTotals(["300.00", "195.00"], [line({ account_id: "eq", amount: "1,000.50" }), line({ account_id: "fee", amount: "-20" }), line({})], "20");
    expect(t).toEqual({ payments: "495.00", other: "980.50", cashBack: "20.00", total: "1455.50" });
  });

  it("counts nothing for an amount that is not one yet", () => {
    expect(depositTotals([], [line({ amount: "12a" }), line({ amount: "-" })], "")).toEqual({ payments: "0.00", other: "0.00", cashBack: "0.00", total: "0.00" });
    expect(cleanAmount(" 1 200.5 ")).toBe("1200.5");
    expect(cleanAmount("1.234")).toBeNull();
  });

  it("sends only the lines with something in them, numbered as the API will number them", () => {
    const rows = [line({}), line({ account_id: "eq", amount: "50", description: " Owner put in ", contact_id: "c1" }), line({}), line({ account_id: "loan", amount: "25" })];
    expect(depositLinesBody(rows)).toEqual([
      { account_id: "eq", amount: "50", description: "Owner put in", contact_id: "c1" },
      { account_id: "loan", amount: "25" },
    ]);
    expect(rowOfSentLine(rows, 1)).toBe(rows[3].key);
    expect(rowOfSentLine(rows, 2)).toBeNull();
    expect(blankDepositLine(rows[0])).toBe(true);
  });

  it("opens an edit with the deposit's other lines, not its payments", () => {
    const back = depositLinesFrom([
      { kind: "payment", contact_id: "c1", account: null, description: null, method: "cheque", reference: "CHQ-1", amount: "300.00", location_id: null, class_id: null, project_id: null },
      { kind: "other", contact_id: null, account: { id: "eq" }, description: "Owner put in", method: "cash", reference: null, amount: "125000.00", location_id: "hq", class_id: null, project_id: null },
    ]);
    expect(back).toHaveLength(1);
    // Grouped as a typed amount is, and sent back without the commas.
    expect(back[0]).toMatchObject({ account_id: "eq", description: "Owner put in", method: "cash", amount: "125,000.00", location_id: "hq", contact_id: "" });
    expect(depositLinesBody(back)[0].amount).toBe("125000.00");
  });
});

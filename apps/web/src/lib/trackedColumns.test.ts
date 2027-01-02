import { describe, expect, it } from "vitest";
import { ALL_COLUMNS, columnsOff, TRACKED_COLUMNS, TRACKED_FORMS, trackedColumns, withoutColumns } from "./trackedColumns";
import { formContentBody } from "./settings";

describe("the columns of the bank deposit and journal entry forms", () => {
  it("shows every column until one is turned off", () => {
    expect(trackedColumns(undefined, "bank_deposit")).toEqual(ALL_COLUMNS);
    expect(trackedColumns({}, "journal")).toEqual(ALL_COLUMNS);
    const content = { bank_deposit: { class: false, location: true, project: true }, journal: { class: true, location: false, project: false } };
    expect(trackedColumns(content, "bank_deposit")).toEqual({ class: false, location: true, project: true });
    expect(trackedColumns(content, "journal")).toEqual({ class: true, location: false, project: false });
  });

  it("lists the columns turned off, in the forms' order", () => {
    expect(columnsOff(ALL_COLUMNS)).toEqual([]);
    expect(columnsOff({ class: false, location: true, project: false })).toEqual(["class", "project"]);
  });

  it("takes what a hidden column held off a line, and nothing else", () => {
    const line = { account_id: "a", debit: "10", class_id: "c", location_id: "l", project_id: "p" };
    expect(withoutColumns(line, [])).toBe(line);
    expect(withoutColumns(line, ["class", "project"])).toEqual({ account_id: "a", debit: "10", location_id: "l" });
    expect(line.class_id).toBe("c");   // the form's own line is left as it was
  });

  it("names the two forms and three columns the settings page shows", () => {
    expect(TRACKED_FORMS.map((f) => f.key)).toEqual(["bank_deposit", "journal"]);
    expect(TRACKED_COLUMNS.map((c) => c.key)).toEqual(["class", "location", "project"]);
  });

  it("is sent with the rest of Customize forms: a ticked box on, an unticked one off", () => {
    const form = new FormData();
    form.set("bank_deposit.location", "on");
    form.set("journal.class", "on");
    form.set("journal.project", "on");
    const body = formContentBody(form);
    expect(body.bank_deposit).toEqual({ class: false, location: true, project: false });
    expect(body.journal).toEqual({ class: true, location: false, project: true });
    expect(body.track_classes).toBe("off");
  });
});

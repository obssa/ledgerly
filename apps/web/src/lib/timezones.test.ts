import { describe, expect, it } from "vitest";
import { TIME_ZONES, timeZoneGroups, zoneLabel, zoneOffset } from "./timezones";

describe("time zones", () => {
  it("lists the identifiers the API accepts, once each", () => {
    expect(TIME_ZONES).toContain("Africa/Addis_Ababa");
    expect(TIME_ZONES).toContain("America/Argentina/Buenos_Aires");
    expect(TIME_ZONES).toContain("UTC");
    expect(TIME_ZONES).not.toContain("Asia/Calcutta"); // an old name the API refuses
    expect(new Set(TIME_ZONES).size).toBe(TIME_ZONES.length);
  });

  it("reads as places, with the offset from UTC", () => {
    expect(zoneLabel("Africa/Addis_Ababa")).toBe("Addis Ababa");
    expect(zoneLabel("America/Argentina/Buenos_Aires")).toBe("Argentina / Buenos Aires");
    expect(zoneLabel("UTC")).toBe("UTC");
    expect(zoneOffset("Africa/Addis_Ababa")).toBe("UTC+03:00");
    expect(zoneOffset("UTC")).toBe("UTC+00:00");
    expect(zoneOffset("Asia/Kathmandu")).toBe("UTC+05:45");
    expect(zoneOffset("Not/A_Zone")).toBe("");
  });

  it("groups by region and keeps a company's zone that is not listed", () => {
    const groups = timeZoneGroups("Europe/Uzhgorod");
    expect(groups[0].region).toBe("Africa");
    expect(groups.find((g) => g.region === "Europe")?.zones).toContain("Europe/Uzhgorod");
    expect(timeZoneGroups("Africa/Addis_Ababa").flatMap((g) => g.zones)).toHaveLength(TIME_ZONES.length);
  });
});

import { describe, expect, it } from "vitest";
import { answersFor, cleanPagePath, issueRef, sendError, voiceLength } from "./issues";
import { arrowHead, isMeant, toImage } from "./markup";

describe("report an issue", () => {
  it("keeps the page with its tab, without secrets", () => {
    expect(cleanPagePath("/reports/profit-and-loss", "?tab=compare&from=2026-07-08", "#top")).toBe("/reports/profit-and-loss?tab=compare&from=2026-07-08#top");
    expect(cleanPagePath("/reset", "?token=abc&Code=1&tab=x", "")).toBe("/reset?tab=x");
    expect(cleanPagePath("//evil.example", "", "#")).toBe("/");
  });

  it("offers the reporter only the answers the API allows", () => {
    expect(answersFor("fixed")).toEqual(["confirmed", "reopened"]);
    expect(answersFor("declined")).toEqual(["closed", "reopened"]);
    expect(answersFor("new")).toEqual(["withdrawn"]);
    expect(answersFor("in_progress")).toEqual([]);
    expect(answersFor("confirmed")).toEqual([]);
  });

  it("names and times things as the reporter reads them", () => {
    expect(issueRef(12)).toBe("R-12");
    expect(voiceLength(65_400)).toBe("1:05");
    expect(voiceLength(null)).toBe("0:00");
  });

  it("explains a refusal in a sentence", () => {
    expect(sendError(422, { errors: { voice: ["The voice message is a WebM, Ogg or MP4 recording."] } })).toMatch(/WebM/);
    expect(sendError(403, { type: "IssueReportsOff" })).toMatch(/switched off/);
    expect(sendError(500, null)).toMatch(/try again/);
  });
});

describe("markup", () => {
  it("keeps drags, not clicks", () => {
    expect(isMeant({ tool: "box", points: [{ x: 0, y: 0 }, { x: 2, y: 2 }] })).toBe(false);
    expect(isMeant({ tool: "box", points: [{ x: 0, y: 0 }, { x: 40, y: 20 }] })).toBe(true);
    expect(isMeant({ tool: "pen", points: [{ x: 0, y: 0 }] })).toBe(false);
  });

  it("maps a point on the shown picture to the screenshot's pixels, inside it", () => {
    expect(toImage({ x: 50, y: 25 }, { width: 100, height: 50 }, { width: 2000, height: 1000 })).toEqual({ x: 1000, y: 500 });
    expect(toImage({ x: -5, y: 80 }, { width: 100, height: 50 }, { width: 2000, height: 1000 })).toEqual({ x: 0, y: 1000 });
  });

  it("points an arrow's head back along it", () => {
    const [l, r] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    expect(l.x).toBeLessThan(100);
    expect(r.x).toBeLessThan(100);
    expect(Math.sign(l.y)).toBe(-Math.sign(r.y));
  });
});

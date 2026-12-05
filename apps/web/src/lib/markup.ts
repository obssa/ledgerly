/**
 * Marks drawn on a screenshot before it is sent (Report an issue): a box, an arrow or a free line, in one strong
 * colour. Kept as a list in the screenshot's own pixels, so undo is "drop the last", and drawn the same on the screen
 * and into the image that is sent.
 */

export type MarkTool = "box" | "arrow" | "pen";
export type Point = { x: number; y: number };
export type Mark = { tool: MarkTool; points: Point[] };

export const MARK_COLOUR = "#e11d48";

/** Too small to be meant (a click, not a drag): not kept. */
export function isMeant(mark: Mark): boolean {
  if (mark.points.length < 2) return false;
  const [a, b] = [mark.points[0], mark.points[mark.points.length - 1]];
  if (mark.tool === "pen") return mark.points.length >= 3 || Math.hypot(b.x - a.x, b.y - a.y) >= 6;
  return Math.hypot(b.x - a.x, b.y - a.y) >= 6;
}

/** A point on the drawn picture (CSS pixels of the element showing it) in the screenshot's own pixels. */
export function toImage(p: Point, shown: { width: number; height: number }, image: { width: number; height: number }): Point {
  return {
    x: Math.round(Math.min(Math.max(p.x, 0), shown.width) * (image.width / Math.max(shown.width, 1))),
    y: Math.round(Math.min(Math.max(p.y, 0), shown.height) * (image.height / Math.max(shown.height, 1))),
  };
}

/** The two short strokes of an arrow's head at its end, pointing back along it. */
export function arrowHead(from: Point, to: Point, size: number): [Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = Math.PI / 7;
  return [
    { x: to.x - size * Math.cos(angle - spread), y: to.y - size * Math.sin(angle - spread) },
    { x: to.x - size * Math.cos(angle + spread), y: to.y - size * Math.sin(angle + spread) },
  ];
}

/** Draws the marks on a 2D context, in the image's pixels; the line is thicker on a bigger picture. */
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], imageWidth: number): void {
  const width = Math.max(3, Math.round(imageWidth / 400));
  ctx.save();
  ctx.strokeStyle = MARK_COLOUR;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const m of marks) {
    const a = m.points[0];
    const b = m.points[m.points.length - 1];
    if (!a || !b) continue;
    ctx.beginPath();
    if (m.tool === "box") {
      ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    } else if (m.tool === "arrow") {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      const [l, r] = arrowHead(a, b, width * 5);
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(r.x, r.y);
    } else {
      ctx.moveTo(a.x, a.y);
      for (const p of m.points.slice(1)) ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { drawMarks, isMeant, toImage, type Mark, type MarkTool } from "@/lib/markup";

const TOOLS: { key: MarkTool; label: string }[] = [
  { key: "box", label: "Box" },
  { key: "arrow", label: "Arrow" },
  { key: "pen", label: "Pen" },
];

/** Draws the screenshot with its marks into a canvas of the size it is shown at. */
export function paint(canvas: HTMLCanvasElement, shot: HTMLCanvasElement, marks: Mark[], extra?: Mark): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = shot.width;
  canvas.height = shot.height;
  ctx.drawImage(shot, 0, 0);
  drawMarks(ctx, extra ? [...marks, extra] : marks, shot.width);
}

/**
 * The screenshot, full size, to mark what is wrong: a box around it, an arrow at it, or a free line. Undo takes the
 * last mark away, Clear all of them; Done keeps them (they are drawn into the picture only when it is sent).
 */
export function MarkupEditor({ shot, marks, onDone }: { shot: HTMLCanvasElement; marks: Mark[]; onDone: (marks: Mark[]) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<MarkTool>("box");
  const [kept, setKept] = useState<Mark[]>(marks);
  const drawing = useRef<Mark | null>(null);

  useEffect(() => {
    if (canvas.current) paint(canvas.current, shot, kept);
  }, [shot, kept]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return toImage({ x: e.clientX - box.left, y: e.clientY - box.top }, box, shot);
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = { tool, points: [at(e)] };
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const m = drawing.current;
    if (!m || !canvas.current) return;
    const p = at(e);
    m.points = m.tool === "pen" ? [...m.points, p] : [m.points[0], p];
    paint(canvas.current, shot, kept, m);
  };
  const up = () => {
    const m = drawing.current;
    drawing.current = null;
    if (m && isMeant(m)) setKept((k) => [...k, m]);
    else if (canvas.current) paint(canvas.current, shot, kept);
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Mark with" className="seg seg-sm">
          {TOOLS.map((t) => (
            <button key={t.key} type="button" role="radio" aria-checked={tool === t.key} onClick={() => setTool(t.key)}
              className={`seg-item ${tool === t.key ? "seg-item-active" : ""}`}>{t.label}</button>
          ))}
        </div>
        <button type="button" className="btn" disabled={kept.length === 0} onClick={() => setKept((k) => k.slice(0, -1))}>Undo</button>
        <button type="button" className="btn" disabled={kept.length === 0} onClick={() => setKept([])}>Clear</button>
        <span className="ml-auto text-[12.5px] text-muted">Drag on the picture to mark what is wrong.</span>
        <button type="button" className="btn btn-primary" onClick={() => onDone(kept)}>Done</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-line bg-canvas p-2">
        <canvas ref={canvas} role="img" aria-label="The screenshot, to mark up" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className="mx-auto block h-auto max-h-full max-w-full cursor-crosshair touch-none rounded-md shadow-card" />
      </div>
    </div>
  );
}

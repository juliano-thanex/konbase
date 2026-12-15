"use client";

import { useEffect, useState } from "react";
import { fetchDrawing } from "@/lib/storage";
import { openPdf } from "@/lib/pdf";
import { bbox, type PageViewport, type Pt, type ShapeType } from "@/lib/marks";

export type Spot = { pdfPath: string; page: number; w: number; h: number; previewUrl: string | null; shapes: { type: ShapeType; points: Pt[] }[] };

/** One page viewport per drawing, shared by every row that shows a mark on it. */
const viewports = new Map<string, Promise<PageViewport>>();
function viewportOf(pdfPath: string, page: number) {
  const key = `${pdfPath}#${page}`;
  let p = viewports.get(key);
  if (!p) {
    p = fetchDrawing(pdfPath)
      .then(openPdf)
      .then((doc) => doc.getPage(page))
      .then((pg) => pg.getViewport({ scale: 1 }) as unknown as PageViewport);
    p.catch(() => viewports.delete(key));
    viewports.set(key, p);
  }
  return p;
}

const COLOURS = {
  in_progress: { fill: "rgba(240,138,62,0.5)", edge: "#C45A12", dash: true },
  done: { fill: "rgba(46,157,91,0.42)", edge: "#17703D", dash: false },
};

/**
 * Where a mark sits on its drawing: a crop of the sheet around the mark, with the mark drawn on it.
 * Marks are saved in PDF user space, so the page is opened once to turn them into page points.
 */
export function MarkSpot({ spot, done, className }: { spot: Spot; done: boolean; className: string }) {
  const [shapes, setShapes] = useState<{ type: ShapeType; pts: Pt[] }[] | null>(null);

  useEffect(() => {
    let gone = false;
    viewportOf(spot.pdfPath, spot.page)
      .then((vp) => {
        if (gone) return;
        setShapes(spot.shapes.map((s) => ({ type: s.type, pts: s.points.map(([x, y]) => vp.convertToViewportPoint(x, y) as Pt) })));
      })
      .catch(() => {});
    return () => { gone = true; };
  }, [spot]);

  if (!shapes) return <span className={`${className} animate-pulse bg-[#E6E1D6]`} />;

  // Frame the mark with room around it, never tighter than a sixteenth of the sheet so you can see where it is.
  const b = bbox(shapes.flatMap((s) => circleBox(s)));
  const long = Math.max(spot.w, spot.h);
  const side = Math.max(b.w * 1.6, b.h * 1.6, long / 16);
  const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
  const view = `${cx - side / 2} ${cy - side / 2} ${side} ${side}`;
  const c = COLOURS[done ? "done" : "in_progress"];
  const sw = side / 60;

  return (
    <svg viewBox={view} preserveAspectRatio="xMidYMid slice" className={`${className} bg-white`} aria-hidden="true">
      <rect x={0} y={0} width={spot.w} height={spot.h} fill="#FFFFFF" />
      {spot.previewUrl ? <image href={spot.previewUrl} x={0} y={0} width={spot.w} height={spot.h} preserveAspectRatio="none" /> : null}
      {shapes.map((s, i) => {
        const line = s.type === "line" || s.type === "polyline" || s.type === "arrow" || s.type === "pen";
        if (s.type === "text" || !s.pts.length) return null;
        return line ? (
          <path key={i} d={pathOf(s.type, s.pts)} fill="none" stroke={c.edge} strokeOpacity={0.75} strokeWidth={sw * 1.4} strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path key={i} d={pathOf(s.type, s.pts, true)} fill={c.fill} stroke={c.edge} strokeWidth={sw} strokeDasharray={c.dash ? `${sw * 3} ${sw * 2}` : undefined} strokeLinejoin="round" />
        );
      })}
    </svg>
  );
}

function circleBox(s: { type: ShapeType; pts: Pt[] }): Pt[] {
  if (s.type !== "circle" || s.pts.length !== 2) return s.pts;
  const [cx, cy] = s.pts[0];
  const r = Math.hypot(s.pts[1][0] - cx, s.pts[1][1] - cy);
  return [[cx - r, cy - r], [cx + r, cy + r]];
}

function pathOf(type: ShapeType, pts: Pt[], closed = false) {
  if ((type === "box" || type === "square") && pts.length === 2) {
    const b = bbox(pts);
    return `M${b.x1} ${b.y1}H${b.x2}V${b.y2}H${b.x1}Z`;
  }
  if (type === "circle" && pts.length === 2) {
    const [cx, cy] = pts[0];
    const r = Math.hypot(pts[1][0] - cx, pts[1][1] - cy);
    return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
  }
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ") + (closed ? " Z" : "");
}

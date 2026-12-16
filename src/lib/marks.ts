/**
 * Marks: shapes, geometry and naming.
 *
 * Geometry is stored in PDF user space (docs/data-model.md): {"points": [[x, y], ...]}.
 * - box, square: two opposite corners
 * - circle: centre, then a point on the edge
 * - shape (area), pen: every point in order
 * - line, arrow: start, end
 * - text: one anchor point (label_text holds the words)
 * On screen we work in "page units": the pdf.js viewport at scale 1, which already applies the
 * page's rotation and crop box. Converting through the viewport keeps marks fixed to the drawing.
 */

export type ShapeType = "box" | "square" | "circle" | "shape" | "line" | "polyline" | "arrow" | "pen" | "text";
export type Status = "in_progress" | "done";
export type Pt = [number, number];
/** One drawn shape. A mark can hold many (several boxes for one pour, a line plus a note). */
export type Shape = { type: ShapeType; points: Pt[]; text?: string | null; width?: number };

/** Line and pen thickness, in page units, as a share of the page's long edge (16 Dec 2026). */
export const LINE_WIDTHS = [
  { id: "thin", label: "Thin", k: 1 / 500 },
  { id: "medium", label: "Medium", k: 1 / 220 },
  { id: "thick", label: "Thick", k: 1 / 90 },
] as const;
export const defaultLineWidth = (longEdge: number) => longEdge * LINE_WIDTHS[1].k;
/** New marks save `shapes`; the first marks saved `points` for a single shape. */
/**
 * Where the reference label sits when someone has moved or resized it (BUG-002): its centre in PDF user space
 * and its text size in PDF units. Without it the label is placed automatically.
 */
export type MarkLabel = { at: Pt; size: number };
export type Geometry = { shapes?: Shape[]; points?: Pt[]; label?: MarkLabel };

export type Mark = {
  id: string;
  layer_id: string;
  name: string;
  status: Status;
  shape_type: ShapeType;
  geometry: Geometry;
  label_text: string | null;
  pour_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  /** Who added it. Set by the database. */
  created_by?: string | null;
};

export type Layer = { id: string; name: string; sort_order: number };

/** The bit of a pdf.js PageViewport we need. */
export type PageViewport = {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): number[];
  convertToPdfPoint(x: number, y: number): number[];
};

/** Every shape of a mark, whichever way its geometry was saved. */
export function shapesOf(m: Pick<Mark, "shape_type" | "geometry" | "label_text">): Shape[] {
  if (m.geometry?.shapes?.length) return m.geometry.shapes;
  if (m.geometry?.points?.length) return [{ type: m.shape_type, points: m.geometry.points, text: m.label_text }];
  return [];
}

export const toPage = (vp: PageViewport, pts: Pt[]): Pt[] =>
  pts.map(([x, y]) => {
    const [a, b] = vp.convertToViewportPoint(x, y);
    return [a, b];
  });

export const toPdf = (vp: PageViewport, pts: Pt[]): Pt[] =>
  pts.map(([x, y]) => {
    const [a, b] = vp.convertToPdfPoint(x, y);
    return [round(a), round(b)];
  });

const round = (n: number) => Math.round(n * 100) / 100;

export function bbox(pts: Pt[]) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of pts) {
    x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y);
  }
  return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
}

/** Square from a drag: keeps the side equal to the longer drag direction. */
export function squareFrom(a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return [a[0] + Math.sign(dx || 1) * s, a[1] + Math.sign(dy || 1) * s];
}

/** True when a drawn shape is big enough to keep (page units). */
export function isUsable(type: ShapeType, pts: Pt[]) {
  if (type === "text") return pts.length === 1;
  if (type === "shape") return pts.length >= 3;
  if (type === "polyline") return pts.length >= 2;
  if (pts.length < 2) return false;
  const b = bbox(pts);
  return Math.hypot(b.w, b.h) > 4;
}

/**
 * Next name for a new mark in a layer (docs/data-model.md): find names like "Pour 6" or "C3",
 * take the most common word and the highest number, and add one.
 */
export function suggestName(layerName: string, existing: string[]) {
  type Group = { word: string; sep: string; n: number; max: number };
  const groups = new Map<string, Group>();
  for (const name of existing) {
    const m = /^(.*?[^\d\s])(\s*)(\d+)$/.exec(name.trim());
    if (!m) continue;
    const key = m[1].toLowerCase();
    const g = groups.get(key) ?? { word: m[1], sep: m[2] ? " " : "", n: 0, max: 0 };
    g.n++;
    g.max = Math.max(g.max, Number(m[3]));
    groups.set(key, g);
  }
  let best: Group | null = null;
  for (const g of groups.values()) if (!best || g.n > best.n || (g.n === best.n && g.max > best.max)) best = g;
  if (best) return `${best.word}${best.sep}${best.max + 1}`;
  return `${singular(layerName)} 1`;
}

function singular(layer: string) {
  const l = layer.trim();
  if (l.toLowerCase() === "slabs") return "Pour";
  if (/ies$/i.test(l)) return l.slice(0, -3) + "y";
  if (/[^s]s$/i.test(l)) return l.slice(0, -1);
  return l;
}

/** "Pour no." for slabs, plain "Name" elsewhere. */
export const nameLabel = (layerName: string) => (layerName.toLowerCase() === "slabs" ? "Pour no." : "Name");
export const dateLabel = (layerName: string) => (layerName.toLowerCase() === "slabs" ? "Pour date" : "Date");
export const datedLabel = (layerName: string) => (layerName.toLowerCase() === "slabs" ? "Poured on" : "Date");

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const parseIsoDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** 18/8 style, for labels on the drawing. */
export const shortDate = (iso: string | null) => (iso ? `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}` : "");

/** Tuesday 18 August 2026 */
export const longDate = (iso: string) =>
  parseIsoDate(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** 18 Aug, or 18 Aug 2025 when not this year. Works for dates and timestamps. */
export function dayMonth(value: string) {
  const d = value.length === 10 ? parseIsoDate(value) : new Date(value);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export const STATUS_LABEL: Record<Status, string> = { in_progress: "In progress", done: "Completed" };

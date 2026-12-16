"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import { openPdf } from "@/lib/pdf";
import { fetchDrawing } from "@/lib/storage";
import { bbox, defaultLineWidth, isUsable, squareFrom, type PageViewport, type Pt, type ShapeType, type Status } from "@/lib/marks";
import { LoadingLogo } from "@/components/loading-logo";

/** One shape on screen, points in page units (pdf.js viewport at scale 1). */
export type Item = { type: ShapeType; pts: Pt[]; closed?: boolean; text?: string | null; width?: number };

/** A mark ready to draw. */
/** A label someone moved or resized: centre and text size in page units. */
export type ShownLabel = { at: Pt; size: number };
export type ShownMark = { id: string; name: string; status: Status; date: string | null; items: Item[]; label?: ShownLabel | null };

/** The shapes drawn so far in this marking session. */
export type Session = Item[];

type View = { s: number; tx: number; ty: number };

const MAX_SCALE = 8;
const TAP_SLOP = 8; // screen px

type Props = {
  pdfPath: string;
  pageNumber: number;
  pageW: number;
  pageH: number;
  previewUrl: string | null;
  marks: ShownMark[];
  selectedId?: string | null;
  focusId?: string | null;
  mode: "view" | "draw";
  tool?: ShapeType;
  session?: Session;
  onSession?: (s: Session) => void;
  /** Marks being changed are hidden from the normal layer while drawing. */
  hideId?: string | null;
  onSelect?: (id: string | null) => void;
  onViewport?: (vp: PageViewport) => void;
  hint?: ReactNode;
  /** A button floating at the bottom right of the drawing (+ Mark on desktop). */
  action?: ReactNode;
  desktopControls?: boolean;
  /** Thickness for new lines and pen strokes, in page units. */
  lineWidth?: number;
  /** Show the session but do not change it (naming a new mark): pan and zoom only. */
  locked?: boolean;
  /** Zoom to this part of the page (page units) whenever `key` changes, keeping `bottom` px free for a sheet. */
  focus?: { key: string; rect: { x1: number; y1: number; w: number; h: number }; bottom?: number; right?: number } | null;
  /** Tap on an empty part of the drawing when nothing is selected (phones hide or show the controls). */
  onEmptyTap?: () => void;
  /** Space taken by floating controls, so the hint and zoom buttons sit clear of them. */
  insets?: { top?: number; bottom?: number };
  /** Move this mark's label by dragging it (BUG-002). Reports where it is now, in page units. */
  labelEdit?: { id: string; onChange: (l: ShownLabel) => void } | null;
};

export function DrawingView(props: Props) {
  const { pdfPath, pageNumber, pageW, pageH, previewUrl, marks, selectedId, focusId, tool = "box", session = EMPTY, onSession, hideId, onSelect, onViewport, hint, action, desktopControls, locked, focus, onEmptyTap, insets, labelEdit } = props;
  // A locked session is shown like a drawing in progress, but fingers only pan and zoom.
  const mode = locked ? "view" : props.mode;
  const lineWidth = props.lineWidth ?? defaultLineWidth(Math.max(pageW, pageH));

  const box = useRef<HTMLDivElement>(null);
  const baseHost = useRef<HTMLDivElement>(null);
  const detailHost = useRef<HTMLDivElement>(null);
  const pageRef = useRef<PDFPageProxy | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  useLayoutEffect(() => {
    viewRef.current = view;
  });
  const touched = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [baseScale, setBaseScale] = useState(0);
  // While a finger is down the session is drawn from `live`; it is handed back on release.
  const [live, setLive] = useState<Session | null>(null);
  const shownSession = live ?? session;
  // A magnified view above the finger while dragging a corner or drawing, so the point is not hidden.
  const [loupe, setLoupe] = useState<{ x: number; y: number; pt: Pt } | null>(null);
  const loupeCanvas = useRef<HTMLCanvasElement>(null);

  // ---- size and fit ----
  const fitView = useCallback(
    (w: number, h: number, rect?: { x1: number; y1: number; w: number; h: number }): View => {
      const r = rect ?? { x1: 0, y1: 0, w: pageW, h: pageH };
      const pad = rect ? 0.6 : 0.96;
      const s = Math.min(MAX_SCALE, Math.min(w / r.w, h / r.h) * pad);
      return { s, tx: w / 2 - (r.x1 + r.w / 2) * s, ty: h / 2 - (r.y1 + r.h / 2) * s };
    },
    [pageW, pageH],
  );

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      setSize({ w, h });
      if (!touched.current || !viewRef.current) setView(fitView(w, h));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitView]);

  // Zoom to a mark opened from the Latest list.
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || focused.current === focusId || !size.w) return;
    const m = marks.find((x) => x.id === focusId);
    if (!m) return;
    focused.current = focusId;
    const b = bbox(m.items.flatMap((i) => i.pts));
    const minSide = Math.max(pageW, pageH) / 12;
    const rect = { x1: b.x1 - Math.max(0, minSide - b.w) / 2, y1: b.y1 - Math.max(0, minSide - b.h) / 2, w: Math.max(b.w, minSide), h: Math.max(b.h, minSide) };
    touched.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- zooming to a mark once the box size is known
    setView(fitView(size.w, size.h, rect));
  }, [focusId, marks, size, fitView, pageW, pageH]);

  // Zoom to the shape being named, above the sheet.
  const focusKey = focus?.key ?? null;
  useEffect(() => {
    if (!focus || !size.w) return;
    const { rect, bottom = 0, right = 0 } = focus;
    const h = Math.max(120, size.h - bottom);
    const w = Math.max(120, size.w - right);
    const minSide = Math.max(pageW, pageH) / 14;
    const r = { x1: rect.x1 - Math.max(0, minSide - rect.w) / 2, y1: rect.y1 - Math.max(0, minSide - rect.h) / 2, w: Math.max(rect.w, minSide), h: Math.max(rect.h, minSide) };
    const v = fitView(w, h, r);
    touched.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- zooming once the sheet size is known
    setView(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, size.w, size.h]);

  // ---- load and render the PDF page ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const doc = await openPdf(await fetchDrawing(pdfPath));
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        pageRef.current = page;
        const vp1 = page.getViewport({ scale: 1 });
        onViewport?.(vp1 as unknown as PageViewport);
        const longEdge = window.innerWidth < 1024 ? 3072 : 4096;
        const scale = Math.min(longEdge / Math.max(vp1.width, vp1.height), 4);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.className = "absolute inset-0 h-full w-full";
        await page.render({ canvas, viewport, background: "#FFFFFF" }).promise;
        if (cancelled) return;
        baseHost.current?.replaceChildren(canvas);
        setBaseScale(scale);
        setLoaded(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfPath, pageNumber]);

  // Sharper detail of the visible part when zoomed in past the base render.
  useEffect(() => {
    const page = pageRef.current;
    if (!loaded || !page || !view || !size.w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const want = view.s * dpr;
    if (want <= baseScale * 1.1) {
      detailHost.current?.replaceChildren();
      return;
    }
    let task: { cancel(): void } | null = null;
    const timer = setTimeout(async () => {
      const x0 = Math.max(0, -view.tx / view.s), y0 = Math.max(0, -view.ty / view.s);
      const x1 = Math.min(pageW, (size.w - view.tx) / view.s), y1 = Math.min(pageH, (size.h - view.ty) / view.s);
      const w = x1 - x0, h = y1 - y0;
      if (w <= 0 || h <= 0) return;
      const S = Math.min(want, 4096 / Math.max(w, h));
      const viewport = page.getViewport({ scale: S, offsetX: -x0 * S, offsetY: -y0 * S });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(w * S);
      canvas.height = Math.ceil(h * S);
      Object.assign(canvas.style, { position: "absolute", left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
      const t = page.render({ canvas, viewport, background: "#FFFFFF" });
      task = t;
      try {
        await t.promise;
        detailHost.current?.replaceChildren(canvas);
      } catch {
        // cancelled by a newer pan or zoom
      }
    }, 220);
    return () => { clearTimeout(timer); task?.cancel(); };
  }, [view, loaded, baseScale, size, pageW, pageH]);

  // ---- helpers ----
  const toPagePt = useCallback((cx: number, cy: number): Pt => {
    const v = viewRef.current!;
    const r = box.current!.getBoundingClientRect();
    return [(cx - r.left - v.tx) / v.s, (cy - r.top - v.ty) / v.s];
  }, []);
  const local = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  };
  const zoomAt = useCallback((x: number, y: number, factor: number) => {
    setView((v) => {
      if (!v) return v;
      const fit = fitView(box.current!.clientWidth, box.current!.clientHeight).s;
      const s = Math.min(MAX_SCALE, Math.max(fit * 0.5, v.s * factor));
      const k = s / v.s;
      return { s, tx: x - (x - v.tx) * k, ty: y - (y - v.ty) * k };
    });
    touched.current = true;
  }, [fitView]);

  // ---- gestures ----
  type Gesture =
    | { kind: "pan"; sx: number; sy: number; v: View; moved: boolean; target: Element | null }
    | { kind: "pinch"; d0: number; mx: number; my: number; v: View }
    | { kind: "draw"; start: Pt; sx: number; sy: number; moved: boolean }
    | { kind: "handle"; item: number; index: number; anchor: Pt | null; moved: boolean; sx: number; sy: number }
    | { kind: "label"; sx: number; sy: number; start: Pt; size: number; moved: boolean }
    | { kind: "tap"; sx: number; sy: number; moved: boolean; v: View };
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);

  // Enter closes an open shape or finishes a line, like tapping its finishing dot.
  useEffect(() => {
    if (mode !== "draw") return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const last = session[session.length - 1];
      if (!last || !finishes(last, last.type === "shape" ? 0 : last.pts.length - 1)) return;
      e.preventDefault();
      onSession?.(finish(session));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mode, session, onSession]);

  function startPinch() {
    const [a, b] = [...pointers.current.values()];
    if (gesture.current?.kind === "draw" || gesture.current?.kind === "handle") setLive(null);
    gesture.current = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, v: viewRef.current! };
  }

  function onPointerDown(e: RPointerEvent) {
    if (!viewRef.current) return;
    const mouse = e.pointerType === "mouse";
    if (mouse && e.button !== 0 && e.button !== 1) return;
    if (mouse && e.button === 1) e.preventDefault(); // middle button: no browser autoscroll
    box.current!.setPointerCapture(e.pointerId);
    const p = local(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, p);
    touched.current = true;
    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2) return;

    const target = e.target as Element;
    // Dragging a label that is being adjusted.
    if (labelEdit && target.closest?.("[data-label-drag]")) {
      const lab = marks.find((m) => m.id === labelEdit.id)?.label;
      if (lab) {
        gesture.current = { kind: "label", sx: p.x, sy: p.y, start: lab.at, size: lab.size, moved: false };
        return;
      }
    }
    // Middle mouse button (wheel click) always pans, in any mode.
    if (mode === "view" || (mouse && e.button === 1)) {
      gesture.current = { kind: "pan", sx: p.x, sy: p.y, v: viewRef.current, moved: mode !== "view", target };
      return;
    }
    // draw mode
    const handle = target.closest?.("[data-handle]");
    if (handle) {
      const [item, index] = (handle.getAttribute("data-handle") ?? "0:0").split(":").map(Number);
      const it = session[item];
      if (it) {
        let anchor: Pt | null = null;
        if (it.type === "box" || it.type === "square") anchor = corners(it.pts)[(index + 2) % 4];
        gesture.current = { kind: "handle", item, index, anchor, moved: false, sx: p.x, sy: p.y };
        if (e.pointerType !== "mouse") setLoupe({ x: p.x, y: p.y, pt: toPagePt(e.clientX, e.clientY) });
        return;
      }
    }
    if (tool === "shape" || tool === "polyline" || tool === "text") {
      gesture.current = { kind: "tap", sx: p.x, sy: p.y, moved: false, v: viewRef.current };
      return;
    }
    const start = toPagePt(e.clientX, e.clientY);
    gesture.current = { kind: "draw", start, sx: p.x, sy: p.y, moved: false };
    if (tool === "pen") setLive([...session, { type: "pen", pts: [start], width: lineWidth }]);
    if (e.pointerType !== "mouse") setLoupe({ x: p.x, y: p.y, pt: start });
  }

  function onPointerMove(e: RPointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;

    if (g.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const fit = fitView(size.w, size.h).s;
      const s = Math.min(MAX_SCALE, Math.max(fit * 0.5, g.v.s * (d / g.d0)));
      const k = s / g.v.s;
      setView({ s, tx: mx - (g.mx - g.v.tx) * k, ty: my - (g.my - g.v.ty) * k });
      return;
    }
    if (g.kind === "label") {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 3) return;
      g.moved = true;
      const s = viewRef.current?.s ?? 1;
      labelEdit?.onChange({ at: [g.start[0] + (p.x - g.sx) / s, g.start[1] + (p.y - g.sy) / s], size: g.size });
      return;
    }
    if (g.kind === "pan" || g.kind === "tap") {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < TAP_SLOP) return;
      g.moved = true;
      setView({ ...g.v, tx: g.v.tx + p.x - g.sx, ty: g.v.ty + p.y - g.sy });
      return;
    }
    const pt = toPagePt(e.clientX, e.clientY);
    if (g.kind === "draw") {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 3) return;
      g.moved = true;
      if (tool === "pen") {
        setLive((cur) => {
          const list = cur ?? [...session, { type: "pen", pts: [g.start], width: lineWidth }];
          const pen = list[list.length - 1];
          const last = pen.pts[pen.pts.length - 1];
          if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) * (viewRef.current?.s ?? 1) < 2) return list;
          return [...list.slice(0, -1), { ...pen, pts: [...pen.pts, pt] }];
        });
      } else {
        const end = tool === "square" ? squareFrom(g.start, pt) : pt;
        setLive([...session, { type: tool, pts: [g.start, end] }]);
      }
      if (e.pointerType !== "mouse") setLoupe({ x: p.x, y: p.y, pt });
      return;
    }
    if (g.kind === "handle") {
      // A small wobble is still a tap on the dot (to close a shape or finish a line), not a drag.
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < TAP_SLOP) return;
      g.moved = true;
      setLive(session.map((it, k) => (k === g.item ? moveHandle(it, g.index, pt, g.anchor) : it)));
      if (e.pointerType !== "mouse") setLoupe({ x: p.x, y: p.y, pt });
    }
  }

  function onPointerUp(e: RPointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // finger lifted after a pinch: carry on panning with the one left
      if (g?.kind === "pinch" && pointers.current.size === 1) {
        const [only] = [...pointers.current.values()];
        gesture.current = { kind: "pan", sx: only.x, sy: only.y, v: viewRef.current!, moved: true, target: null };
      }
      return;
    }
    gesture.current = null;
    setLoupe(null);
    if (!g) return;

    if (g.kind === "pan") {
      if (!g.moved && props.mode === "view") {
        const id = g.target?.closest?.("[data-mark-id]")?.getAttribute("data-mark-id") ?? null;
        if (!id && !selectedId) onEmptyTap?.();
        else onSelect?.(id);
      }
      return;
    }
    if (g.kind === "tap") {
      if (g.moved) return;
      const pt = toPagePt(e.clientX, e.clientY);
      const last = session[session.length - 1];
      if (tool === "text") {
        // An empty note that was just placed moves; otherwise a new note starts.
        if (last?.type === "text" && !last.text?.trim()) onSession?.([...session.slice(0, -1), { ...last, pts: [pt] }]);
        else onSession?.([...session, { type: "text", pts: [pt], text: "" }]);
        return;
      }
      // Polyline: add a point, or finish when the last dot is tapped again.
      if (tool === "polyline") {
        if (last?.type === "polyline" && !last.closed) {
          const end = last.pts[last.pts.length - 1];
          const dist = Math.hypot(pt[0] - end[0], pt[1] - end[1]) * viewRef.current!.s;
          if (dist < 22) return onSession?.([...session.slice(0, -1), { ...last, closed: true }]);
          return onSession?.([...session.slice(0, -1), { ...last, pts: [...last.pts, pt] }]);
        }
        return onSession?.([...session, { type: "polyline", pts: [pt], width: lineWidth }]);
      }
      // Shape: add a corner, or close when the first dot is tapped again.
      if (last?.type === "shape" && !last.closed) {
        if (last.pts.length >= 3) {
          const first = last.pts[0];
          const dist = Math.hypot(pt[0] - first[0], pt[1] - first[1]) * viewRef.current!.s;
          if (dist < 22) return onSession?.([...session.slice(0, -1), { ...last, closed: true }]);
        }
        return onSession?.([...session.slice(0, -1), { ...last, pts: [...last.pts, pt] }]);
      }
      onSession?.([...session, { type: "shape", pts: [pt] }]);
      return;
    }
    if (g.kind === "draw") {
      const next = live;
      setLive(null);
      const added = next?.[next.length - 1];
      if (g.moved && next && added && isUsable(added.type, added.pts)) onSession?.(next);
      return;
    }
    if (g.kind === "handle") {
      const next = live;
      setLive(null);
      if (g.moved) {
        if (next) onSession?.(next);
        return;
      }
      // A tap on the first dot closes the shape; a tap on the last dot finishes the line (BUG-001).
      const it = session[g.item];
      if (it && g.item === session.length - 1 && finishes(it, g.index)) onSession?.(finish(session));
    }
  }

  function onWheel(e: React.WheelEvent) {
    if (!viewRef.current) return;
    const p = local(e.clientX, e.clientY);
    // Sideways trackpad swipes pan; the mouse wheel and pinches zoom, in every mode.
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      touched.current = true;
      setView((v) => (v ? { ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY } : v));
      return;
    }
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const step = e.ctrlKey ? dy * 0.01 : Math.max(-120, Math.min(120, dy)) * 0.002;
    zoomAt(p.x, p.y, Math.exp(-step));
  }

  // Stop the page itself from zooming or scrolling on wheel and Safari gestures.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const stop = (ev: Event) => ev.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    const noMiddle = (ev: MouseEvent) => { if (ev.button === 1) ev.preventDefault(); };
    el.addEventListener("mousedown", noMiddle);
    el.addEventListener("auxclick", noMiddle);
    el.addEventListener("gesturestart", stop);
    el.addEventListener("gesturechange", stop);
    return () => {
      el.removeEventListener("wheel", stop);
      el.removeEventListener("mousedown", noMiddle);
      el.removeEventListener("auxclick", noMiddle);
      el.removeEventListener("gesturestart", stop);
      el.removeEventListener("gesturechange", stop);
    };
  }, []);

  // ---- render ----
  const v = view;
  const scr = (pts: Pt[]): Pt[] => (v ? pts.map(([x, y]) => [x * v.s + v.tx, y * v.s + v.ty]) : []);
  const drawing = mode === "draw";
  const showSession = drawing || !!locked;
  const visible = marks.filter((m) => !(showSession && m.id === hideId));
  const longEdge = Math.max(pageW, pageH);
  const plan = v ? planLabels(visible, v, selectedId, longEdge) : new Map<string, LabelSpot>();

  // Adjusting a label that was placed automatically: hand its current place and size over, in page units.
  const editId = labelEdit?.id;
  const editHasLabel = !!marks.find((m) => m.id === editId)?.label;
  const editSpot = editId ? plan.get(editId) : undefined;
  useEffect(() => {
    if (!editId || editHasLabel || !editSpot || !v) return;
    labelEdit?.onChange({ at: [(editSpot.x - v.tx) / v.s, (editSpot.y - v.ty) / v.s], size: editSpot.fs / v.s });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when editing starts on a label with no saved place
  }, [editId, editHasLabel, !!editSpot]);

  // Draw the magnifier from the rendered page.
  useEffect(() => {
    const c = loupeCanvas.current;
    const base = baseHost.current?.firstElementChild as HTMLCanvasElement | null;
    if (!loupe || !c || !base || !viewRef.current) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const size = LOUPE * dpr;
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const zoom = viewRef.current.s * 2.2; // screen px per page unit inside the loupe
    const span = LOUPE / zoom; // page units across
    const k = base.width / pageW; // canvas px per page unit
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(base, (loupe.pt[0] - span / 2) * k, (loupe.pt[1] - span / 2) * k, span * k, span * k, 0, 0, size, size);
  }, [loupe, pageW]);

  return (
    <div
      ref={box}
      className={`relative h-full w-full touch-none overflow-clip bg-[#ECE8DF] select-none ${drawing ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onContextMenu={(e) => e.preventDefault()}
    >
      {v ? (
        <div
          className="absolute top-0 left-0 origin-top-left bg-white shadow-[0_2px_16px_rgba(26,25,23,0.12)]"
          style={{ width: pageW, height: pageH, transform: `translate(${v.tx}px, ${v.ty}px) scale(${v.s})` }}
        >
          {previewUrl && !loaded ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
          ) : null}
          <div ref={baseHost} className="absolute inset-0" />
          <div ref={detailHost} className="absolute inset-0" />
        </div>
      ) : null}

      {v ? (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          {visible.map((m) =>
            m.items.map((it, k) => (
              <MarkShape key={`${m.id}-${k}`} uid={`${m.id}-${k}`} type={it.type} pts={scr(it.pts)} width={(it.width ?? defaultLineWidth(longEdge)) * v.s} status={m.status} id={showSession ? undefined : m.id} selected={m.id === selectedId} faded={showSession} />
            )),
          )}
          {showSession
            ? shownSession.map((it, k) => (
                <MarkShape key={`s-${k}`} uid={`s-${k}`} type={it.type} pts={scr(it.pts)} width={(it.width ?? lineWidth) * v.s} status="in_progress" draft open={(it.type === "shape" || it.type === "polyline") && !it.closed} />
              ))
            : null}
          {drawing && !live
            ? session.flatMap((it, k) =>
                handlePoints(it).map((p, i) => {
                  const [[x, y]] = scr([p]);
                  const openEnd = k === session.length - 1 && !it.closed;
                  const finish =
                    (it.type === "shape" && i === 0 && openEnd && it.pts.length >= 3) ||
                    (it.type === "polyline" && i === it.pts.length - 1 && openEnd && it.pts.length >= 2);
                  return (
                    <g key={`h-${k}-${i}`}>
                      {finish ? <circle cx={x} cy={y} r={13} fill="none" stroke="#4B4FD6" strokeWidth={2} opacity={0.5} className="animate-pulse" /> : null}
                      <circle cx={x} cy={y} r={finish ? 7 : 5.5} fill={finish ? "#4B4FD6" : "#FFFFFF"} stroke={finish ? "#FFFFFF" : "#4B4FD6"} strokeWidth={2.5} />
                      {/* A bigger invisible target, so a finger can grab the small dot. */}
                      <circle data-handle={`${k}:${i}`} cx={x} cy={y} r={20} fill="transparent" className="pointer-events-auto cursor-move" />
                    </g>
                  );
                }),
              )
            : null}
        </svg>
      ) : null}

      {v
        ? (() => {
            return visible.map((m) => {
              const spot = plan.get(m.id);
              const sel = m.id === selectedId;
              const dragging = labelEdit?.id === m.id;
              const clickable = showSession ? "pointer-events-none opacity-60" : "cursor-pointer";
              const firstShape = m.items.find((it) => it.type !== "text");
              const notes = m.items.filter((it) => it.type === "text" && it.text);
              const edge = sel ? "#4B4FD6" : STYLE[m.status].edge;
              return (
                <span key={m.id}>
                  {/* Notes show with the label (or alone when the mark is only a note). */}
                  {(firstShape && !spot ? [] : notes).map((it, k) => {
                    const [[x, y]] = scr(it.pts);
                    return (
                      <span key={k} data-mark-id={m.id} role="button" aria-label={`${m.name}: ${it.text}`} className={`absolute flex items-center gap-0.5 rounded-lg border-2 bg-white px-1.5 py-0.5 text-xs font-extrabold whitespace-nowrap text-ink lg:px-2 lg:py-1 lg:text-sm ${sel ? "border-indigo" : "border-ink"} ${clickable}`} style={{ left: x, top: y }}>
                        {it.text}
                        {!firstShape && k === 0 && m.status === "done" ? <Tick size={11} /> : null}
                      </span>
                    );
                  })}
                  {firstShape && spot ? (
                    <span
                      data-mark-id={m.id}
                      data-label-drag={dragging ? "" : undefined}
                      role="button"
                      aria-label={dragging ? `Drag to move the ${m.name} label` : `${m.name}, ${m.status === "done" ? "done" : "in progress"}`}
                      className={`absolute flex -translate-x-1/2 -translate-y-1/2 items-center rounded-full bg-white/90 leading-none font-extrabold whitespace-nowrap text-ink shadow-[0_1px_3px_rgba(26,25,23,0.25)] ${dragging ? "cursor-move touch-none outline-2 outline-offset-4 outline-indigo outline-dashed" : clickable}`}
                      style={{ left: spot.x, top: spot.y, fontSize: spot.fs, padding: `${spot.fs * 0.22}px ${spot.fs * 0.5}px`, gap: spot.fs * 0.25, border: `${Math.max(0.5, spot.fs * 0.1)}px solid ${edge}` }}
                    >
                      {m.name}
                      {m.status === "done" ? <Tick size={Math.round(spot.fs * 0.85)} /> : null}
                    </span>
                  ) : null}
                </span>
              );
            });
          })()
        : null}

      {v && showSession
        ? shownSession.map((it, k) => {
            if (it.type !== "text" || !it.pts[0]) return null;
            const [[x, y]] = scr(it.pts);
            return (
              <span key={`t-${k}`} className="pointer-events-none absolute rounded-lg border-2 border-dashed border-ink bg-white px-2 py-1 text-sm font-extrabold whitespace-nowrap" style={{ left: x + 8, top: y + 8 }}>
                {it.text || "Type the note"}
              </span>
            );
          })
        : null}

      {loupe ? (
        <div
          className="pointer-events-none absolute z-10 overflow-hidden rounded-full border-[3px] border-white bg-white shadow-[0_6px_20px_rgba(26,25,23,0.35)]"
          style={{ width: LOUPE, height: LOUPE, left: Math.min(Math.max(8, loupe.x - LOUPE / 2), size.w - LOUPE - 8), top: loupe.y - LOUPE - 56 < 8 ? loupe.y + 56 : loupe.y - LOUPE - 56 }}
        >
          <canvas ref={loupeCanvas} className="size-full" />
          <span className="absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-indigo bg-white/60" />
        </div>
      ) : null}

      {!loaded && !failed ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {previewUrl ? (
            <span className="absolute right-3 rounded-full bg-ink/80 px-3 py-1.5 text-[13px] font-semibold text-white" style={{ top: (insets?.top ?? 0) + 12 }}>Loading the drawing</span>
          ) : (
            <LoadingLogo size={72} label="Loading the drawing" />
          )}
        </div>
      ) : null}
      {failed ? (
        <div className="absolute inset-x-4 rounded-card border border-orange bg-orange-tint px-4 py-3 text-[15px] text-orange-dark" style={{ top: (insets?.top ?? 0) + 16 }}>
          Could not open the full drawing. Check your signal. You can still see the preview.
        </div>
      ) : null}

      <div className="pointer-events-none absolute left-3 flex items-center gap-2 lg:left-5" style={{ bottom: (insets?.bottom ?? 0) + (desktopControls ? 20 : 12) }}>
        {desktopControls ? (
          <span className="pointer-events-auto hidden gap-2 lg:flex">
            <ZoomBtn label="Zoom in" onClick={() => zoomAt(size.w / 2, size.h / 2, 1.4)}>+</ZoomBtn>
            <ZoomBtn label="Zoom out" onClick={() => zoomAt(size.w / 2, size.h / 2, 1 / 1.4)}>−</ZoomBtn>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => { touched.current = false; setView(fitView(size.w, size.h)); }}
              className="h-11 rounded-full border-2 border-line bg-cream px-4 text-sm font-bold"
            >
              Fit
            </button>
          </span>
        ) : null}
        {hint ? <span className="rounded-full bg-ink/80 px-3 py-1.5 text-[13px] font-semibold text-white lg:flex lg:h-11 lg:items-center lg:px-4 lg:text-sm">{hint}</span> : null}
      </div>
      {action ? (
        <div className="absolute right-5" style={{ bottom: (insets?.bottom ?? 0) + 20 }} onPointerDown={(e) => e.stopPropagation()}>
          {action}
        </div>
      ) : null}
    </div>
  );
}

const LOUPE = 120;

function ZoomBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className="size-11 rounded-full border-2 border-line bg-cream text-xl font-bold"
    >
      {children}
    </button>
  );
}

// ---------- shapes ----------

const corners = (pts: Pt[]): Pt[] => {
  const [a, b] = pts;
  return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
};

const EMPTY: Session = [];

/** True when tapping dot `index` of this item should close it (first dot of a shape) or finish it (last dot of a line). */
function finishes(it: Item, index: number) {
  if (it.closed) return false;
  if (it.type === "shape") return index === 0 && it.pts.length >= 3;
  if (it.type === "polyline") return index === it.pts.length - 1 && it.pts.length >= 2;
  return false;
}

/** The session with its last item closed. */
function finish(session: Item[]): Item[] {
  const last = session[session.length - 1];
  return [...session.slice(0, -1), { ...last, closed: true }];
}

function handlePoints(d: Item): Pt[] {
  if (d.pts.length === 0) return [];
  switch (d.type) {
    case "box":
    case "square":
      return d.pts.length === 2 ? corners(d.pts) : [];
    case "pen":
      return [];
    default:
      return d.pts;
  }
}

function moveHandle(d: Item, i: number, p: Pt, anchor: Pt | null): Item {
  switch (d.type) {
    case "box":
      return { ...d, pts: [anchor!, p] };
    case "square":
      return { ...d, pts: [anchor!, squareFrom(anchor!, p)] };
    case "circle":
      if (i === 0) {
        const dx = p[0] - d.pts[0][0], dy = p[1] - d.pts[0][1];
        return { ...d, pts: d.pts.map(([x, y]) => [x + dx, y + dy] as Pt) };
      }
      return { ...d, pts: [d.pts[0], p] };
    default:
      return { ...d, pts: d.pts.map((q, j) => (j === i ? p : q)) };
  }
}

/** Where a mark's label sits: the middle of its biggest shape (the middle of the path for lines). */
function labelSpot(type: ShapeType, pts: Pt[]): Pt {
  if (type === "circle" && pts.length === 2) return pts[0];
  if ((type === "line" || type === "polyline" || type === "arrow" || type === "pen") && pts.length >= 2) {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let walked = 0;
    for (let i = 1; i < pts.length; i++) {
      const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (walked + seg >= total / 2 && seg > 0) {
        const t = (total / 2 - walked) / seg;
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      }
      walked += seg;
    }
    return pts[0];
  }
  if (type === "shape" && pts.length >= 3) {
    // Centre of the area, so odd shapes still get the label inside them.
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      const f = x1 * y2 - x2 * y1;
      a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
    }
    if (Math.abs(a) > 1e-6) return [cx / (3 * a), cy / (3 * a)];
  }
  const b = bbox(pts);
  return [b.x1 + b.w / 2, b.y1 + b.h / 2];
}

const shapeSize = (type: ShapeType, pts: Pt[]) => {
  if (type === "circle" && pts.length === 2) return Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) * 2;
  const b = bbox(pts);
  return Math.max(b.w, b.h);
};

/**
 * Labels are part of the drawing, like its own text: 1/160 of the page's long edge, so they shrink when
 * zoomed out. Zoomed in they stop growing at LABEL_MAX px, so a small mark such as a column stays visible.
 * A label that would cover its mark sits just above it instead (BUG-002). A label someone moved or
 * resized keeps its place and size. Labels never cover each other; bigger marks win, the selected one always shows.
 */
const LABEL_PART = 160;
const LABEL_MAX = 15; // screen px
type LabelSpot = { x: number; y: number; fs: number };
function planLabels(
  marks: { id: string; name: string; status: Status; items: { type: ShapeType; pts: Pt[] }[]; label?: ShownLabel | null }[],
  v: { s: number; tx: number; ty: number },
  selectedId: string | null | undefined,
  longEdge: number,
): Map<string, LabelSpot> {
  const out = new Map<string, LabelSpot>();
  const cands: { id: string; size: number; x: number; y: number; fs: number; w: number; h: number; sel: boolean; fixed: boolean }[] = [];
  const auto = Math.min((longEdge / LABEL_PART) * v.s, LABEL_MAX);
  const widthOf = (m: { name: string; status: Status }, fs: number) => (m.name.length * 0.62 + 1.1 + (m.status === "done" ? 1.1 : 0)) * fs;
  for (const m of marks) {
    const shapes = m.items.filter((it) => it.type !== "text" && it.pts.length);
    if (!shapes.length) continue;
    const sel = m.id === selectedId;
    const biggest = shapes.reduce((a, b) => (shapeSize(b.type, b.pts) > shapeSize(a.type, a.pts) ? b : a));
    const size = shapeSize(biggest.type, biggest.pts);
    if (m.label) {
      const fs = m.label.size * v.s;
      cands.push({ id: m.id, size, x: m.label.at[0] * v.s + v.tx, y: m.label.at[1] * v.s + v.ty, fs, w: widthOf(m, fs), h: fs * 1.5, sel, fixed: true });
      continue;
    }
    const fs = auto;
    const w = widthOf(m, fs), h = fs * 1.5;
    const [cx, cy] = labelSpot(biggest.type, biggest.pts);
    const x = cx * v.s + v.tx;
    let y = cy * v.s + v.ty;
    // Too big for the mark on screen: put it just above the mark so the shape and the linework under it show.
    const all = shapes.flatMap((it) => (it.type === "circle" && it.pts.length === 2 ? circleBox(it.pts) : it.pts));
    const b = bbox(all);
    if (w > b.w * v.s * 0.9 || h > b.h * v.s * 0.9) y = b.y1 * v.s + v.ty - h / 2 - Math.max(2, fs * 0.25);
    cands.push({ id: m.id, size, x, y, fs, w, h, sel, fixed: false });
  }
  cands.sort((a, b) => Number(b.sel) - Number(a.sel) || Number(b.fixed) - Number(a.fixed) || b.size - a.size);
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  for (const c of cands) {
    const hit = taken.some((t) => Math.abs(c.x - t.x) * 2 < c.w + t.w + 4 && Math.abs(c.y - t.y) * 2 < c.h + t.h + 2);
    if (hit && !c.sel) continue;
    taken.push(c);
    out.set(c.id, { x: c.x, y: c.y, fs: c.fs });
  }
  return out;
}

function circleBox(pts: Pt[]): Pt[] {
  const [cx, cy] = pts[0];
  const r = Math.hypot(pts[1][0] - cx, pts[1][1] - cy);
  return [[cx - r, cy - r], [cx + r, cy + r]];
}

/** Status colours (CLAUDE.md): orange in progress (dashed edge), green done (solid edge). */
const STYLE = {
  in_progress: { fill: "rgba(240,138,62,0.5)", edge: "#C45A12", dash: "9 6", line: "#E07A2A" },
  done: { fill: "rgba(46,157,91,0.42)", edge: "#17703D", dash: undefined, line: "#2E9D5B" },
} as const;

function pathOf(type: ShapeType, pts: Pt[], open?: boolean) {
  if ((type === "box" || type === "square") && pts.length === 2) {
    const b = bbox(pts);
    return `M${b.x1} ${b.y1}H${b.x2}V${b.y2}H${b.x1}Z`;
  }
  if (type === "circle" && pts.length === 2) {
    const [cx, cy] = pts[0];
    const r = Math.hypot(pts[1][0] - cx, pts[1][1] - cy);
    return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
  }
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ") + (open ? "" : " Z");
}

/**
 * One shape. Areas get a coloured edge drawn just inside their outline, with a thin white line on the
 * outline itself, so two pours side by side each keep their own edge. Lines and pen are highlighter
 * strokes at their own thickness.
 */
function MarkShape({ uid, type, pts, width, status, id, selected, faded, draft, open }: { uid: string; type: ShapeType; pts: Pt[]; width: number; status: Status; id?: string; selected?: boolean; faded?: boolean; draft?: boolean; open?: boolean }) {
  if (!pts.length || type === "text") return null;
  const st = STYLE[status];
  const hit = id ? { "data-mark-id": id, className: "pointer-events-auto cursor-pointer" } : {};
  const opacity = faded ? 0.45 : 1;

  if (type === "line" || type === "polyline" || type === "arrow" || type === "pen") {
    const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
    const sw = Math.max(3, width);
    const color = selected ? "#4B4FD6" : st.line;
    let head: string | null = null;
    if (type === "arrow" && pts.length >= 2) {
      const [x1, y1] = pts[pts.length - 2], [x2, y2] = pts[pts.length - 1];
      const a = Math.atan2(y2 - y1, x2 - x1), L = 18;
      head = `M${x2 - L * Math.cos(a - 0.45)} ${y2 - L * Math.sin(a - 0.45)} L${x2} ${y2} L${x2 - L * Math.cos(a + 0.45)} ${y2 - L * Math.sin(a + 0.45)}`;
    }
    return (
      <g opacity={opacity}>
        {id ? <path d={d} {...hit} stroke="transparent" strokeWidth={Math.max(24, sw + 10)} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
        <path d={d} stroke={color} strokeOpacity={0.62} strokeWidth={sw} strokeDasharray={draft ? "8 5" : undefined} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {head ? <path d={head} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
      </g>
    );
  }

  const d = pathOf(type, pts, open);
  // An open shape with three or more corners is filled as it grows, with a faint edge back to the first dot (BUG-001).
  if (open && type === "shape" && pts.length >= 3) {
    const [fx, fy] = pts[0];
    const [lx, ly] = pts[pts.length - 1];
    return (
      <g opacity={opacity}>
        <path d={pathOf(type, pts)} fill={st.fill} />
        <path d={d} fill="none" stroke="#4B4FD6" strokeWidth={2.5} strokeDasharray="8 5" strokeLinejoin="round" />
        <path d={`M${lx} ${ly}L${fx} ${fy}`} fill="none" stroke="#4B4FD6" strokeWidth={1.5} strokeDasharray="4 5" opacity={0.6} />
      </g>
    );
  }
  if (open || pts.length < 3 && type === "shape") {
    return <path d={d} fill="none" stroke="#4B4FD6" strokeWidth={2.5} strokeDasharray="8 5" strokeLinejoin="round" opacity={opacity} />;
  }
  const clip = `clip-${uid.replace(/[^a-zA-Z0-9-]/g, "")}`;
  const edge = selected ? "#4B4FD6" : draft ? "#4B4FD6" : st.edge;
  const band = selected ? 9 : 6; // twice the visible width, half is clipped away
  return (
    <g opacity={opacity}>
      <clipPath id={clip}>
        <path d={d} />
      </clipPath>
      <path d={d} fill={st.fill} {...hit} />
      <path d={d} fill="none" stroke={edge} strokeWidth={band} strokeDasharray={draft ? "8 5" : st.dash} clipPath={`url(#${clip})`} strokeLinejoin="round" />
      <path d={d} fill="none" stroke="#FFFFFF" strokeWidth={1.25} strokeLinejoin="round" />
    </g>
  );
}

function Tick({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#2E9D5B" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-label="Done" className="shrink-0">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

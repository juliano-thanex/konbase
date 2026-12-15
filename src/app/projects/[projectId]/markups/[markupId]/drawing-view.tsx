"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import { openPdf } from "@/lib/pdf";
import { fetchDrawing } from "@/lib/storage";
import { bbox, isUsable, shortDate, squareFrom, type PageViewport, type Pt, type ShapeType, type Status } from "@/lib/marks";
import { LoadingLogo } from "@/components/loading-logo";

/** One shape on screen, points in page units (pdf.js viewport at scale 1). */
export type Item = { type: ShapeType; pts: Pt[]; closed?: boolean; text?: string | null };

/** A mark ready to draw. */
export type ShownMark = { id: string; name: string; status: Status; date: string | null; items: Item[] };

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
  desktopControls?: boolean;
};

export function DrawingView(props: Props) {
  const { pdfPath, pageNumber, pageW, pageH, previewUrl, marks, selectedId, focusId, mode, tool = "box", session = EMPTY, onSession, hideId, onSelect, onViewport, hint, desktopControls } = props;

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
    | { kind: "handle"; item: number; index: number; anchor: Pt | null; moved: boolean }
    | { kind: "tap"; sx: number; sy: number; moved: boolean; v: View };
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);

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
        gesture.current = { kind: "handle", item, index, anchor, moved: false };
        return;
      }
    }
    if (tool === "shape" || tool === "polyline" || tool === "text") {
      gesture.current = { kind: "tap", sx: p.x, sy: p.y, moved: false, v: viewRef.current };
      return;
    }
    const start = toPagePt(e.clientX, e.clientY);
    gesture.current = { kind: "draw", start, sx: p.x, sy: p.y, moved: false };
    if (tool === "pen") setLive([...session, { type: "pen", pts: [start] }]);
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
          const list = cur ?? [...session, { type: "pen", pts: [g.start] }];
          const pen = list[list.length - 1];
          const last = pen.pts[pen.pts.length - 1];
          if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) * (viewRef.current?.s ?? 1) < 2) return list;
          return [...list.slice(0, -1), { type: "pen", pts: [...pen.pts, pt] }];
        });
      } else {
        const end = tool === "square" ? squareFrom(g.start, pt) : pt;
        setLive([...session, { type: tool, pts: [g.start, end] }]);
      }
      return;
    }
    if (g.kind === "handle") {
      g.moved = true;
      setLive(session.map((it, k) => (k === g.item ? moveHandle(it, g.index, pt, g.anchor) : it)));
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
    if (!g) return;

    if (g.kind === "pan") {
      if (!g.moved) {
        const id = g.target?.closest?.("[data-mark-id]")?.getAttribute("data-mark-id") ?? null;
        onSelect?.(id);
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
        return onSession?.([...session, { type: "polyline", pts: [pt] }]);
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
      if (g.moved && next) onSession?.(next);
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

  return (
    <div
      ref={box}
      className={`relative h-full w-full touch-none overflow-hidden bg-[#ECE8DF] select-none ${drawing ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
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
          {marks.filter((m) => !(drawing && m.id === hideId)).map((m) =>
            m.items.map((it, k) => (
              <MarkShape key={`${m.id}-${k}`} type={it.type} pts={scr(it.pts)} status={m.status} id={drawing ? undefined : m.id} selected={m.id === selectedId} faded={drawing} />
            )),
          )}
          {drawing
            ? shownSession.map((it, k) => (
                <MarkShape key={`s-${k}`} type={it.type} pts={scr(it.pts)} status="in_progress" draft open={it.type === "shape" && !it.closed} />
              ))
            : null}
          {drawing && !live
            ? session.flatMap((it, k) =>
                handlePoints(it).map((p, i) => {
                  const [[x, y]] = scr([p]);
                  const openEnd = k === session.length - 1 && !it.closed;
                  const first =
                    (it.type === "shape" && i === 0 && openEnd && it.pts.length >= 3) ||
                    (it.type === "polyline" && i === it.pts.length - 1 && openEnd && it.pts.length >= 2);
                  return (
                    <circle key={`h-${k}-${i}`} data-handle={`${k}:${i}`} cx={x} cy={y} r={first ? 12 : 9} fill={first ? "#4B4FD6" : "#FFFFFF"} stroke="#1A1917" strokeWidth={3} className="pointer-events-auto cursor-move" />
                  );
                }),
              )
            : null}
        </svg>
      ) : null}

      {v
        ? (() => {
            const plan = planLabels(marks.filter((m) => !(drawing && m.id === hideId)), scr, selectedId);
            return marks
            .filter((m) => !(drawing && m.id === hideId))
            .map((m) => {
              const level = plan.get(m.id) ?? null;
              const sel = m.id === selectedId;
              const ring = sel ? "border-indigo ring-2 ring-indigo" : "border-ink";
              const clickable = drawing ? "pointer-events-none opacity-60" : "cursor-pointer";
              const notes = m.items.filter((it) => it.type === "text" && it.text);
              const firstShape = m.items.find((it) => it.type !== "text");
              const tick = m.status === "done" ? <Tick /> : null;
              return (
                <span key={m.id}>
                  {(firstShape && !level ? [] : notes).map((it, k) => {
                    const [[x, y]] = scr(it.pts);
                    return (
                      <span key={k} data-mark-id={m.id} role="button" aria-label={`${m.name}: ${it.text}`} className={`absolute flex items-center gap-0.5 rounded-lg border-2 bg-white px-1.5 py-0.5 text-xs font-extrabold whitespace-nowrap text-ink lg:px-2 lg:py-1 lg:text-sm ${ring} ${clickable}`} style={{ left: x, top: y }}>
                        {it.text}
                        {!firstShape && k === 0 ? tick : null}
                      </span>
                    );
                  })}
                  {firstShape && level
                    ? (() => {
                        const [[x, y]] = scr([labelAnchor(firstShape.type, firstShape.pts)]);
                        return (
                          <span
                            data-mark-id={m.id}
                            role="button"
                            aria-label={`${m.name}, ${m.status === "done" ? "done" : "in progress"}`}
                            className={`absolute flex items-center gap-1 rounded-lg border-2 bg-white px-1.5 py-0.5 text-[11px] leading-tight font-extrabold whitespace-nowrap text-ink lg:px-2 lg:py-1 lg:text-sm ${ring} ${clickable}`}
                            style={{ left: x + 4, top: y + 4 }}
                          >
                            {m.name}
                            {m.date && level === "full" ? <span className="font-semibold text-muted">{shortDate(m.date)}</span> : null}
                            {tick}
                          </span>
                        );
                      })()
                    : null}
                </span>
              );
            });
          })()
        : null}

      {v && drawing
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

      {!loaded && !failed ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {previewUrl ? (
            <span className="absolute top-3 right-3 rounded-full bg-ink/80 px-3 py-1.5 text-[13px] font-semibold text-white">Loading the drawing</span>
          ) : (
            <LoadingLogo size={72} label="Loading the drawing" />
          )}
        </div>
      ) : null}
      {failed ? (
        <div className="absolute inset-x-4 top-4 rounded-card border border-orange bg-orange-tint px-4 py-3 text-[15px] text-orange-dark">
          Could not open the full drawing. Check your signal. You can still see the preview.
        </div>
      ) : null}

      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 lg:bottom-5 lg:left-5">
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
    </div>
  );
}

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

function Tick() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E9D5B" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-label="Done">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

// ---------- shapes ----------

const corners = (pts: Pt[]): Pt[] => {
  const [a, b] = pts;
  return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
};

const EMPTY: Session = [];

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

function labelAnchor(type: ShapeType, pts: Pt[]): Pt {
  if (type === "circle" && pts.length === 2) {
    const r = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    return [pts[0][0] - r * 0.7, pts[0][1] - r * 0.7];
  }
  if (type === "line" || type === "polyline" || type === "arrow" || type === "pen" || type === "text") return pts[0];
  const b = bbox(pts);
  return [b.x1, b.y1];
}

/**
 * Which marks get a label, and how much of it. The mark itself always shows; the label is extra.
 * A label shows only when the mark is big enough on screen to carry it, and never on top of another
 * label (bigger marks win). Zoom in to see the rest. The selected mark always keeps its full label.
 */
function planLabels(
  marks: { id: string; name: string; date: string | null; status: Status; items: { type: ShapeType; pts: Pt[] }[] }[],
  scr: (pts: Pt[]) => Pt[],
  selectedId: string | null | undefined,
): Map<string, "full" | "name" | null> {
  const big = typeof window !== "undefined" && window.innerWidth >= 1024;
  const charW = big ? 8.6 : 7;
  const h = big ? 30 : 24;
  const out = new Map<string, "full" | "name" | null>();
  const cands: { id: string; size: number; x: number; y: number; name: number; date: number; sel: boolean }[] = [];
  for (const m of marks) {
    const shapes = m.items.filter((it) => it.type !== "text" && it.pts.length);
    if (!shapes.length) continue;
    const pts = scr(shapes.flatMap((it) => it.pts));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const first = shapes[0];
    const [[x, y]] = scr([labelAnchor(first.type, first.pts)]);
    const tick = m.status === "done" ? 16 : 0;
    cands.push({ id: m.id, size, x: x + 4, y: y + 4, name: m.name.length * charW + 20 + tick, date: m.date ? 6 * charW : 0, sel: m.id === selectedId });
  }
  cands.sort((a, b) => Number(b.sel) - Number(a.sel) || b.size - a.size);
  const taken: [number, number, number, number][] = [];
  const free = (x: number, y: number, w: number) => !taken.some(([ax, ay, aw, ah]) => x < ax + aw + 4 && x + w + 4 > ax && y < ay + ah + 2 && y + h + 2 > ay);
  for (const c of cands) {
    let level: "full" | "name" | null = c.sel || c.size >= c.name + c.date + 24 ? "full" : c.size >= Math.max(40, c.name * 0.8) ? "name" : null;
    if (level === "full" && !c.sel && !free(c.x, c.y, c.name + c.date)) level = "name";
    if (level === "name" && !c.sel && !free(c.x, c.y, c.name)) level = null;
    if (level) taken.push([c.x, c.y, level === "full" ? c.name + c.date : c.name, h]);
    out.set(c.id, level);
  }
  return out;
}

const STYLE = {
  in_progress: { fill: "rgba(240,138,62,0.5)", stroke: "#1A1917", dash: "6 4", line: "#D9701F", lineDash: "10 6" },
  done: { fill: "rgba(46,157,91,0.42)", stroke: "rgba(26,25,23,0.55)", dash: undefined, line: "#2E9D5B", lineDash: undefined },
} as const;

function MarkShape({ type, pts, status, id, selected, faded, draft, open }: { type: ShapeType; pts: Pt[]; status: Status; id?: string; selected?: boolean; faded?: boolean; draft?: boolean; open?: boolean }) {
  if (!pts.length || type === "text") return null;
  const st = STYLE[status];
  const hit = id ? { "data-mark-id": id, className: "pointer-events-auto cursor-pointer" } : {};
  const opacity = faded ? 0.45 : 1;
  const sw = selected ? 3.5 : draft ? 3 : 2;
  const stroke = selected ? "#4B4FD6" : st.stroke;
  const dash = draft ? "8 5" : st.dash;

  if (type === "line" || type === "polyline" || type === "arrow" || type === "pen") {
    const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
    const color = selected ? "#4B4FD6" : st.line;
    let head: string | null = null;
    if (type === "arrow" && pts.length >= 2) {
      const [x1, y1] = pts[pts.length - 2], [x2, y2] = pts[pts.length - 1];
      const a = Math.atan2(y2 - y1, x2 - x1), L = 18;
      head = `M${x2 - L * Math.cos(a - 0.45)} ${y2 - L * Math.sin(a - 0.45)} L${x2} ${y2} L${x2 - L * Math.cos(a + 0.45)} ${y2 - L * Math.sin(a + 0.45)}`;
    }
    return (
      <g opacity={opacity}>
        {id ? <path d={d} {...hit} stroke="transparent" strokeWidth={24} fill="none" /> : null}
        <path d={d} stroke={color} strokeWidth={5} strokeDasharray={type === "pen" ? undefined : st.lineDash} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {head ? <path d={head} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
      </g>
    );
  }
  if (type === "circle" && pts.length === 2) {
    const r = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    return <circle cx={pts[0][0]} cy={pts[0][1]} r={r} fill={st.fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} opacity={opacity} {...hit} />;
  }
  if ((type === "box" || type === "square") && pts.length === 2) {
    const b = bbox(pts);
    return <rect x={b.x1} y={b.y1} width={b.w} height={b.h} fill={st.fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} opacity={opacity} {...hit} />;
  }
  // shape (area)
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ") + (open ? "" : " Z");
  return <path d={d} fill={pts.length >= 3 ? st.fill : "none"} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} strokeLinejoin="round" opacity={opacity} {...hit} />;
}

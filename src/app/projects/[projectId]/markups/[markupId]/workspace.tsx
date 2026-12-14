"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { STANDARD_LAYERS } from "@/lib/layers";
import { isUsable, shapesOf, suggestName, toPage, toPdf, type Layer, type Mark, type PageViewport, type ShapeType, type Status } from "@/lib/marks";
import { Logo } from "@/components/ui";
import { DrawingView, type Item, type Session, type ShownMark } from "./drawing-view";
import { MarkForm } from "./mark-form";
import { MarkSheet } from "./mark-sheet";

type Markup = { id: string; reference: string; pdf_path: string; page_number: number; page_width: number; page_height: number };

type Props = {
  projectId: string;
  projectName: string;
  markup: Markup;
  previewUrl: string | null;
  layers: Layer[];
  marks: Mark[];
  initialLayerId: string | null;
  initialMarkId: string | null;
  canEdit: boolean;
};

/** Shapes worth saving: big enough, notes with words, shapes with at least three corners. */
const usable = (session: Session) =>
  session.filter((it) => (it.type === "text" ? !!it.text?.trim() && it.pts.length === 1 : isUsable(it.type, it.pts)));

const TOOLS: { id: ShapeType; label: string; icon: string; hint: string }[] = [
  { id: "box", label: "Box", icon: "M4 6h16v12H4z", hint: "Drag across the drawing to draw a box over the pour. Draw as many as you need." },
  { id: "square", label: "Square", icon: "M5 5h14v14H5z", hint: "Drag to draw a square. It stays square." },
  { id: "circle", label: "Circle", icon: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16", hint: "Drag out from the centre to draw a circle." },
  { id: "shape", label: "Shape", icon: "M4 18 7 5l10 3 3 10z", hint: "Tap each corner. Tap the first dot again to close." },
  { id: "line", label: "Line", icon: "M4 20 20 4", hint: "Drag from start to end. Good for walls and pipes." },
  { id: "polyline", label: "Polyline", icon: "M3 18 9 8l6 8 6-11", hint: "Tap each point along the run. Tap the last dot again to finish." },
  { id: "arrow", label: "Arrow", icon: "M4 20 20 4M11 4h9v9", hint: "Drag from the note to the thing it points at." },
  { id: "pen", label: "Pen", icon: "M4 17c3-6 5 2 8-3s4-6 8-7", hint: "Draw freely with your finger." },
  { id: "text", label: "Text", icon: "M5 6h14M12 6v13", hint: "Tap where the note goes, then type." },
];

const desktopQuery = "(min-width: 1024px)";
function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(desktopQuery);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  );
}

export function Workspace({ projectId, projectName, markup, previewUrl, layers: initialLayers, marks: initialMarks, initialLayerId, initialMarkId, canEdit }: Props) {
  const isDesktop = useIsDesktop();
  const [layers, setLayers] = useState(initialLayers);
  const [marks, setMarks] = useState(initialMarks);
  const [layerId, setLayerId] = useState(initialLayerId ?? initialLayers[0]?.id ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(initialMarkId);
  const [mode, setMode] = useState<"view" | "draw" | "form" | "edit" | "redraw">("view");
  const [tool, setTool] = useState<ShapeType>("box");
  // Every change in a marking session is a step, so Undo walks back one at a time.
  const [history, setHistory] = useState<Session[]>([]);
  const [savingShape, setSavingShape] = useState(false);
  const [vp, setVp] = useState<PageViewport | null>(null);
  const [addingLayer, setAddingLayer] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const layer = layers.find((l) => l.id === layerId) ?? layers[0];
  const session: Session = history.length ? history[history.length - 1] : [];
  const keep = usable(session);
  const layerMarks = useMemo(() => marks.filter((m) => m.layer_id === layer?.id), [marks, layer?.id]);
  const selected = selectedId ? marks.find((m) => m.id === selectedId) ?? null : null;
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const m of marks) c.set(m.layer_id, (c.get(m.layer_id) ?? 0) + 1);
    return c;
  }, [marks]);
  const done = layerMarks.filter((m) => m.status === "done").length;
  const inProgress = layerMarks.length - done;
  const suggested = suggestName(layer?.name ?? "", layerMarks.map((m) => m.name));
  const drawing = mode === "draw" || mode === "redraw" || (isDesktop && mode === "form");

  const shown: ShownMark[] = useMemo(
    () =>
      vp
        ? layerMarks
            .map((m) => ({
              id: m.id,
              name: m.name,
              status: m.status,
              date: m.pour_date,
              items: shapesOf(m).map((sh) => ({ type: sh.type, pts: toPage(vp, sh.points), text: sh.text ?? null, closed: true })),
            }))
        : [],
    [vp, layerMarks],
  );

  // Keep the address in step so a refresh or a shared link opens the same layer and mark.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (layer?.id) url.searchParams.set("layer", layer.id);
    if (selectedId) url.searchParams.set("mark", selectedId);
    else url.searchParams.delete("mark");
    window.history.replaceState(window.history.state, "", url);
  }, [layer?.id, selectedId]);

  const cancelDraw = useCallback(() => {
    setHistory([]);
    setMode("view");
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (mode === "redraw") { setHistory([]); setMode("view"); }
      else if (mode !== "view") cancelDraw();
      else setSelectedId(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mode, cancelDraw]);

  function startDraw() {
    setSelectedId(null);
    setHistory([]);
    setMode("draw");
  }

  /** Change the shapes of a mark that already exists: add more, move or undo. */
  function startRedraw(mark: Mark) {
    if (!vp) return;
    const items: Item[] = shapesOf(mark).map((sh) => ({ type: sh.type, pts: toPage(vp, sh.points), text: sh.text ?? null, closed: true }));
    setHistory([items]);
    setMode("redraw");
  }

  const toSaved = (items: Item[]) =>
    items.map((it) => ({ type: it.type, points: toPdf(vp!, it.pts), ...(it.type === "text" ? { text: it.text?.trim() ?? "" } : {}) }));

  async function saveRedraw() {
    const mark = selected;
    if (!mark || !keep.length) return;
    setSavingShape(true);
    const shapes = toSaved(keep);
    const firstText = keep.find((i) => i.type === "text")?.text?.trim() || null;
    const { data, error } = await createClient()
      .from("marks")
      .update({ geometry: { shapes }, shape_type: keep[0].type, label_text: firstText })
      .eq("id", mark.id)
      .select()
      .single();
    setSavingShape(false);
    if (error || !data) return setNotice("Could not save the drawing. Check your signal and try again.");
    setMarks((ms) => ms.map((m) => (m.id === mark.id ? (data as Mark) : m)));
    setHistory([]);
    setMode("view");
  }

  function pickLayer(id: string) {
    setLayerId(id);
    setSelectedId(null);
    if (mode !== "view") cancelDraw();
  }

  async function changeStatus(mark: Mark, status: Status) {
    setMarks((ms) => ms.map((m) => (m.id === mark.id ? { ...m, status } : m)));
    const { data, error } = await createClient().from("marks").update({ status }).eq("id", mark.id).select().single();
    if (error || !data) {
      setMarks((ms) => ms.map((m) => (m.id === mark.id ? { ...m, status: mark.status } : m)));
      setNotice("Could not change the status. Check your signal and try again.");
    } else setMarks((ms) => ms.map((m) => (m.id === mark.id ? (data as Mark) : m)));
  }

  function onSaved(mark: Mark) {
    setMarks((ms) => (ms.some((m) => m.id === mark.id) ? ms.map((m) => (m.id === mark.id ? mark : m)) : [...ms, mark]));
    setHistory([]);
    setMode("view");
    setSelectedId(mark.id);
  }

  const pushSession = (next: Session) => setHistory((h) => [...h, next]);
  const undo = () => setHistory((h) => h.slice(0, mode === "redraw" ? Math.max(1, h.length - 1) : -1));
  const canUndo = mode === "redraw" ? history.length > 1 : history.length > 0;
  const draftReady = keep.length > 0;
  const toolDef = TOOLS.find((t) => t.id === tool)!;
  const last = session[session.length - 1];
  const count = keep.length ? `${keep.length} shape${keep.length === 1 ? "" : "s"} so far. ` : "";
  const drawHint =
    last?.type === "shape" && !last.closed && last.pts.length >= 3
      ? "Tap the first dot to close the shape."
      : last?.type === "polyline" && !last.closed && tool === "polyline"
        ? last.pts.length >= 2
          ? "Tap the next point. Tap the last dot again to finish."
          : "Tap the next point."
      : count
        ? `${count}Add more, drag the dots to adjust, or press Done.`
        : toolDef.hint;

  if (!layer) {
    return <p className="p-6 text-muted">This drawing has no layers.</p>;
  }

  // ---------- pieces ----------
  const tabs = (
    <div className="flex min-w-0 gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] lg:flex-wrap lg:overflow-visible lg:p-0">
      {layers.map((l) => {
        const on = l.id === layer.id;
        return (
          <button
            key={l.id}
            type="button"
            aria-pressed={on}
            onClick={() => pickLayer(l.id)}
            className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full border-2 px-3 text-sm font-bold lg:px-4 lg:text-[15px] ${on ? "border-indigo bg-indigo text-white" : "border-line bg-cream text-ink hover:border-indigo"}`}
          >
            {l.name}
            <span className={`rounded-full px-1.5 py-px text-xs font-extrabold ${on ? "bg-white/25" : "bg-[#ECE7DC]"}`}>{counts.get(l.id) ?? 0}</span>
          </button>
        );
      })}
      <button
        type="button"
        hidden={!canEdit}
        aria-label="Add a layer"
        onClick={() => setAddingLayer(true)}
        className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-[#BDB6A6] px-3 text-[15px] font-bold hover:border-indigo"
      >
        +<span className="hidden lg:inline">&nbsp;Layer</span>
      </button>
    </div>
  );

  const statusChips = (cls: string) => (
    <>
      <span className={`flex items-center gap-[7px] rounded-full text-sm font-bold ${cls}`}>
        <span className="size-3 rounded-full bg-orange outline-2 outline-offset-1 outline-ink outline-dashed" />
        In progress {inProgress}
      </span>
      <span className={`flex items-center gap-[7px] rounded-full text-sm font-bold ${cls}`}>
        <span className="size-3 rounded-full bg-green" />
        Done {done}
      </span>
    </>
  );

  const toolGrid = (
    <div className="grid grid-cols-5 gap-1.5 lg:grid-cols-4 lg:gap-2">
      {TOOLS.map((t) => {
        const on = t.id === tool;
        return (
          <button
            key={t.id}
            type="button"
            aria-pressed={on}
            onClick={() => setTool(t.id)}
            className={`flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-[18px] border-2 lg:h-14 ${on ? "border-indigo bg-indigo text-white" : "border-line bg-cream text-ink hover:border-indigo"}`}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={t.icon} />
            </svg>
            <span className="max-w-full truncate px-0.5 text-[12px] font-bold lg:text-[13px]">{t.label}</span>
          </button>
        );
      })}
    </div>
  );

  const hintRow = (
    <div className="flex items-center gap-2.5">
      {last?.type === "text" && tool === "text" ? (
        <input
          autoFocus
          value={last.text ?? ""}
          placeholder="Type the note"
          aria-label="Note text"
          maxLength={80}
          onChange={(e) => setHistory((h) => [...h.slice(0, -1), [...session.slice(0, -1), { ...last, text: e.target.value }]])}
          className="h-12 min-w-0 grow rounded-full border-2 border-indigo bg-white px-4 text-base font-bold outline-none"
        />
      ) : (
        <p className="m-0 grow text-[15px] leading-snug font-semibold">{drawHint}</p>
      )}
      <button
        type="button"
        aria-label="Undo"
        onClick={undo}
        disabled={!canUndo}
        className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-cream disabled:opacity-40"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1A1917" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
        </svg>
      </button>
    </div>
  );

  const createInput = keep.length
    ? {
        layerId: layer.id,
        shapeType: keep[0].type,
        geometry: () => ({ shapes: toSaved(keep) }),
        labelText: keep.find((i) => i.type === "text")?.text?.trim() || null,
      }
    : null;

  const back = `/projects/${projectId}`;
  const sub = `${layer.name} layer · ${done} of ${layerMarks.length} done`;

  // ---------- header ----------
  let header: React.ReactNode;
  if (isDesktop) {
    header = (
      <header className="flex min-h-[76px] flex-wrap items-center gap-3.5 border-b border-line-soft bg-cream px-6 py-3.5">
        <Link href={back} aria-label="Back to markups" className="flex size-11 items-center justify-center rounded-full border-2 border-line text-ink hover:border-indigo">
          <BackIcon />
        </Link>
        <Logo size={36} />
        <div className="mr-3 flex flex-col">
          <span className="text-[19px] font-extrabold">{markup.reference}</span>
          <span className="text-[13px] text-muted">{projectName} · {sub}</span>
        </div>
        <div className="mr-auto">{tabs}</div>
        {statusChips("h-10 bg-paper px-3.5")}
      </header>
    );
  } else if (mode === "draw" || mode === "redraw") {
    header = (
      <div className="flex items-center gap-2.5 px-4 pt-[max(env(safe-area-inset-top),16px)] pb-3">
        <button type="button" onClick={() => (mode === "redraw" ? (setHistory([]), setMode("view")) : cancelDraw())} className="flex h-11 items-center rounded-full border-2 border-line bg-cream px-4 text-[15px] font-bold">
          Cancel
        </button>
        <div className="flex h-11 min-w-0 grow items-center justify-center gap-1.5 truncate rounded-full bg-indigo-tint px-2 text-[15px] font-bold">
          <span className="truncate text-indigo-dark">{layer.name}</span>·<span className="truncate">{mode === "redraw" ? selected?.name : suggested}</span>
        </div>
        <button
          type="button"
          onClick={() => (mode === "redraw" ? saveRedraw() : setMode("form"))}
          disabled={!draftReady || savingShape}
          className="flex h-11 items-center rounded-full bg-indigo px-[18px] text-[15px] font-bold text-white disabled:opacity-40"
        >
          Done
        </button>
      </div>
    );
  } else if (mode === "form" || mode === "edit") {
    header = (
      <div className="flex items-center gap-3 px-5 pt-[max(env(safe-area-inset-top),16px)]">
        <button
          type="button"
          aria-label={mode === "form" ? "Back to drawing" : "Back"}
          onClick={() => setMode(mode === "form" ? "draw" : "view")}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-cream"
        >
          <BackIcon />
        </button>
        <div className="flex min-w-0 flex-col">
          <h1 className="text-2xl font-extrabold tracking-[-0.5px]">{mode === "form" ? "New mark" : `Edit ${selected?.name ?? "mark"}`}</h1>
          <span className="truncate text-[13px] text-muted">{markup.reference} · {layer.name}</span>
        </div>
      </div>
    );
  } else {
    header = (
      <>
        <div className="flex items-center gap-3 px-4 pt-[max(env(safe-area-inset-top),16px)] pb-2.5">
          <Link href={back} aria-label="Back to markups" className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-cream text-ink">
            <BackIcon />
          </Link>
          <div className="flex min-w-0 grow flex-col">
            <span className="truncate text-xl font-extrabold">{markup.reference}</span>
            <span className="text-[13px] text-muted">{sub}</span>
          </div>
        </div>
        {tabs}
      </>
    );
  }

  // ---------- panel (phone: below the drawing; desktop: side panel) ----------
  let panel: React.ReactNode = null;
  const formCommon = {
    projectId,
    markupId: markup.id,
    layerName: layer.name,
    location: markup.reference,
    suggestedName: suggested,
    takenNames: layerMarks.map((m) => m.name),
    onSaved,
  };
  if (isDesktop) {
    let body: React.ReactNode;
    if (mode === "draw" || mode === "form") {
      body = (
        <>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[26px] font-extrabold tracking-[-0.5px]">New mark</h2>
            <span className="rounded-full bg-indigo-tint px-3 py-1.5 text-sm font-bold text-indigo-dark">{layer.name}</span>
          </div>
          <div className="mt-4">
            <MarkForm
              key={`new-${layer.id}`}
              {...formCommon}
              create={createInput}
              canSave={draftReady}
              onCancel={cancelDraw}
              top={
                <div className="mb-5 flex flex-col gap-3 border-b border-line-soft pb-5">
                  <span className="text-lg font-extrabold">Draw it</span>
                  {toolGrid}
                  {hintRow}
                </div>
              }
            />
          </div>
        </>
      );
    } else if (mode === "redraw" && selected) {
      body = (
        <>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[26px] font-extrabold tracking-[-0.5px]">Change {selected.name}</h2>
            <span className="rounded-full bg-indigo-tint px-3 py-1.5 text-sm font-bold text-indigo-dark">{layer.name}</span>
          </div>
          <div className="mt-4">{toolGrid}</div>
          <div className="mt-3">{hintRow}</div>
          <div className="mt-6 grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" onClick={() => { setHistory([]); setMode("view"); }} className="h-[54px] rounded-full border-2 border-line bg-cream px-6 text-base font-bold hover:border-indigo">
              Cancel
            </button>
            <button type="button" onClick={saveRedraw} disabled={!draftReady || savingShape} className="h-[54px] rounded-full bg-indigo text-base font-bold text-white hover:bg-indigo-dark disabled:opacity-50">
              {savingShape ? "Saving" : "Save drawing"}
            </button>
          </div>
        </>
      );
    } else if (mode === "edit" && selected) {
      body = (
        <>
          <h2 className="mb-4 text-[26px] font-extrabold tracking-[-0.5px]">Edit {selected.name}</h2>
          <MarkForm key={`edit-${selected.id}`} {...formCommon} edit={selected} onCancel={() => setMode("view")} />
        </>
      );
    } else if (selected) {
      body = (
        <MarkSheet
          key={selected.id}
          mark={selected}
          location={markup.reference}
          layerName={layer.name}
          projectId={projectId}
          markupId={markup.id}
          compact
          canEdit={canEdit}
          onStatus={(s) => changeStatus(selected, s)}
          onEdit={() => setMode("edit")}
          onRedraw={() => startRedraw(selected)}
        />
      );
    } else {
      body = (
        <div className="flex flex-col gap-4">
          <h2 className="text-[26px] font-extrabold tracking-[-0.5px]">{layer.name}</h2>
          <p className="text-base leading-normal text-muted">
            {layerMarks.length ? "Click a mark on the drawing to open it." : `No marks on ${layer.name} yet.`} New marks start orange, in progress. Switch them to green, Done, whenever you are ready.
          </p>
          {canEdit ? <AddMarkButton layerName={layer.name} onClick={startDraw} /> : <p className="text-[15px] text-muted">You can view this project.</p>}
        </div>
      );
    }
    panel = <aside className="w-[400px] shrink-0 overflow-y-auto border-l border-line-soft bg-paper p-6">{body}</aside>;
  } else if (mode === "draw" || mode === "redraw") {
    panel = (
      <div className="flex flex-col gap-3 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
        {hintRow}
        {toolGrid}
      </div>
    );
  } else if (mode === "form" || mode === "edit") {
    panel = (
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-[max(env(safe-area-inset-bottom),24px)]">
        {mode === "form" ? (
          <MarkForm key={`new-${layer.id}`} {...formCommon} create={createInput} canSave={draftReady} onCancel={cancelDraw} />
        ) : selected ? (
          <MarkForm key={`edit-${selected.id}`} {...formCommon} edit={selected} onCancel={() => setMode("view")} />
        ) : null}
      </div>
    );
  } else {
    panel = (
      <div className="flex flex-col gap-3 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),20px)]">
        <div className="flex gap-2">{statusChips("h-9 border-2 border-line bg-cream px-3")}</div>
        {canEdit ? <AddMarkButton layerName={layer.name} onClick={startDraw} /> : null}
      </div>
    );
  }

  // ---------- phone bottom sheet for an open mark ----------
  const sheet =
    !isDesktop && mode === "view" && selected ? (
      <div className="fixed inset-x-0 bottom-0 z-30 flex max-h-[80dvh] flex-col rounded-t-[28px] bg-paper shadow-[0_-8px_30px_rgba(26,25,23,0.16)]">
        <div className="flex items-center justify-between px-4 pt-2.5">
          <span className="w-11" />
          <span className="h-[5px] w-11 rounded-full bg-[#CFC8B8]" />
          <button type="button" aria-label="Close" onClick={() => setSelectedId(null)} className="flex size-11 items-center justify-center rounded-full">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-[max(env(safe-area-inset-bottom),24px)]">
          <MarkSheet key={selected.id} mark={selected} location={markup.reference} layerName={layer.name} projectId={projectId} markupId={markup.id} canEdit={canEdit} onStatus={(s) => changeStatus(selected, s)} onEdit={() => setMode("edit")} onRedraw={() => startRedraw(selected)} />
        </div>
      </div>
    ) : null;

  const hideDrawing = !isDesktop && (mode === "form" || mode === "edit");

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper">
      {header}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className={hideDrawing ? "hidden" : "relative min-h-0 flex-1 border-y border-line-soft lg:border-y-0"}>
          <LayerPill
            layers={layers}
            current={layer}
            counts={counts}
            locked={mode !== "view"}
            canAdd={canEdit}
            onPick={pickLayer}
            onAdd={() => setAddingLayer(true)}
          />
          <DrawingView
            pdfPath={markup.pdf_path}
            pageNumber={markup.page_number}
            pageW={markup.page_width}
            pageH={markup.page_height}
            previewUrl={previewUrl}
            marks={shown}
            selectedId={selectedId}
            focusId={initialMarkId}
            mode={drawing ? "draw" : "view"}
            tool={tool}
            session={session}
            onSession={pushSession}
            hideId={mode === "redraw" ? selectedId : null}
            onSelect={(id) => { if (mode === "view") setSelectedId(id); }}
            onViewport={setVp}
            desktopControls
            hint={drawing ? (isDesktop ? toolDef.hint : null) : `Only ${layer.name} shown · ${isDesktop ? "click a mark to open it" : "pinch to zoom"}`}
          />
        </div>
        {panel}
      </div>
      {sheet}
      {addingLayer ? (
        <AddLayerDialog
          markupId={markup.id}
          existing={layers}
          onClose={() => setAddingLayer(false)}
          onAdded={(l) => {
            setLayers((ls) => [...ls, l]);
            setAddingLayer(false);
            pickLayer(l.id);
          }}
        />
      ) : null}
      {notice ? (
        <div role="alert" className="fixed inset-x-4 bottom-24 z-40 mx-auto flex max-w-md items-center gap-3 rounded-card bg-ink px-4 py-3 text-[15px] text-white">
          <span className="grow">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="h-10 rounded-full bg-white/15 px-4 font-bold">OK</button>
        </div>
      ) : null}
    </div>
  );
}

function AddMarkButton({ layerName, onClick }: { layerName: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-btn-lg w-full items-center justify-center gap-2.5 rounded-full bg-indigo px-5 text-lg font-bold text-white hover:bg-indigo-dark">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
      <span className="truncate">Add a mark to {layerName}</span>
    </button>
  );
}

function BackIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

/**
 * The layer you are on, always on top of the drawing whatever the zoom. One tap lists the layers to switch.
 * While a mark is being drawn it only shows where the mark is going.
 */
function LayerPill({
  layers, current, counts, locked, canAdd, onPick, onAdd,
}: {
  layers: Layer[];
  current: Layer;
  counts: Map<string, number>;
  locked: boolean;
  canAdd: boolean;
  onPick: (id: string) => void;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const icon = (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 13 9 5 9-5" />
    </svg>
  );

  return (
    <div ref={ref} className="absolute top-3 left-3 z-20 max-w-[calc(100%-24px)]">
      <button
        type="button"
        disabled={locked}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[52px] max-w-full items-center gap-2.5 rounded-full bg-indigo py-1.5 pr-4 pl-3.5 text-left text-white shadow-[0_6px_20px_rgba(75,79,214,0.35)] disabled:cursor-default"
      >
        {icon}
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="text-[11px] font-bold tracking-[0.4px] uppercase opacity-80">{locked ? "Adding to layer" : "Layer"}</span>
          <span className="truncate text-[17px] font-extrabold">{current.name}</span>
        </span>
        {!locked ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="ml-1 shrink-0">
            <path d="m6 9 6 6 6-6" />
          </svg>
        ) : null}
      </button>
      {open && !locked ? (
        <div role="menu" className="mt-2 w-[280px] max-w-full rounded-[22px] border border-line-soft bg-cream p-2 shadow-[0_12px_32px_rgba(26,25,23,0.18)]">
          {layers.map((l) => {
            const on = l.id === current.id;
            return (
              <button
                key={l.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => { onPick(l.id); setOpen(false); }}
                className={`flex h-[52px] w-full items-center gap-3 rounded-full px-3.5 text-left text-base ${on ? "bg-indigo-tint font-extrabold text-indigo-dark" : "font-semibold hover:bg-paper"}`}
              >
                <span className="min-w-0 grow truncate">{l.name}</span>
                <span className="rounded-full bg-[#ECE7DC] px-2 py-0.5 text-xs font-extrabold text-ink">{counts.get(l.id) ?? 0}</span>
              </button>
            );
          })}
          {canAdd ? (
            <button
              type="button"
              onClick={() => { setOpen(false); onAdd(); }}
              className="mt-1 flex h-[52px] w-full items-center gap-2 rounded-full border-2 border-dashed border-[#BDB6A6] px-3.5 text-base font-bold hover:border-indigo"
            >
              + New layer
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AddLayerDialog({ markupId, existing, onClose, onAdded }: { markupId: string; existing: Layer[]; onClose: () => void; onAdded: (l: Layer) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const have = new Set(existing.map((l) => l.name.toLowerCase()));
  const offers = STANDARD_LAYERS.filter((n) => !have.has(n.toLowerCase()));

  async function add(raw: string) {
    const n = raw.trim().replace(/\s+/g, " ");
    if (!n) return setError("Type a name for the layer.");
    if (have.has(n.toLowerCase())) return setError(`This drawing already has ${n}.`);
    setBusy(true);
    setError(null);
    const sort = Math.max(-1, ...existing.map((l) => l.sort_order)) + 1;
    const { data, error: e } = await createClient().from("layers").insert({ markup_id: markupId, name: n, sort_order: sort }).select("id, name, sort_order").single();
    setBusy(false);
    if (e || !data) return setError("Could not add the layer. Check your signal and try again.");
    onAdded(data as Layer);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 lg:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Add a layer" onClick={(e) => e.stopPropagation()} className="w-full max-w-[480px] rounded-t-[28px] bg-paper p-5 pb-[max(env(safe-area-inset-bottom),24px)] lg:rounded-[28px] lg:p-7">
        <h2 className="text-2xl font-extrabold tracking-[-0.5px]">Add a layer</h2>
        {offers.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {offers.map((n) => (
              <button key={n} type="button" disabled={busy} onClick={() => add(n)} className="h-12 rounded-full border-2 border-line bg-cream px-[18px] text-base font-bold hover:border-indigo">
                {n}
              </button>
            ))}
          </div>
        ) : null}
        <span className="mt-5 block text-sm font-bold">Or your own</span>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => { e.preventDefault(); void add(name); }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Layer name" aria-label="Layer name" className="h-14 min-w-0 grow rounded-full border-2 border-line bg-white px-5 text-[17px] outline-none focus:border-indigo" />
          <button type="submit" disabled={busy} className="h-14 rounded-full bg-indigo px-6 text-base font-bold text-white disabled:opacity-60">Add</button>
        </form>
        {error ? <p role="alert" className="mt-3 text-[15px] text-orange-dark">{error}</p> : null}
        <button type="button" onClick={onClose} className="mt-4 h-12 w-full rounded-full text-base font-bold text-muted hover:text-ink">Cancel</button>
      </div>
    </div>
  );
}

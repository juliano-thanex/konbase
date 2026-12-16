"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { rememberProject } from "@/lib/last-project";
import { useHoldRefresh } from "@/lib/refresh";
import { LINE_WIDTHS, bbox, isUsable, shapesOf, suggestName, toPage, toPdf, type Layer, type Mark, type PageViewport, type ShapeType, type Status } from "@/lib/marks";
import { drawingTrail, sortMarks, type Tree } from "@/lib/tree";
import { DrawingTree } from "@/components/drawing-tree";
import { ProjectSideNav } from "@/components/app-shell";
import { DrawingView, type Item, type Session, type ShownLabel, type ShownMark } from "./drawing-view";
import { MarkForm } from "./mark-form";
import { MarkSheet } from "./mark-sheet";
import { DownloadIcon, DownloadPanel } from "./download-panel";
import type { ExportScope } from "@/lib/export";

type Markup = { id: string; reference: string; pdf_path: string; page_number: number; page_width: number; page_height: number };

type Props = {
  projectId: string;
  projectName: string;
  /** "Project name · address", the first row of every photo stamp. */
  projectSite: string;
  markup: Markup;
  previewUrl: string | null;
  layers: Layer[];
  marks: Mark[];
  initialLayerId: string | null;
  initialMarkId: string | null;
  canEdit: boolean;
  /** Admin (company admin or Owner): may rename, replace and delete. */
  isAdmin: boolean;
  /** Every folder, drawing and layer in the project, for the tree on the side. */
  tree: Tree;
};

/** Shapes worth saving: big enough, notes with words, shapes with at least three corners. */
const usable = (session: Session) =>
  session.filter((it) => (it.type === "text" ? !!it.text?.trim() && it.pts.length === 1 : isUsable(it.type, it.pts)));

// Five tools, one row. "Line" is a highlighter line through as many points as needed, at a chosen
// thickness. Older marks drawn with Square, Circle, straight Line or Arrow still show and can be adjusted.
const TOOLS: { id: ShapeType; label: string; icon: string; hint: string }[] = [
  { id: "box", label: "Box", icon: "M4 6h16v12H4z", hint: "Drag across the drawing to draw a box. Draw as many as you need." },
  { id: "shape", label: "Shape", icon: "M4 18 7 5l10 3 3 10z", hint: "Tap each corner. Tap the first dot again to close." },
  { id: "polyline", label: "Line", icon: "M4 19 9 9l5 6 6-10", hint: "Tap along the wall or pipe. Tap the last dot again to finish." },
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

export function Workspace({ projectId, projectName, projectSite, markup, previewUrl, layers: initialLayers, marks: initialMarks, initialLayerId, initialMarkId, canEdit, isAdmin, tree: initialTree }: Props) {
  const isDesktop = useIsDesktop();
  const [layers, setLayers] = useState(initialLayers);
  const [marks, setMarks] = useState(initialMarks);
  const [layerId, setLayerId] = useState(initialLayerId ?? initialLayers[0]?.id ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(initialMarkId);
  const [focusMarkId, setFocusMarkId] = useState<string | null>(initialMarkId);
  const [mode, setMode] = useState<"view" | "draw" | "form" | "edit" | "redraw">("view");
  const [tool, setTool] = useState<ShapeType>("box");
  const [widthId, setWidthId] = useState<(typeof LINE_WIDTHS)[number]["id"]>("medium");
  const [tree, setTree] = useState(initialTree);
  // Fresh data from the server (the app came back to the front, BUG-009) replaces what is shown.
  const [given, setGiven] = useState({ initialLayers, initialMarks, initialTree });
  if (given.initialLayers !== initialLayers || given.initialMarks !== initialMarks || given.initialTree !== initialTree) {
    setGiven({ initialLayers, initialMarks, initialTree });
    setLayers(initialLayers);
    setMarks(initialMarks);
    setTree(initialTree);
  }
  // Follows the tree, so moving or renaming a folder updates the stamp on new photos at once.
  const reference = tree.drawings.find((d) => d.id === markup.id)?.reference ?? markup.reference;
  // Phones: the drawing fills the screen; a tap on an empty part hides or shows the controls.
  const [chrome, setChrome] = useState(true);
  const [treeOpen, setTreeOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  // Every change in a marking session is a step, so Undo walks back one at a time.
  const [history, setHistory] = useState<Session[]>([]);
  const [savingShape, setSavingShape] = useState(false);
  // Adjusting the selected mark's label on its page (BUG-002): null when not adjusting.
  // Kept against the mark's id, so opening another mark stops adjusting without an effect.
  const [labelFor, setLabelFor] = useState<{ id: string; draft: ShownLabel | null } | null>(null);
  const [vp, setVp] = useState<PageViewport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Download: null = closed, "choose" = pick what, or straight to one mark.
  const [download, setDownload] = useState<null | "choose" | ExportScope>(null);
  // No fresh data while drawing, naming or changing a mark, or making a download.
  useHoldRefresh(mode !== "view" || download !== null || savingShape);

  const layer = layers.find((l) => l.id === layerId) ?? layers[0];
  const session: Session = history.length ? history[history.length - 1] : [];
  const router = useRouter();
  const keep = usable(session);
  const layerMarks = useMemo(() => marks.filter((m) => m.layer_id === layer?.id), [marks, layer?.id]);
  const selected = selectedId ? marks.find((m) => m.id === selectedId) ?? null : null;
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
              items: shapesOf(m).map((sh) => ({ type: sh.type, pts: toPage(vp, sh.points), text: sh.text ?? null, closed: true, width: sh.width })),
              label: m.geometry?.label ? { at: toPage(vp, [m.geometry.label.at])[0], size: m.geometry.label.size } : null,
            }))
        : [],
    [vp, layerMarks],
  );

  const labelEditing = !!labelFor && labelFor.id === selectedId;
  const labelDraft = labelEditing ? labelFor.draft : null;
  const setLabelDraft = (draft: ShownLabel | null) => setLabelFor((f) => (f ? { ...f, draft } : f));
  // Start from the saved label if there is one; otherwise DrawingView hands over the automatic place.
  const setLabelEditing = (on: boolean) =>
    setLabelFor(on && selectedId ? { id: selectedId, draft: shown.find((m) => m.id === selectedId)?.label ?? null } : null);

  // Opening a drawing (even from a shared link) makes this the project Konbase opens next time.
  useEffect(() => rememberProject(projectId), [projectId]);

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
    const items: Item[] = shapesOf(mark).map((sh) => ({ type: sh.type, pts: toPage(vp, sh.points), text: sh.text ?? null, closed: true, width: sh.width }));
    setHistory([items]);
    setMode("redraw");
  }

  const toSaved = (items: Item[]) =>
    items.map((it) => ({
      type: it.type,
      points: toPdf(vp!, it.pts),
      ...(it.type === "text" ? { text: it.text?.trim() ?? "" } : {}),
      ...(it.width && (it.type === "polyline" || it.type === "pen") ? { width: Math.round(it.width * 100) / 100 } : {}),
    }));

  async function saveRedraw() {
    const mark = selected;
    if (!mark || !keep.length) return;
    setSavingShape(true);
    const shapes = toSaved(keep);
    const firstText = keep.find((i) => i.type === "text")?.text?.trim() || null;
    const { data, error } = await createClient()
      .from("marks")
      // A label someone placed stays where they put it.
      .update({ geometry: { shapes, ...(mark.geometry?.label ? { label: mark.geometry.label } : {}) }, shape_type: keep[0].type, label_text: firstText })
      .eq("id", mark.id)
      .select()
      .single();
    setSavingShape(false);
    if (error || !data) return setNotice("Could not save the drawing. Check your signal and try again.");
    setMarks((ms) => ms.map((m) => (m.id === mark.id ? (data as Mark) : m)));
    setHistory([]);
    setMode("view");
  }

  /** Save the label's place and size (or clear them with null), in PDF user space. */
  async function saveLabel(next: ShownLabel | null) {
    const mark = selected;
    if (!mark || !vp) return;
    setSavingShape(true);
    const { label: _old, ...rest } = mark.geometry ?? {};
    void _old;
    const label = next ? { at: toPdf(vp, [next.at])[0].map((n) => Math.round(n * 100) / 100) as [number, number], size: Math.round(next.size * 100) / 100 } : null;
    const { data, error } = await createClient()
      .from("marks")
      .update({ geometry: label ? { ...rest, label } : rest })
      .eq("id", mark.id)
      .select()
      .single();
    setSavingShape(false);
    if (error || !data) return setNotice("Could not save the label. Check your signal and try again.");
    setMarks((ms) => ms.map((m) => (m.id === mark.id ? (data as Mark) : m)));
    setLabelEditing(false);
    setLabelDraft(null);
  }

  // A mark picked in the side tree: open its card (full height on phones) and bring it into view.
  function pickMark(lid: string, markId: string) {
    if (mode !== "view") cancelDraw();
    setLayerId(lid);
    setSelectedId(markId);
    setFocusMarkId(null);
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

  // The tree on the side, with this drawing's layers and counts kept up to date as marks change.
  const liveTree = useMemo<Tree>(
    () => ({
      ...tree,
      drawings: tree.drawings.map((d) =>
        d.id !== markup.id
          ? d
          : {
              ...d,
              reference,
              layers: layers.map((l) => {
                const ms = marks.filter((m) => m.layer_id === l.id);
                return {
                  id: l.id, name: l.name, sort: l.sort_order, total: ms.length, done: ms.filter((m) => m.status === "done").length,
                  marks: sortMarks(ms.map((m) => ({ id: m.id, name: m.name, done: m.status === "done" }))),
                };
              }),
            },
      ),
    }),
    [tree, layers, marks, reference, markup.id],
  );

  if (!layer) {
    return <p className="p-6 text-muted">This drawing has no layers.</p>;
  }

  const here = liveTree.drawings.find((d) => d.id === markup.id);
  const trail = here ? drawingTrail(liveTree, here) : [reference];
  const longEdge = Math.max(vp?.width ?? markup.page_width, vp?.height ?? markup.page_height);
  const widthK = LINE_WIDTHS.find((w) => w.id === widthId)?.k ?? LINE_WIDTHS[1].k;
  const lineWidth = longEdge * widthK;
  const showWidths = tool === "polyline" || tool === "pen";

  function pickWidth(id: (typeof LINE_WIDTHS)[number]["id"]) {
    setWidthId(id);
    // A line still being drawn takes the new thickness straight away.
    const k = LINE_WIDTHS.find((w) => w.id === id)?.k ?? widthK;
    if (last?.type === "polyline" && !last.closed) setHistory((h) => [...h.slice(0, -1), [...session.slice(0, -1), { ...last, width: longEdge * k }]]);
  }

  const backToView = () => {
    if (mode === "redraw") {
      setHistory([]);
      setMode("view");
    } else cancelDraw();
  };

  // ---------- pieces ----------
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

  const widthRow = (
    <div className="flex gap-1.5" role="radiogroup" aria-label="Line thickness">
      {LINE_WIDTHS.map((w, i) => {
        const on = w.id === widthId;
        return (
          <button
            key={w.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => pickWidth(w.id)}
            className={`flex h-11 grow items-center justify-center gap-2 rounded-full border-2 px-3 text-sm font-bold ${on ? "border-indigo bg-indigo-tint text-indigo-dark" : "border-line bg-cream text-ink"}`}
          >
            <span className="rounded-full bg-orange/70" style={{ width: 22, height: [3, 6, 11][i] }} />
            {w.label}
          </button>
        );
      })}
    </div>
  );

  const toolGrid = (
    <div className="grid grid-cols-5 gap-2">
      {TOOLS.map((t) => {
        const on = t.id === tool;
        return (
          <button
            key={t.id}
            type="button"
            aria-pressed={on}
            onClick={() => setTool(t.id)}
            className={`flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-[18px] border-2 ${on ? "border-indigo bg-indigo text-white" : "border-line bg-cream text-ink hover:border-indigo"}`}
          >
            <ToolIcon d={t.icon} />
            <span className="max-w-full truncate px-0.5 text-[13px] font-bold">{t.label}</span>
          </button>
        );
      })}
    </div>
  );

  const noteInput =
    last?.type === "text" && tool === "text" ? (
      <input
        autoFocus
        value={last.text ?? ""}
        placeholder="Type the note"
        aria-label="Note text"
        maxLength={80}
        onChange={(e) => setHistory((h) => [...h.slice(0, -1), [...session.slice(0, -1), { ...last, text: e.target.value }]])}
        className="h-12 min-w-0 grow rounded-full border-2 border-indigo bg-white px-4 text-base font-bold outline-none"
      />
    ) : null;

  const undoBtn = (cls: string) => (
    <button type="button" aria-label="Undo" onClick={undo} disabled={!canUndo} className={`flex shrink-0 items-center justify-center rounded-full disabled:opacity-35 ${cls}`}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
      </svg>
    </button>
  );

  const hintRow = (
    <div className="flex items-center gap-2.5">
      {noteInput ?? <p className="m-0 grow text-[15px] leading-snug font-semibold">{drawHint}</p>}
      {undoBtn("size-11 border-2 border-line bg-cream text-ink")}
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

  const back = `/projects/${projectId}/markups`;
  const formCommon = {
    projectId,
    markupId: markup.id,
    layerName: layer.name,
    site: projectSite,
    location: reference,
    suggestedName: suggested,
    takenNames: layerMarks.map((m) => m.name),
    onSaved,
  };
  const deleted = () => {
    setMarks((ms) => ms.filter((m) => m.id !== selectedId));
    setSelectedId(null);
  };
  const markSheet = (compact: boolean) =>
    selected ? (
      <MarkSheet
        key={selected.id}
        mark={selected}
        site={projectSite}
        location={reference}
        layerName={layer.name}
        projectId={projectId}
        markupId={markup.id}
        compact={compact}
        canEdit={canEdit}
        isAdmin={isAdmin}
        onDeleted={deleted}
        onStatus={(s) => changeStatus(selected, s)}
        onEdit={() => setMode("edit")}
        onRedraw={() => startRedraw(selected)}
        onDownload={() => setDownload({ kind: "mark", markId: selected.id })}
      />
    ) : null;
  // This drawing's layers were changed from a location's Manage panel: load it again (or leave if deleted).
  const drawingChanged = (id: string, deleted: boolean) => {
    if (id === markup.id && deleted) {
      router.replace(back);
      router.refresh();
      return;
    }
    if (id !== markup.id) return;
    window.location.reload();
  };
  const treeEl = (onDone?: () => void) => (
    <DrawingTree
      projectId={projectId}
      tree={liveTree}
      onTree={setTree}
      current={{ markupId: markup.id, layerId: layer.id, markId: selectedId }}
      onPickLayer={(id) => { pickLayer(id); onDone?.(); }}
      onPickMark={(lid, mid) => { pickMark(lid, mid); onDone?.(); }}
      onDrawingChanged={drawingChanged}
      onNavigate={onDone}
      canEdit={canEdit}
      isAdmin={isAdmin}
    />
  );

  // Where to zoom while naming a new mark on a phone: the shapes just drawn, above the sheet.
  const keepBox = keep.length ? bbox(keep.flatMap((i) => i.pts)) : null;
  const sideways = typeof window !== "undefined" && window.innerWidth > window.innerHeight && window.innerHeight <= 540;
  const formFocus =
    !isDesktop && (mode === "form" || mode === "edit") && (mode === "form" ? keepBox : null)
      ? {
          key: `form-${history.length}`,
          rect: { x1: keepBox!.x1, y1: keepBox!.y1, w: keepBox!.w, h: keepBox!.h },
          bottom: sideways ? 0 : Math.round(window.innerHeight * 0.62),
          right: sideways ? Math.min(440, Math.round(window.innerWidth * 0.56)) : 0,
        }
      : null;

  const drawingView = (
    <DrawingView
      pdfPath={markup.pdf_path}
      pageNumber={markup.page_number}
      pageW={markup.page_width}
      pageH={markup.page_height}
      previewUrl={previewUrl}
      marks={shown}
      selectedId={selectedId}
      focusId={focusMarkId}
      mode={drawing ? "draw" : "view"}
      locked={!isDesktop && mode === "form"}
      focus={formFocus}
      tool={tool}
      lineWidth={lineWidth}
      session={session}
      onSession={pushSession}
      hideId={mode === "redraw" ? selectedId : null}
      onSelect={(id) => { if (mode === "view") setSelectedId(id); }}
      onEmptyTap={isDesktop ? undefined : () => setChrome((c) => !c)}
      onViewport={setVp}
      desktopControls
      insets={isDesktop ? undefined : { top: 64, bottom: 76 }}
      hint={isDesktop && drawing ? toolDef.hint : null}
      action={isDesktop && mode === "view" && !selected && canEdit ? <AddMarkButton layerName={layer.name} onClick={startDraw} /> : null}
    />
  );

  const dialogs = (
    <>
      {download ? (
        <DownloadPanel
          projectId={projectId}
          projectName={projectName}
          markup={{ ...markup, reference }}
          layers={layers}
          marks={marks}
          layerId={layer?.id ?? ""}
          markId={selectedId}
          start={download === "choose" ? null : download}
          onClose={() => setDownload(null)}
        />
      ) : null}
      {notice ? (
        <div role="alert" className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md items-center gap-3 rounded-card bg-ink px-4 py-3 text-[15px] text-white">
          <span className="grow">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="h-10 rounded-full bg-white/15 px-4 font-bold">OK</button>
        </div>
      ) : null}
    </>
  );

  // ---------- one mark: its shapes on the drawing on top, then its details ----------
  const markView = mode === "view" && selected;
  const backToDrawing = () => { setFocusMarkId(null); setSelectedId(null); };
  const markCrop = selected ? (
    <div className="relative h-[300px] overflow-hidden rounded-[22px] border border-line-soft bg-[#ECE8DF] lg:h-[380px]">
      <DrawingView
        key={selected.id}
        pdfPath={markup.pdf_path}
        pageNumber={markup.page_number}
        pageW={markup.page_width}
        pageH={markup.page_height}
        previewUrl={previewUrl}
        marks={shown.filter((m) => m.id === selected.id).map((m) => (labelEditing ? { ...m, label: labelDraft } : m))}
        selectedId={selected.id}
        focusId={selected.id}
        mode="view"
        onViewport={setVp}
        desktopControls
        labelEdit={labelEditing ? { id: selected.id, onChange: setLabelDraft } : null}
      />
      {canEdit ? (
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          {labelEditing ? (
            <>
              <span className="mr-1 hidden rounded-full bg-ink/75 px-3 py-1.5 text-[13px] font-bold text-white sm:inline">Drag the label</span>
              <button type="button" aria-label="Smaller label" disabled={!labelDraft || savingShape} onClick={() => labelDraft && setLabelDraft({ ...labelDraft, size: labelDraft.size / 1.25 })} className={cropBtn}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
              </button>
              <button type="button" aria-label="Bigger label" disabled={!labelDraft || savingShape} onClick={() => labelDraft && setLabelDraft({ ...labelDraft, size: labelDraft.size * 1.25 })} className={cropBtn}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
              {selected.geometry?.label ? (
                <button type="button" disabled={savingShape} onClick={() => void saveLabel(null)} className={`${cropBtn} w-auto px-3.5 text-[14px] font-bold`}>Reset</button>
              ) : null}
              <button type="button" aria-label="Cancel" disabled={savingShape} onClick={() => { setLabelEditing(false); setLabelDraft(null); }} className={cropBtn}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
              <button type="button" disabled={!labelDraft || savingShape} onClick={() => void saveLabel(labelDraft)} className="flex h-11 items-center rounded-full bg-indigo px-4 text-[14px] font-bold text-white shadow-[0_2px_8px_rgba(26,25,23,0.18)] disabled:opacity-60">
                Save
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setLabelEditing(true)} className={`${cropBtn} w-auto gap-1.5 px-3.5 text-[14px] font-bold`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.5" /></svg>
              Label
            </button>
          )}
        </div>
      ) : null}
    </div>
  ) : null;
  const markPage = selected ? (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <button type="button" onClick={backToDrawing} className="flex h-11 items-center gap-2 self-start rounded-full border-2 border-line bg-white pr-4 pl-2.5 text-[15px] font-bold hover:border-indigo">
        <BackIcon /> {layer.name}
      </button>
      {markCrop}
      <div className="rounded-[22px] bg-paper">{markSheet(false)}</div>
    </div>
  ) : null;

  // ---------- desktop ----------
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
                  {showWidths ? widthRow : null}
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
          {showWidths ? <div className="mt-3">{widthRow}</div> : null}
          <div className="mt-3">{hintRow}</div>
          <div className="mt-6 grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" onClick={backToView} className="h-[54px] rounded-full border-2 border-line bg-cream px-6 text-base font-bold hover:border-indigo">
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
    }

    return (
      <div className="fixed inset-0 flex flex-col overflow-hidden bg-paper">
        <header className="flex min-h-[76px] flex-wrap items-center gap-3.5 border-b border-line-soft bg-cream px-6 py-3.5">
          <Link href={back} aria-label="Back to markups" className="flex size-11 items-center justify-center rounded-full border-2 border-line text-ink hover:border-indigo">
            <BackIcon />
          </Link>
          <button type="button" aria-label={sideOpen ? "Hide the side menu" : "Show the side menu"} aria-pressed={sideOpen} onClick={() => setSideOpen((o) => !o)} className="flex size-11 items-center justify-center rounded-full border-2 border-line text-ink hover:border-indigo">
            <SideIcon />
          </button>
          <div className="mr-auto flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-1.5 text-[19px] font-extrabold">
              <span className="truncate text-muted">{trail.join(" › ")}</span>
              <span className="text-muted">›</span>
              <span className="truncate text-ink">{layer.name}</span>
            </span>
            <span className="text-[13px] text-muted">{projectName} · {done} of {layerMarks.length} done</span>
          </div>
          {statusChips("h-10 bg-paper px-3.5")}
          <button type="button" onClick={() => setDownload("choose")} className="flex h-11 items-center gap-2 rounded-full border-2 border-line bg-white px-4 text-[15px] font-bold hover:border-indigo">
            <DownloadIcon /> Download
          </button>
        </header>
        <div className="flex min-h-0 flex-1">
          {sideOpen ? (
            <aside aria-label="Folders" className="w-[320px] shrink-0 overflow-y-auto border-r border-line-soft bg-cream px-3 py-5">
              <ProjectSideNav
                projectId={projectId}
                active="drawing"
                tree={liveTree}
                onTree={setTree}
                current={{ markupId: markup.id, layerId: layer.id, markId: selectedId }}
                onPickLayer={pickLayer}
                onPickMark={pickMark}
                onDrawingChanged={drawingChanged}
                canEdit={canEdit}
                isAdmin={isAdmin}
              />
            </aside>
          ) : null}
          {markView ? (
            <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto px-8 py-6">{markPage}</main>
          ) : (
            <>
              <div className="relative min-h-0 min-w-0 flex-1">{drawingView}</div>
              {mode !== "view" ? <aside className="relative w-[400px] shrink-0 overflow-y-auto border-l border-line-soft bg-paper p-6">{body}</aside> : null}
            </>
          )}
        </div>
        {dialogs}
      </div>
    );
  }

  // ---------- phone: the drawing fills the screen, controls float over it ----------
  const float = "border border-line-soft bg-cream/95 shadow-[0_2px_12px_rgba(26,25,23,0.16)] backdrop-blur";
  const topPad = "pt-[max(env(safe-area-inset-top),10px)]";
  const bottomPad = "pb-[max(env(safe-area-inset-bottom),12px)]";
  const sheetSide = "short:inset-y-0 short:right-0 short:left-auto short:max-h-none short:w-[min(440px,56vw)] short:rounded-t-none short:rounded-l-[26px]";
  let overlay: React.ReactNode = null;

  if (mode === "draw" || mode === "redraw") {
    overlay = (
      <>
        <div className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-3 ${topPad}`}>
          <button type="button" onClick={backToView} className={`pointer-events-auto flex h-11 items-center rounded-full px-4 text-[15px] font-bold ${float}`}>
            Cancel
          </button>
          <div className={`flex h-11 min-w-0 grow items-center justify-center gap-1.5 rounded-full px-3 text-[15px] font-bold ${float}`}>
            <span className="truncate text-indigo-dark">{layer.name}</span>·<span className="truncate">{mode === "redraw" ? selected?.name : suggested}</span>
          </div>
          <button
            type="button"
            onClick={() => (mode === "redraw" ? saveRedraw() : setMode("form"))}
            disabled={!draftReady || savingShape}
            className="pointer-events-auto flex h-11 items-center rounded-full bg-indigo px-5 text-[15px] font-bold text-white shadow-[0_2px_12px_rgba(75,79,214,0.35)] disabled:bg-[#A9AAE6]"
          >
            {mode === "redraw" ? (savingShape ? "Saving" : "Save") : "Next"}
          </button>
        </div>
        {!noteInput ? (
          <p className="pointer-events-none absolute inset-x-0 z-10 mx-auto w-fit max-w-[92%] rounded-full bg-ink/80 px-3.5 py-1.5 text-center text-[13px] leading-snug font-semibold text-white" style={{ top: "calc(max(env(safe-area-inset-top), 10px) + 54px)" }}>
            {drawHint}
          </p>
        ) : null}
        <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 px-3 ${bottomPad}`}>
          {noteInput ? <div className="pointer-events-auto flex w-full max-w-[520px]">{noteInput}</div> : null}
          {showWidths ? <div className={`pointer-events-auto w-full max-w-[520px] rounded-full p-1 ${float}`}>{widthRow}</div> : null}
          <div className={`pointer-events-auto flex w-full max-w-[520px] items-center gap-1 rounded-[22px] p-1.5 ${float}`}>
            {TOOLS.map((t) => {
              const on = t.id === tool;
              return (
                <button key={t.id} type="button" aria-pressed={on} onClick={() => setTool(t.id)} className={`flex h-[52px] min-w-0 grow basis-0 flex-col items-center justify-center gap-0.5 rounded-2xl ${on ? "bg-indigo text-white" : "text-ink"}`}>
                  <ToolIcon d={t.icon} />
                  <span className="text-[11px] font-bold">{t.label}</span>
                </button>
              );
            })}
            <span className="mx-0.5 h-8 w-px shrink-0 bg-line" />
            {undoBtn("size-[52px] text-ink")}
          </div>
        </div>
      </>
    );
  } else if (mode === "form" || mode === "edit") {
    overlay = (
      <div className={`absolute inset-x-0 bottom-0 z-20 flex max-h-[62dvh] flex-col rounded-t-[26px] bg-paper shadow-[0_-8px_30px_rgba(26,25,23,0.2)] ${sheetSide}`}>
        <div className="flex items-center gap-3 px-4 pt-3">
          <button type="button" aria-label={mode === "form" ? "Back to the drawing" : "Back"} onClick={() => setMode(mode === "form" ? "draw" : "view")} className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-cream">
            <BackIcon />
          </button>
          <div className="flex min-w-0 flex-col">
            <span className="text-xl font-extrabold tracking-[-0.4px]">{mode === "form" ? "New mark" : `Edit ${selected?.name ?? "mark"}`}</span>
            <span className="truncate text-[13px] text-muted">{layer.name} on {trail.join(" › ")}</span>
          </div>
        </div>
        <div className={`min-h-0 overflow-y-auto px-5 pt-4 ${bottomPad}`}>
          {mode === "form" ? (
            <MarkForm key={`new-${layer.id}`} {...formCommon} create={createInput} canSave={draftReady} onCancel={cancelDraw} />
          ) : selected ? (
            <MarkForm key={`edit-${selected.id}`} {...formCommon} edit={selected} onCancel={() => setMode("view")} />
          ) : null}
        </div>
      </div>
    );
  } else if (selected) {
    overlay = (
      <div className="absolute inset-0 z-20 flex flex-col bg-paper">
        <div className={`flex items-center gap-2.5 border-b border-line-soft bg-cream px-3 pb-2 ${topPad}`}>
          <button type="button" aria-label={`Back to ${layer.name}`} onClick={backToDrawing} className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-white">
            <BackIcon />
          </button>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[17px] font-extrabold">{selected.name}</span>
            <span className="truncate text-[13px] text-muted">{layer.name} · {trail.join(" › ")}</span>
          </div>
        </div>
        <div className={`relative min-h-0 grow overflow-y-auto px-4 pt-4 ${bottomPad}`}>
          {markCrop}
          <div className="mt-4">{markSheet(false)}</div>
        </div>
      </div>
    );
  } else if (chrome) {
    overlay = (
      <>
        <div className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-3 ${topPad}`}>
          <Link href={back} aria-label="Back to markups" className={`pointer-events-auto flex size-11 shrink-0 items-center justify-center rounded-full text-ink ${float}`}>
            <BackIcon />
          </Link>
          <button type="button" onClick={() => setTreeOpen(true)} aria-label={`${trail.join(", ")}, ${layer.name}. Change drawing or layer`} className={`pointer-events-auto flex h-11 min-w-0 items-center gap-1.5 rounded-full pr-3 pl-4 ${float}`}>
            <span className="truncate text-[13px] font-semibold text-muted">{trail.join(" › ")}</span>
            <span className="text-muted">›</span>
            <span className="shrink-0 text-[15px] font-extrabold">{layer.name}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <span className="grow" />
          <button type="button" aria-label="More" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)} className={`pointer-events-auto flex size-11 shrink-0 items-center justify-center rounded-full text-ink ${float}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
        </div>
        {moreOpen ? (
          <>
            <div className="absolute inset-0 z-20" aria-hidden="true" onClick={() => setMoreOpen(false)} />
            <div role="menu" className={`absolute right-3 z-30 flex w-56 flex-col overflow-hidden rounded-[20px] p-1.5 ${float}`} style={{ top: "calc(max(env(safe-area-inset-top), 10px) + 52px)" }}>
              <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setDownload("choose"); }} className="flex h-12 items-center gap-3 rounded-2xl px-3 text-left text-base font-bold hover:bg-paper">
                <DownloadIcon /> Download
              </button>
            </div>
          </>
        ) : null}
        <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-2 px-3 ${bottomPad}`}>
          <span className={`flex h-11 items-center gap-3 rounded-full px-4 ${float}`}>{statusChips("")}</span>
          {canEdit ? (
            <button type="button" onClick={startDraw} aria-label={`Add a mark to ${layer.name}`} className="pointer-events-auto flex h-14 items-center gap-2 rounded-full bg-indigo pr-6 pl-5 text-[17px] font-bold text-white shadow-[0_6px_20px_rgba(75,79,214,0.4)]">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Mark
            </button>
          ) : null}
        </div>
      </>
    );
  } else {
    overlay = (
      <p className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 mx-auto w-fit rounded-full bg-ink/70 px-3.5 py-1.5 text-[13px] font-semibold text-white ${bottomPad}`} style={{ bottom: 12 }}>
        Tap the drawing to show the buttons
      </p>
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#ECE8DF]">
      {markView ? null : <div className="absolute inset-0">{drawingView}</div>}
      {overlay}
      {treeOpen ? (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-ink/35" aria-hidden="true" onClick={() => setTreeOpen(false)} />
          <nav aria-label="Folders" className={`absolute inset-y-0 left-0 flex w-[min(360px,88vw)] flex-col rounded-r-[26px] bg-cream shadow-[8px_0_30px_rgba(26,25,23,0.2)] ${topPad}`}>
            <div className="flex items-center justify-between px-4 pb-1">
              <span className="text-lg font-extrabold">Markups</span>
              <button type="button" aria-label="Close" onClick={() => setTreeOpen(false)} className="flex size-11 items-center justify-center rounded-full">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <div className={`min-h-0 grow overflow-y-auto px-2 ${bottomPad}`}>{treeEl(() => setTreeOpen(false))}</div>
          </nav>
        </div>
      ) : null}
      {dialogs}
    </div>
  );
}

function ToolIcon({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function SideIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
    </svg>
  );
}

function AddMarkButton({ layerName, onClick }: { layerName: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Add a mark to ${layerName}`} className="flex h-14 items-center justify-center gap-2 rounded-full bg-indigo pr-6 pl-5 text-[17px] font-bold text-white shadow-[0_6px_20px_rgba(75,79,214,0.4)] hover:bg-indigo-dark">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
      Mark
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

const cropBtn = "flex size-11 items-center justify-center rounded-full border-2 border-line bg-white text-ink shadow-[0_2px_8px_rgba(26,25,23,0.12)] hover:border-indigo disabled:opacity-50";

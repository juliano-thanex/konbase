"use client";

import type { Can } from "@/lib/roles";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { deleteDrawing, deleteLayer } from "@/lib/remove";
import { ButtonDots } from "@/components/loading-logo";
import { DrawingPreview } from "@/components/drawing-preview";
import { drawingsIn, folderOptions, folderPath, ownName, referenceFor, referencesAfter, saveReferences, subFolders, takenLayerNames, type Tree, type TreeDrawing, type TreeLayer } from "@/lib/tree";

type Ask = null | { kind: "layer"; d: TreeDrawing; l: TreeLayer } | { kind: "drawing"; d: TreeDrawing; label: string } | { kind: "folder" };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Everything about one folder in one card (16 Dec 2026): its name, its drawings with their layers, and Delete.
 * Editors upload drawings and add layers. Admins rename, move, upload revisions and delete.
 * A layer name is used once per folder; the database checks it too.
 */
export function ManageFolder({
  projectId, folderId, tree, onTree, can, onChanged, onClose,
}: {
  projectId: string;
  folderId: string;
  tree: Tree;
  onTree?: (t: Tree) => void;
  can: Can;
  /** A drawing's layers changed or it was deleted. */
  onChanged?: (markupId: string, deleted: boolean) => void;
  onClose: () => void;
}) {
  const folder = tree.folders.find((f) => f.id === folderId);
  const where = folderPath(tree, folderId).map((f) => f.name).join(" › ");
  const drawings = drawingsIn(tree, folderId);
  const empty = !drawings.length && !subFolders(tree, folderId).length;
  const [name, setName] = useState(folder?.name ?? "");
  const [movingDrawing, setMovingDrawing] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ d: TreeDrawing; label: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && !preview && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, busy, preview]);

  /**
   * Up and down arrows for drawings and layers (BUG-003), like folders in the side tree: swap two
   * neighbours, then save each new position. Put back as it was if saving fails.
   */
  async function reorder<T extends { id: string; sort: number }>(table: "markups" | "layers", list: T[], i: number, step: -1 | 1, apply: (sortOf: Map<string, number>) => void, undo: () => void) {
    const j = i + step;
    if (j < 0 || j >= list.length) return;
    const order = [...list];
    [order[i], order[j]] = [order[j], order[i]];
    const changes = order.map((x, k) => ({ id: x.id, sort: k })).filter((c) => list.find((x) => x.id === c.id)!.sort !== c.sort);
    apply(new Map(changes.map((c) => [c.id, c.sort])));
    setError(null);
    const client = createClient();
    const results = await Promise.all(changes.map((c) => client.from(table).update({ sort_order: c.sort }).eq("id", c.id).select("id")));
    if (results.some((r) => r.error || !r.data?.length)) {
      undo();
      setError("Could not change the order. Check your signal and try again.");
    }
  }
  const moveDrawingBy = (i: number, step: -1 | 1) => {
    const before = tree;
    void reorder("markups", drawings, i, step, (sortOf) => onTree?.({ ...tree, drawings: tree.drawings.map((x) => (sortOf.has(x.id) ? { ...x, sort: sortOf.get(x.id)! } : x)) }), () => onTree?.(before));
  };
  const moveLayerBy = (d: TreeDrawing, i: number, step: -1 | 1) => {
    const before = tree;
    void reorder("layers", d.layers, i, step, (sortOf) => put(d, d.layers.map((x) => (sortOf.has(x.id) ? { ...x, sort: sortOf.get(x.id)! } : x)).sort((a, b) => a.sort - b.sort)), () => onTree?.(before));
  };

  const put = (d: TreeDrawing, layers: TreeLayer[]) => onTree?.({ ...tree, drawings: tree.drawings.map((x) => (x.id === d.id ? { ...x, layers } : x)) });
  const clash = (d: TreeDrawing, name: string, except?: string) =>
    d.layers.some((l) => l.id !== except && l.name.toLowerCase() === name.toLowerCase()) || takenLayerNames(tree, folderId, d.id).has(name.toLowerCase());

  async function addLayer(d: TreeDrawing) {
    const name = clean(text);
    if (!name) return setAdding(null);
    if (clash(d, name)) return setError(`${name} is already a layer in ${where}. Pick another name.`);
    setBusy(true);
    setError(null);
    const sort = Math.max(-1, ...d.layers.map((l) => l.sort)) + 1;
    const { data, error: e } = await createClient().from("layers").insert({ markup_id: d.id, name, sort_order: sort }).select("id").single();
    setBusy(false);
    if (e || !data) return setError(e?.code === "23505" ? `${name} is already a layer in ${where}. Pick another name.` : "Could not add the layer. Check your signal and try again.");
    put(d, [...d.layers, { id: data.id as string, name, sort, done: 0, total: 0, marks: [] }]);
    onChanged?.(d.id, false);
    setAdding(null);
    setText("");
  }

  async function renameLayer(d: TreeDrawing, l: TreeLayer) {
    const name = clean(text);
    if (!name || name === l.name) return setEditing(null);
    if (clash(d, name, l.id)) return setError(`${name} is already a layer in ${where}.`);
    setBusy(true);
    setError(null);
    const { data, error: e } = await createClient().from("layers").update({ name }).eq("id", l.id).select("id");
    setBusy(false);
    if (e || !data?.length) return setError(e?.code === "23505" ? `${name} is already a layer in ${where}.` : "Could not rename the layer. Try again.");
    put(d, d.layers.map((x) => (x.id === l.id ? { ...x, name } : x)));
    onChanged?.(d.id, false);
    setEditing(null);
  }

  async function renameFolder() {
    const n = clean(name);
    if (!folder || !n || n === folder.name) return;
    setBusy(true);
    setError(null);
    const client = createClient();
    const { data, error: e } = await client.from("folders").update({ name: n }).eq("id", folder.id).select("id");
    if (e || !data?.length) {
      setBusy(false);
      return setError(e?.code === "23505" ? `There is already a folder called ${n} there.` : "Could not rename the folder. Try again.");
    }
    // The drawings inside keep everything; their references take the new name.
    const renamed = { ...tree, folders: tree.folders.map((x) => (x.id === folder.id ? { ...x, name: n } : x)) };
    const res = await saveReferences(client, renamed, referencesAfter(tree, renamed, folder.id));
    setBusy(false);
    onTree?.(res.tree);
    if (!res.ok) setError("Renamed, but some drawing names did not update. Check your signal and save again.");
  }

  async function moveDrawing(d: TreeDrawing, to: string) {
    setMovingDrawing(null);
    if (to === folderId) return;
    const reference = referenceFor(tree, to, ownName(tree, d));
    setBusy(true);
    setError(null);
    const { data, error: e } = await createClient().from("markups").update({ folder_id: to, reference }).eq("id", d.id).select("id");
    setBusy(false);
    if (e || !data?.length) return setError(e?.code === "23505" ? "That folder already has a layer with the same name as one on this drawing. Rename it first." : "Could not move the drawing. Try again.");
    onTree?.({ ...tree, drawings: tree.drawings.map((x) => (x.id === d.id ? { ...x, folderId: to, reference } : x)) });
    onChanged?.(d.id, false);
  }

  async function confirmed() {
    if (!ask) return;
    if (ask.kind === "folder") {
      setBusy(true);
      setError(null);
      const { data, error: e } = await createClient().from("folders").delete().eq("id", folderId).select("id");
      setBusy(false);
      if (e || !data?.length) return setError("Could not delete the folder. Try again.");
      onTree?.({ ...tree, folders: tree.folders.filter((x) => x.id !== folderId) });
      return onClose();
    }
    setBusy(true);
    setError(null);
    try {
      if (ask.kind === "layer") {
        const { data } = await createClient().from("marks").select("id").eq("layer_id", ask.l.id);
        await deleteLayer(ask.d.id, ask.l.id, (data ?? []).map((m) => m.id as string));
        put(ask.d, ask.d.layers.filter((x) => x.id !== ask.l.id));
        onChanged?.(ask.d.id, false);
      } else {
        await deleteDrawing(ask.d.id);
        onTree?.({ ...tree, drawings: tree.drawings.filter((x) => x.id !== ask.d.id) });
        onChanged?.(ask.d.id, true);
      }
      setAsk(null);
    } catch {
      setError("Could not delete it. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  const iconBtn = "flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink";

  // Drawn at the top of the page so the side menu or top bar never sit over it.
  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-ink/40" aria-hidden="true" onClick={() => !busy && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Manage ${where}`}
        className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-cream lg:inset-auto lg:top-1/2 lg:left-1/2 lg:max-h-[min(820px,88dvh)] lg:w-[min(760px,calc(100vw-64px))] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:shadow-[0_20px_60px_rgba(26,25,23,0.25)]"
      >
        <div className="flex items-center gap-3 border-b border-line-soft px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 lg:px-7 lg:pt-5 lg:pb-4">
          <div className="flex min-w-0 grow flex-col">
            <span className="text-[11px] font-extrabold tracking-[0.6px] text-indigo uppercase">Manage</span>
            <h2 className="truncate text-[22px] font-extrabold tracking-[-0.5px] lg:text-[26px]">{folder?.name ?? "Folder"}</h2>
            <p className="truncate text-[14px] font-semibold text-muted">{where}</p>
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-white hover:border-indigo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="relative min-h-0 grow overflow-y-auto px-4 pb-[max(env(safe-area-inset-bottom),24px)] lg:px-7 lg:pb-7">

        {can.drawings ? (
          <section className="mt-4 lg:max-w-[520px]">
            <h3 className={h3}>Name</h3>
            <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void renameFolder(); }}>
              <input aria-label="Folder name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-12 min-w-0 grow rounded-full border-2 border-line bg-white px-4 text-base font-bold outline-none focus:border-indigo" />
              <button type="submit" disabled={busy || !clean(name) || clean(name) === folder?.name} className="h-12 shrink-0 rounded-full border-2 border-line bg-white px-5 text-[15px] font-bold hover:border-indigo disabled:opacity-50">Save</button>
            </form>
          </section>
        ) : null}

        <section className="mt-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className={h3}>Drawings</h3>
            {can.drawings ? (
              <Link href={`/projects/${projectId}/add-drawing?folder=${folderId}`} onClick={onClose} className="flex h-11 items-center gap-1.5 rounded-full bg-indigo px-4 text-[15px] font-bold text-white no-underline hover:bg-indigo-dark hover:text-white">
                <Icon d="M12 5v14M5 12h14" /> Drawing
              </Link>
            ) : null}
          </div>
          {!drawings.length ? <p className="mt-2 text-[15px] text-muted">No drawings here yet.</p> : null}

        <div className="mt-3 flex flex-col gap-3">
          {drawings.map((d, i) => {
            const label = ownName(tree, d) || (drawings.length > 1 ? `Drawing ${i + 1}` : "Drawing");
            return (
              <section key={d.id} className="flex flex-col rounded-[22px] border border-line-soft bg-white p-2">
                <div className="flex items-center gap-2 pl-2">
                  <SheetIcon />
                  <span className="min-w-0 grow truncate text-[17px] font-extrabold">{label}</span>
                  {can.drawings && drawings.length > 1 ? (
                    <UpDown name={label} first={i === 0} last={i === drawings.length - 1} onMove={(step) => moveDrawingBy(i, step)} />
                  ) : null}
                  {/* With the arrows showing, phones get the eye alone so the drawing's name still fits. */}
                  <button type="button" aria-label={`Preview ${label}`} onClick={() => setPreview({ d, label })} className={`flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-[15px] font-bold text-indigo hover:bg-paper ${can.drawings && drawings.length > 1 ? "w-11 sm:w-auto sm:px-3.5" : "px-3.5"}`}>
                    <Icon d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
                    <span className={can.drawings && drawings.length > 1 ? "hidden sm:inline" : ""}>Preview</span>
                  </button>
                </div>

                <ul className="mt-1 flex grow flex-col">
                  {d.layers.map((l, li) =>
                    editing === l.id ? (
                      <li key={l.id}>
                        <NameForm value={text} onChange={setText} busy={busy} label={`New name for ${l.name}`} onSave={() => renameLayer(d, l)} onCancel={() => setEditing(null)} />
                      </li>
                    ) : (
                      <li key={l.id} className="flex min-h-11 items-center gap-2 rounded-xl pl-3">
                        <span className={`size-2.5 shrink-0 rounded-full ${l.total === 0 ? "bg-[#CFC8B8]" : l.done === l.total ? "bg-green" : "bg-orange"}`} />
                        {/* With the arrows showing, phones put the count under the name so the name fits. */}
                        <span className={`flex min-w-0 grow ${can.drawings && d.layers.length > 1 ? "flex-col sm:flex-row sm:items-center sm:gap-2" : "items-center gap-2"}`}>
                          <span className="min-w-0 grow truncate text-base font-semibold">{l.name}</span>
                          <span className="shrink-0 text-xs font-bold text-muted tabular-nums">{plural(l.total, "mark")}</span>
                        </span>
                        {can.drawings ? (
                          <>
                            {d.layers.length > 1 ? <UpDown name={l.name} first={li === 0} last={li === d.layers.length - 1} onMove={(step) => moveLayerBy(d, li, step)} /> : null}
                            <button type="button" aria-label={`Rename ${l.name}`} onClick={() => { setEditing(l.id); setText(l.name); setAdding(null); setError(null); }} className={iconBtn}>
                              <Icon d="M4 20h4L19 9l-4-4L4 16z" />
                            </button>
                            {can.markDelete ? <button type="button" aria-label={`Delete ${l.name}`} onClick={() => { setAsk({ kind: "layer", d, l }); setError(null); }} className={`${iconBtn} hover:text-[#B4372A]`}>
                              <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                            </button> : null}
                          </>
                        ) : null}
                      </li>
                    ),
                  )}
                </ul>

                {adding === d.id ? (
                  <NameForm value={text} onChange={setText} busy={busy} label="New layer name" placeholder="Like Slabs or Columns" onSave={() => addLayer(d)} onCancel={() => setAdding(null)} />
                ) : null}

                {(can.drawings || can.markDelete) && adding !== d.id ? (
                  <div className={`mt-1 grid gap-1.5 ${can.drawings && can.markDelete ? "grid-cols-4" : can.drawings ? "grid-cols-3" : "grid-cols-1"}`}>
                    {can.drawings ? (
                      <>
                    <button type="button" onClick={() => { setAdding(d.id); setText(""); setEditing(null); setError(null); }} className={tile}>
                      <Icon d="M12 5v14M5 12h14" /> Layer
                    </button>
                        <button type="button" onClick={() => { setMovingDrawing(movingDrawing === d.id ? null : d.id); setError(null); }} className={tile}>
                          <Icon d="M5 12h14M13 6l6 6-6 6" /> Move
                        </button>
                        <Link href={`/projects/${projectId}/markups/${d.id}/revision`} onClick={onClose} className={tile}>
                          <Icon d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" /> Revision
                        </Link>
                      </>
                    ) : null}
                    {can.markDelete ? (
                        <button type="button" onClick={() => { setAsk({ kind: "drawing", d, label }); setError(null); }} className={`${tileBase} border-[#E9B4AD] bg-white text-[#B4372A] hover:border-[#B4372A]`}>
                          <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /> Delete
                        </button>
                    ) : null}
                  </div>
                ) : null}

                {movingDrawing === d.id ? (
                  <label className="mt-2 flex flex-col gap-1 px-1">
                    <span className="text-sm font-bold">Move {label} into</span>
                    <select
                      value={folderId}
                      onChange={(e) => void moveDrawing(d, e.target.value)}
                      className="h-12 rounded-full border-2 border-indigo bg-white px-4 text-base font-bold outline-none"
                    >
                      {folderOptions(tree).map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {ask && ask.kind !== "folder" && ask.d.id === d.id ? (
                  <div className="mt-2 rounded-[18px] border-2 border-[#E9B4AD] bg-[#FCE4E1] p-3">
                    <p className="text-[17px] font-extrabold text-[#7A2219]">{ask.kind === "drawing" ? `Delete ${ask.label}?` : `Delete the ${ask.l.name} layer?`}</p>
                    <p className="mt-1 text-[14px] leading-snug text-[#7A2219]">
                      {ask.kind === "drawing"
                        ? `This removes the drawing, its ${plural(d.layers.length, "layer")} and ${plural(d.layers.reduce((t, l) => t + l.total, 0), "mark")}, with every photo and file.`
                        : `This removes ${plural(ask.l.total, "mark")} on it, with every photo and file.`}{" "}
                      <strong>It cannot be undone.</strong>
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button type="button" disabled={busy} onClick={() => setAsk(null)} className="h-12 rounded-full border-2 border-line bg-white text-[15px] font-bold">Keep it</button>
                      <button type="button" disabled={busy} onClick={confirmed} className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#B4372A] text-[15px] font-extrabold text-white disabled:opacity-60">
                        {busy ? <ButtonDots /> : null}
                        {busy ? "Deleting" : "Delete"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>

        </section>

        {can.markDelete ? (
          <section className="mt-6 border-t border-line-soft pt-5 lg:max-w-[520px]">
            {ask?.kind === "folder" ? (
              <div className="rounded-[18px] border-2 border-[#E9B4AD] bg-[#FCE4E1] p-3">
                <p className="text-[17px] font-extrabold text-[#7A2219]">Delete {folder?.name}?</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy} onClick={() => setAsk(null)} className="h-12 rounded-full border-2 border-line bg-white text-[15px] font-bold">Keep it</button>
                  <button type="button" disabled={busy} onClick={confirmed} className="h-12 rounded-full bg-[#B4372A] text-[15px] font-extrabold text-white disabled:opacity-60">Delete</button>
                </div>
              </div>
            ) : (
              <>
                <button type="button" disabled={!empty} onClick={() => { setAsk({ kind: "folder" }); setError(null); }} className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-[#E9B4AD] bg-white text-[15px] font-bold text-[#B4372A] hover:border-[#B4372A] disabled:opacity-50">
                  <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /> Delete folder
                </button>
                {!empty ? <p className="mt-1.5 text-center text-[13px] text-muted">Only an empty folder can be deleted. Move or delete what is in it first.</p> : null}
              </>
            )}
          </section>
        ) : null}

        {error ? (
          <p role="alert" className="mt-3 rounded-2xl bg-orange-tint px-3 py-2 text-sm font-semibold text-orange-dark">
            {error}
          </p>
        ) : null}
        </div>
      </div>
      {preview ? <DrawingPreview projectId={projectId} drawing={preview.d} title={preview.label} where={where} onClose={() => setPreview(null)} /> : null}
    </>,
    document.body,
  );
}

const h3 = "text-xs font-extrabold tracking-[0.5px] text-muted uppercase";
const tileBase = "flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 text-[12px] font-bold no-underline lg:h-[58px] lg:gap-1 lg:text-[13px]";
const tile = `${tileBase} border-line bg-white text-ink hover:border-indigo hover:text-ink`;

function NameForm({ value, onChange, busy, label, placeholder, onSave, onCancel }: { value: string; onChange: (v: string) => void; busy: boolean; label: string; placeholder?: string; onSave: () => void; onCancel: () => void }) {
  return (
    <form className="mt-1 flex items-center gap-1.5 p-1" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <input
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={40}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
        className="h-11 min-w-0 grow rounded-full border-2 border-indigo bg-white px-4 text-[15px] font-bold outline-none"
      />
      <button type="submit" disabled={busy} className="h-11 shrink-0 rounded-full bg-indigo px-4 text-sm font-bold text-white disabled:opacity-60">Save</button>
    </form>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
function SheetIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

/** Move a drawing or layer one place up or down. */
function UpDown({ name, first, last, onMove }: { name: string; first: boolean; last: boolean; onMove: (step: -1 | 1) => void }) {
  const btn = "flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-25 disabled:hover:bg-transparent";
  return (
    <span className="flex shrink-0">
      <button type="button" aria-label={`Move ${name} up`} disabled={first} onClick={() => onMove(-1)} className={btn}>
        <Icon d="M12 19V5M6 11l6-6 6 6" />
      </button>
      <button type="button" aria-label={`Move ${name} down`} disabled={last} onClick={() => onMove(1)} className={btn}>
        <Icon d="M12 5v14M6 13l6 6 6-6" />
      </button>
    </span>
  );
}

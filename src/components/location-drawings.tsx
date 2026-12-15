"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { deleteDrawing, deleteLayer } from "@/lib/remove";
import { ButtonDots } from "@/components/loading-logo";
import { drawingsIn, folderPath, ownName, takenLayerNames, type Tree, type TreeDrawing, type TreeLayer } from "@/lib/tree";

type Ask = null | { kind: "layer"; d: TreeDrawing; l: TreeLayer } | { kind: "drawing"; d: TreeDrawing; label: string };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Manage a location's drawings (16 Dec 2026): each drawing with its layers. Add a layer (editors),
 * rename or delete a layer, upload a new revision or delete the drawing (admins).
 * A layer name is used once per location; the database checks it too.
 */
export function LocationDrawings({
  projectId, folderId, tree, onTree, canEdit, isAdmin, onChanged, onClose,
}: {
  projectId: string;
  folderId: string;
  tree: Tree;
  onTree?: (t: Tree) => void;
  canEdit: boolean;
  isAdmin: boolean;
  /** A drawing's layers changed or it was deleted. */
  onChanged?: (markupId: string, deleted: boolean) => void;
  onClose: () => void;
}) {
  const where = folderPath(tree, folderId).map((f) => f.name).join(" › ");
  const drawings = drawingsIn(tree, folderId);
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, busy]);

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
    put(d, [...d.layers, { id: data.id as string, name, sort, done: 0, total: 0 }]);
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

  async function confirmed() {
    if (!ask) return;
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

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/40" aria-hidden="true" onClick={() => !busy && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Drawings in ${where}`}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-cream px-5 pt-3 pb-[max(env(safe-area-inset-bottom),24px)] shadow-[0_-12px_32px_rgba(26,25,23,0.18)] lg:inset-auto lg:top-1/2 lg:left-1/2 lg:max-h-[86dvh] lg:w-[540px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:px-7 lg:py-6"
      >
        <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-line lg:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h2 className="text-[24px] font-extrabold tracking-[-0.5px]">Drawings</h2>
            <p className="truncate text-[15px] font-bold text-muted">{where}</p>
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-paper">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        {!drawings.length ? <p className="mt-5 text-[15px] text-muted">No drawings here yet. Use the dots on {where}, then Drawing, to upload one.</p> : null}

        <div className="mt-4 flex flex-col gap-3">
          {drawings.map((d, i) => {
            const label = ownName(tree, d) || (drawings.length > 1 ? `Drawing ${i + 1}` : "Drawing");
            const first = d.layers[0];
            return (
              <section key={d.id} className="rounded-[22px] border border-line-soft bg-white p-2">
                <div className="flex items-center gap-2 pl-2">
                  <SheetIcon />
                  <span className="min-w-0 grow truncate text-[17px] font-extrabold">{label}</span>
                  {first ? (
                    <Link href={`/projects/${projectId}/markups/${d.id}?layer=${first.id}`} onClick={onClose} className="flex h-11 items-center rounded-full px-4 text-[15px] font-bold text-indigo no-underline hover:bg-paper">
                      Open
                    </Link>
                  ) : null}
                </div>

                <ul className="mt-1 flex flex-col">
                  {d.layers.map((l) =>
                    editing === l.id ? (
                      <li key={l.id}>
                        <NameForm value={text} onChange={setText} busy={busy} label={`New name for ${l.name}`} onSave={() => renameLayer(d, l)} onCancel={() => setEditing(null)} />
                      </li>
                    ) : (
                      <li key={l.id} className="flex min-h-11 items-center gap-2 rounded-xl pl-3">
                        <span className={`size-2.5 shrink-0 rounded-full ${l.total === 0 ? "bg-[#CFC8B8]" : l.done === l.total ? "bg-green" : "bg-orange"}`} />
                        <span className="min-w-0 grow truncate text-base font-semibold">{l.name}</span>
                        <span className="shrink-0 text-xs font-bold text-muted tabular-nums">{plural(l.total, "mark")}</span>
                        {isAdmin ? (
                          <>
                            <button type="button" aria-label={`Rename ${l.name}`} onClick={() => { setEditing(l.id); setText(l.name); setAdding(null); setError(null); }} className={iconBtn}>
                              <Icon d="M4 20h4L19 9l-4-4L4 16z" />
                            </button>
                            <button type="button" aria-label={`Delete ${l.name}`} onClick={() => { setAsk({ kind: "layer", d, l }); setError(null); }} className={`${iconBtn} hover:text-[#B4372A]`}>
                              <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                            </button>
                          </>
                        ) : null}
                      </li>
                    ),
                  )}
                </ul>

                {adding === d.id ? (
                  <NameForm value={text} onChange={setText} busy={busy} label="New layer name" placeholder="Like Slabs or Columns" onSave={() => addLayer(d)} onCancel={() => setAdding(null)} />
                ) : null}

                {canEdit && adding !== d.id ? (
                  <div className={`mt-1 grid gap-1.5 ${isAdmin ? "grid-cols-3" : "grid-cols-1"}`}>
                    <button type="button" onClick={() => { setAdding(d.id); setText(""); setEditing(null); setError(null); }} className={tile}>
                      <Icon d="M12 5v14M5 12h14" /> Layer
                    </button>
                    {isAdmin ? (
                      <>
                        <Link href={`/projects/${projectId}/markups/${d.id}/revision`} onClick={onClose} className={tile}>
                          <Icon d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" /> Revision
                        </Link>
                        <button type="button" onClick={() => { setAsk({ kind: "drawing", d, label }); setError(null); }} className={`${tileBase} border-[#E9B4AD] bg-white text-[#B4372A] hover:border-[#B4372A]`}>
                          <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /> Delete
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}

                {ask && ask.d.id === d.id ? (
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

        {error ? (
          <p role="alert" className="mt-3 rounded-2xl bg-orange-tint px-3 py-2 text-sm font-semibold text-orange-dark">
            {error}
          </p>
        ) : null}
      </div>
    </>
  );
}

const tileBase = "flex h-[58px] flex-col items-center justify-center gap-1 rounded-2xl border-2 text-[13px] font-bold no-underline";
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

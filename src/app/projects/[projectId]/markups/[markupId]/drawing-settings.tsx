"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { deleteDrawing, deleteLayer } from "@/lib/remove";
import { ButtonDots } from "@/components/loading-logo";
import { ErrorText } from "@/components/ui";
import { folderOptions, ownName, referenceFor, takenLayerNames, type Tree } from "@/lib/tree";

type L = { id: string; name: string };
type Confirm = null | { kind: "drawing" } | { kind: "layer"; layer: L };

const danger = "flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#B4372A] px-5 text-base font-extrabold text-white hover:bg-[#962C21] disabled:opacity-60";
const field = "h-[52px] min-w-0 grow rounded-full border-2 border-line bg-white px-4 text-base font-bold outline-none focus:border-indigo";
const small = "h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-[15px] font-bold hover:border-indigo disabled:opacity-60";

/** Admins only: rename the drawing and its layers, upload a new revision, delete layers or the whole drawing. */
export function DrawingSettings({
  projectId, markupId, reference, layers, marks, tree, onMoved, onRenamed, onLayerRenamed, onLayerDeleted, onClose,
}: {
  projectId: string;
  markupId: string;
  reference: string;
  layers: L[];
  marks: { id: string; layer_id: string }[];
  tree: Tree;
  onMoved: (folderId: string | null) => void;
  onRenamed: (reference: string) => void;
  onLayerRenamed: (id: string, name: string) => void;
  onLayerDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const me = tree.drawings.find((d) => d.id === markupId);
  const [ref, setRef] = useState(me ? ownName(tree, me) : reference);
  const [editing, setEditing] = useState<string | null>(null);
  const [layerName, setLayerName] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const currentFolder = tree.drawings.find((d) => d.id === markupId)?.folderId ?? null;
  const [folder, setFolder] = useState<string>(currentFolder ?? "");

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, busy]);

  const marksOn = (layerId: string) => marks.filter((m) => m.layer_id === layerId);
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

  async function rename() {
    const clean = referenceFor(tree, currentFolder, ref);
    if (!clean) return setError("Give it a name, or move it into a location first.");
    if (clean === reference) return;
    setBusy("rename");
    setError(null);
    const { data, error: e } = await createClient().from("markups").update({ reference: clean }).eq("id", markupId).select("id");
    setBusy(null);
    if (e || !data?.length) return setError("Could not rename the drawing. Check your signal and try again.");
    onRenamed(clean);
    router.refresh();
  }

  async function move() {
    const to = folder || null;
    if (to === currentFolder) return;
    setBusy("move");
    setError(null);
    const next = referenceFor(tree, to, ref);
    if (!next) return setError("Give it a name before taking it out of every location.");
    const { data, error: e } = await createClient().from("markups").update({ folder_id: to, reference: next }).eq("id", markupId).select("id");
    setBusy(null);
    if (e || !data?.length) return setError(e?.code === "23505" ? "That location already has a layer with the same name as one on this drawing. Rename it first." : "Could not move the drawing. Check your signal and try again.");
    onMoved(to);
    onRenamed(next);
  }

  async function renameLayer(l: L) {
    const clean = layerName.trim().replace(/\s+/g, " ");
    if (!clean || clean === l.name) return setEditing(null);
    if (layers.some((x) => x.id !== l.id && x.name.toLowerCase() === clean.toLowerCase()) || takenLayerNames(tree, currentFolder, markupId).has(clean.toLowerCase()))
      return setError(`${clean} is already a layer in this location.`);
    setBusy(`layer-${l.id}`);
    setError(null);
    const { data, error: e } = await createClient().from("layers").update({ name: clean }).eq("id", l.id).select("id");
    setBusy(null);
    if (e || !data?.length) return setError(e?.code === "23505" ? `${clean} is already a layer in this location.` : "Could not rename the layer. Try again.");
    onLayerRenamed(l.id, clean);
    setEditing(null);
  }

  async function confirmed() {
    if (!confirm) return;
    setError(null);
    try {
      if (confirm.kind === "layer") {
        setBusy("delete-layer");
        await deleteLayer(markupId, confirm.layer.id, marksOn(confirm.layer.id).map((m) => m.id));
        onLayerDeleted(confirm.layer.id);
        setConfirm(null);
        setBusy(null);
      } else {
        setBusy("delete-drawing");
        await deleteDrawing(markupId);
        router.replace(`/projects/${projectId}/markups`);
        router.refresh();
      }
    } catch {
      setBusy(null);
      setError("Could not delete it. Check your signal and try again.");
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/40" aria-hidden="true" onClick={() => !busy && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit drawing"
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-cream px-5 pt-3 pb-[max(env(safe-area-inset-bottom),24px)] shadow-[0_-12px_32px_rgba(26,25,23,0.18)] lg:inset-auto lg:top-1/2 lg:left-1/2 lg:w-[520px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:px-7 lg:py-6"
      >
        <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-line lg:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h2 className="text-[24px] font-extrabold tracking-[-0.5px]">Edit drawing</h2>
            <p className="text-[15px] leading-snug text-muted">Only admins see this.</p>
          </div>
          <button type="button" aria-label="Close" disabled={!!busy} onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-paper">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        {confirm ? (
          <div className="mt-5 rounded-[22px] border-2 border-[#E9B4AD] bg-[#FCE4E1] p-4">
            <p className="text-[19px] font-extrabold text-[#7A2219]">
              {confirm.kind === "drawing" ? `Delete ${reference}?` : `Delete the ${confirm.layer.name} layer?`}
            </p>
            <p className="mt-1.5 text-[15px] leading-snug text-[#7A2219]">
              {confirm.kind === "drawing"
                ? `This removes the drawing, its ${plural(layers.length, "layer")} and ${plural(marks.length, "mark")}, with every photo and file on them.`
                : `This removes ${plural(marksOn(confirm.layer.id).length, "mark")} on it, with every photo and file on them.`}{" "}
              <strong>It cannot be undone.</strong> Download it first if you need a copy.
            </p>
            {error ? <ErrorText>{error}</ErrorText> : null}
            <div className="mt-4 grid gap-2">
              <button type="button" onClick={confirmed} disabled={!!busy} className={danger}>
                {busy ? <ButtonDots /> : null}
                {busy ? "Deleting" : "Delete for good"}
              </button>
              <button type="button" onClick={() => { setConfirm(null); setError(null); }} disabled={!!busy} className="h-[52px] rounded-full border-2 border-line bg-white text-base font-bold hover:border-indigo">
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <>
            <section className="mt-5">
              <label htmlFor="drawing-folder" className="text-[17px] font-extrabold">Location</label>
              <p className="text-[14px] text-muted">Where it sits under Markups, like A1 › Level 7.</p>
              <div className="mt-2 flex items-center gap-2">
                <select id="drawing-folder" value={folder} onChange={(e) => setFolder(e.target.value)} className={`${field} appearance-none`}>
                  <option value="">No location</option>
                  {folderOptions(tree).map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
                <button type="button" onClick={move} disabled={!!busy || (folder || null) === currentFolder} className={small}>
                  {busy === "move" ? "Moving" : "Move"}
                </button>
              </div>
            </section>

            <section className="mt-6">
              <label htmlFor="drawing-location" className="text-[17px] font-extrabold">Drawing name</label>
              <p className="text-[14px] text-muted">Leave it empty when the location says it all. Photos already taken keep their old stamp.</p>
              <div className="mt-2 flex items-center gap-2">
                <input id="drawing-location" value={ref} maxLength={60} placeholder="Like DR-101" onChange={(e) => setRef(e.target.value)} onKeyDown={(e) => e.key === "Enter" && rename()} className={field} />
                <button type="button" onClick={rename} disabled={!!busy || referenceFor(tree, currentFolder, ref) === reference} className={small}>
                  {busy === "rename" ? "Saving" : "Save"}
                </button>
              </div>
            </section>

            <section className="mt-6">
              <h3 className="text-[17px] font-extrabold">Layers</h3>
              <ul className="mt-2 flex flex-col gap-2">
                {layers.map((l) => (
                  <li key={l.id} className="flex min-h-[60px] items-center gap-2 rounded-[18px] border border-line-soft bg-white py-1.5 pr-1.5 pl-4">
                    {editing === l.id ? (
                      <>
                        <input
                          autoFocus
                          aria-label={`New name for ${l.name}`}
                          value={layerName}
                          maxLength={40}
                          onChange={(e) => setLayerName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") renameLayer(l); if (e.key === "Escape") setEditing(null); }}
                          className="h-11 min-w-0 grow rounded-full border-2 border-indigo bg-white px-3 text-base font-bold outline-none"
                        />
                        <button type="button" onClick={() => renameLayer(l)} disabled={!!busy} className={small}>{busy === `layer-${l.id}` ? "Saving" : "Save"}</button>
                      </>
                    ) : (
                      <>
                        <span className="flex min-w-0 grow flex-col">
                          <span className="truncate text-base font-extrabold">{l.name}</span>
                          <span className="text-[13px] text-muted">{plural(marksOn(l.id).length, "mark")}</span>
                        </span>
                        <button type="button" onClick={() => { setEditing(l.id); setLayerName(l.name); setError(null); }} disabled={!!busy} className={small}>Rename</button>
                        <button
                          type="button"
                          onClick={() => (layers.length > 1 ? setConfirm({ kind: "layer", layer: l }) : setError("A drawing needs at least one layer. Add another layer first, or delete the whole drawing."))}
                          disabled={!!busy}
                          className="h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-[15px] font-bold text-[#B4372A] hover:border-[#B4372A]"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-6">
              <h3 className="text-[17px] font-extrabold">New revision</h3>
              <p className="text-[14px] text-muted">Upload the newer PDF of this drawing. Every mark, photo and file stays.</p>
              <Link href={`/projects/${projectId}/markups/${markupId}/revision`} className="mt-2 flex h-[52px] items-center justify-center rounded-full border-2 border-line bg-white text-base font-bold text-ink no-underline hover:border-indigo hover:text-ink">
                Upload a new revision
              </Link>
            </section>

            {error ? <ErrorText>{error}</ErrorText> : null}

            <section className="mt-7 border-t border-line-soft pt-5">
              <button type="button" onClick={() => { setConfirm({ kind: "drawing" }); setError(null); }} disabled={!!busy} className="h-[52px] w-full rounded-full border-2 border-[#E9B4AD] bg-white text-base font-extrabold text-[#B4372A] hover:border-[#B4372A]">
                Delete this drawing
              </button>
            </section>
          </>
        )}
      </div>
    </>
  );
}

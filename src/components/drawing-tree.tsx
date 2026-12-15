"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { drawingCount, drawingsIn, folderCount, folderDrawings, folderPath, moveTargets, subFolders, type Tree, type TreeDrawing, type TreeFolder, type TreeLayer } from "@/lib/tree";

type Props = {
  projectId: string;
  tree: Tree;
  onTree?: (t: Tree) => void;
  /** The drawing and layer open now, highlighted and opened out. */
  current?: { markupId: string; layerId: string } | null;
  /** A layer of the open drawing was picked: switch in place instead of loading the page again. */
  onPickLayer?: (layerId: string) => void;
  /** Add a layer to the open drawing. */
  onAddLayer?: () => void;
  /** Any link was followed (a sheet closes). */
  onNavigate?: () => void;
  canEdit: boolean;
  isAdmin: boolean;
  /** Words to look for in folder names and locations. */
  query?: string;
  /** Bigger rows for the Markups page. */
  roomy?: boolean;
};

const openKey = (projectId: string) => `kb:tree-open:${projectId}`;

/**
 * The drawings as a tree: folders (Block > Level) open to show their drawings, drawings open to show
 * their layers. Tap a layer to open it. A folder with one drawing shows its layers straight under it.
 */
export function DrawingTree({ projectId, tree, onTree, current, onPickLayer, onAddLayer, onNavigate, canEdit, isAdmin, query = "", roomy }: Props) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState<string | null | undefined>(undefined); // folder id, null for the top, undefined when closed
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Remember what was opened out, and always open the way down to the current drawing.
  useEffect(() => {
    let saved: string[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(openKey(projectId)) ?? "[]");
    } catch {}
    const next = new Set(saved);
    const d = current ? tree.drawings.find((x) => x.id === current.markupId) : null;
    if (d) {
      folderPath(tree, d.folderId).forEach((f) => next.add(f.id));
      next.add(d.id);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device
    setOpen(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, current?.markupId]);

  const toggle = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      try {
        localStorage.setItem(openKey(projectId), JSON.stringify([...n]));
      } catch {}
      return n;
    });

  // Searching: keep drawings whose folders and location hold every word, and everything above them.
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const shownTree = useMemo<Tree>(() => {
    const words = q.split(/\s+/).filter(Boolean);
    if (!words.length) return tree;
    const drawings = tree.drawings.filter((d) => {
      const hay = [...folderPath(tree, d.folderId).map((f) => f.name), d.reference].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    const keep = new Set<string>();
    drawings.forEach((d) => folderPath(tree, d.folderId).forEach((f) => keep.add(f.id)));
    return { folders: tree.folders.filter((f) => keep.has(f.id)), drawings };
  }, [tree, q]);
  const searching = words.length > 0;
  const isOpen = (id: string) => searching || open.has(id);

  async function addFolder(parentId: string | null, raw: string) {
    const name = raw.trim().replace(/\s+/g, " ");
    if (!name) return setAdding(undefined);
    setError(null);
    const id = crypto.randomUUID();
    const sort = Math.max(-1, ...subFolders(tree, parentId).map((f) => f.sort)) + 1;
    const { error: e } = await createClient().from("folders").insert({ id, project_id: projectId, parent_id: parentId, name, sort_order: sort });
    if (e) return setError(e.code === "23505" ? `There is already a folder called ${name} here.` : "Could not add the folder. Check your signal and try again.");
    onTree?.({ ...tree, folders: [...tree.folders, { id, parentId, name, sort }] });
    setAdding(undefined);
    if (parentId && !open.has(parentId)) toggle(parentId);
  }

  async function rename(f: TreeFolder, raw: string) {
    const name = raw.trim().replace(/\s+/g, " ");
    setRenaming(null);
    if (!name || name === f.name) return;
    setError(null);
    const { data, error: e } = await createClient().from("folders").update({ name }).eq("id", f.id).select("id");
    if (e || !data?.length) return setError(e?.code === "23505" ? `There is already a folder called ${name} here.` : "Could not rename the folder. Try again.");
    onTree?.({ ...tree, folders: tree.folders.map((x) => (x.id === f.id ? { ...x, name } : x)) });
  }

  async function moveTo(f: TreeFolder, parentId: string | null) {
    setMoving(null);
    if (parentId === f.parentId) return;
    setError(null);
    const sort = Math.max(-1, ...subFolders(tree, parentId).map((x) => x.sort)) + 1;
    const { data, error: e } = await createClient().from("folders").update({ parent_id: parentId, sort_order: sort }).eq("id", f.id).select("id");
    if (e || !data?.length) return setError(e?.code === "23505" ? `There is already a ${f.name} there.` : "Could not move the location. Try again.");
    onTree?.({ ...tree, folders: tree.folders.map((x) => (x.id === f.id ? { ...x, parentId, sort } : x)) });
    if (parentId && !open.has(parentId)) toggle(parentId);
  }

  async function remove(f: TreeFolder) {
    setMenu(null);
    if (subFolders(tree, f.id).length || drawingsIn(tree, f.id).length) return setError(`${f.name} is not empty. Move or delete what is inside first.`);
    setError(null);
    const { data, error: e } = await createClient().from("folders").delete().eq("id", f.id).select("id");
    if (e || !data?.length) return setError("Could not delete the folder. Try again.");
    onTree?.({ ...tree, folders: tree.folders.filter((x) => x.id !== f.id) });
  }

  const pad = (depth: number) => ({ paddingLeft: 6 + depth * (roomy ? 18 : 14) });
  // The way down to the open layer is tinted, the layer itself filled, so you always see where you are.
  const openDrawing = current ? tree.drawings.find((d) => d.id === current.markupId) ?? null : null;
  const onPath = new Set(openDrawing ? folderPath(tree, openDrawing.folderId).map((f) => f.id) : []);
  const rowH = roomy ? "min-h-[52px]" : "min-h-11";

  function layerRow(d: TreeDrawing, l: TreeLayer, depth: number, sheet?: string) {
    const on = current?.markupId === d.id && current.layerId === l.id;
    const here = current?.markupId === d.id && !!onPickLayer;
    const dot = l.total === 0 ? "bg-[#CFC8B8]" : l.done === l.total ? "bg-green" : "bg-orange";
    return (
      <Link
        key={l.id}
        href={`/projects/${projectId}/markups/${d.id}?layer=${l.id}`}
        onClick={(e) => {
          if (here) {
            e.preventDefault();
            onPickLayer?.(l.id);
          }
          onNavigate?.();
        }}
        aria-current={on ? "page" : undefined}
        className={`flex ${rowH} items-center gap-2.5 rounded-xl pr-3 no-underline ${on ? "bg-indigo text-white hover:text-white" : "text-ink hover:bg-paper hover:text-ink"}`}
        style={pad(depth)}
      >
        <span className={`ml-1.5 size-2.5 shrink-0 rounded-full ${on ? "bg-white" : dot}`} />
        <span className={`min-w-0 grow truncate ${roomy ? "text-base" : "text-[15px]"} ${on ? "font-extrabold" : "font-semibold"}`}>
          {l.name}
          {sheet ? <span className={`ml-1.5 text-xs font-bold ${on ? "text-white/75" : "text-muted"}`}>{sheet}</span> : null}
        </span>
        <span className={`shrink-0 text-xs font-bold tabular-nums ${on ? "text-white/80" : "text-muted"}`}>{l.total ? `${l.done}/${l.total}` : "0"}</span>
      </Link>
    );
  }

  function addLayerRow(d: TreeDrawing, depth: number) {
    if (!onAddLayer || !canEdit || current?.markupId !== d.id) return null;
    return (
      <button key="add-layer" type="button" onClick={onAddLayer} className={`flex ${rowH} w-full items-center gap-2.5 rounded-xl pr-3 text-left text-[15px] font-bold text-indigo hover:bg-paper`} style={pad(depth)}>
        <span className="ml-0.5 text-lg leading-none">+</span> Add a layer
      </button>
    );
  }

  /** Layers of every unnamed drawing in a folder as one list; each opens its own drawing. A name used twice says which sheet. */
  function inlineLayers(ds: TreeDrawing[], depth: number) {
    if (!ds.length) return null;
    const seen = new Map<string, number>();
    ds.forEach((d) => d.layers.forEach((l) => seen.set(l.name.toLowerCase(), (seen.get(l.name.toLowerCase()) ?? 0) + 1)));
    return ds.flatMap((d, i) => [
      ...d.layers.map((l) => layerRow(d, l, depth, ds.length > 1 && (seen.get(l.name.toLowerCase()) ?? 0) > 1 ? `sheet ${i + 1}` : undefined)),
      addLayerRow(d, depth),
    ]);
  }

  function drawingRows(d: TreeDrawing, depth: number, label: string) {
    const c = drawingCount(d);
    const o = isOpen(d.id);
    const here = current?.markupId === d.id;
    return (
      <div key={d.id}>
        <button type="button" onClick={() => toggle(d.id)} aria-expanded={o} className={`flex ${rowH} w-full items-center gap-2 rounded-xl pr-3 text-left ${here ? "bg-indigo-tint text-indigo-dark" : "text-ink hover:bg-paper"}`} style={pad(depth)}>
          <Chevron open={o} />
          <SheetIcon />
          <span className={`min-w-0 grow truncate ${roomy ? "text-[17px]" : "text-[15px]"} font-bold`}>{label}</span>
          <Count done={c.done} total={c.total} />
        </button>
        {o ? (
          <div>
            {d.layers.map((l) => layerRow(d, l, depth + 1))}
            {addLayerRow(d, depth + 1)}
          </div>
        ) : null}
      </div>
    );
  }

  function folderRows(f: TreeFolder, depth: number): ReactNode {
    const o = isOpen(f.id);
    const { inline, named } = folderDrawings(shownTree, f.id);
    const subs = subFolders(shownTree, f.id);
    const c = folderCount(shownTree, f.id);
    const here = onPath.has(f.id);
    return (
      <div key={f.id}>
        <div className="group flex items-center">
          {renaming === f.id ? (
            <NameInput initial={f.name} label="Folder name" onDone={(n) => rename(f, n)} style={pad(depth)} />
          ) : (
            <button type="button" onClick={() => toggle(f.id)} aria-expanded={o} className={`flex ${rowH} min-w-0 grow items-center gap-2 rounded-xl pr-2 text-left ${here ? "bg-indigo-tint text-indigo-dark" : "text-ink hover:bg-paper"}`} style={pad(depth)}>
              <Chevron open={o} />
              <FolderIcon open={o} />
              <span className={`min-w-0 grow truncate ${roomy ? "text-[17px]" : "text-[15px]"} font-extrabold`}>{f.name}</span>
              <Count done={c.done} total={c.total} />
            </button>
          )}
          {canEdit && !searching ? (
            <button type="button" aria-label={`More for ${f.name}`} aria-expanded={menu === f.id} onClick={() => setMenu(menu === f.id ? null : f.id)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
              <DotsIcon />
            </button>
          ) : null}
        </div>
        {menu === f.id ? (
          <div className="my-1 mr-2 grid grid-cols-3 gap-1.5" style={{ marginLeft: 6 + (depth + 1) * (roomy ? 18 : 14) }}>
            <Link href={`/projects/${projectId}/add-drawing?folder=${f.id}`} onClick={() => { setMenu(null); onNavigate?.(); }} aria-label={`Upload a drawing to ${f.name}`} className={`${tileBase} border-indigo bg-indigo text-white hover:bg-indigo-dark hover:text-white`}>
              <TileIcon d="M12 16V4M7 9l5-5 5 5M5 20h14" /> Drawing
            </Link>
            <button type="button" aria-label={`New folder inside ${f.name}`} onClick={() => { setMenu(null); setAdding(f.id); if (!open.has(f.id)) toggle(f.id); }} className={tile}>
              <TileIcon d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM12 11v6M9 14h6" /> Folder
            </button>
            {isAdmin ? (
              <>
                <button type="button" aria-label={`Rename ${f.name}`} onClick={() => { setMenu(null); setRenaming(f.id); }} className={tile}>
                  <TileIcon d="M4 20h4L19 9l-4-4L4 16z" /> Rename
                </button>
                <button type="button" aria-label={`Move ${f.name}`} onClick={() => { setMenu(null); setMoving(f.id); }} className={tile}>
                  <TileIcon d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /> Move
                </button>
                <button type="button" aria-label={`Delete ${f.name}`} onClick={() => remove(f)} className={`${tileBase} border-[#E9B4AD] bg-white text-[#B4372A] hover:border-[#B4372A]`}>
                  <TileIcon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /> Delete
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {moving === f.id ? (
          <div className="my-1 mr-2 rounded-2xl border-2 border-indigo bg-white p-1.5" style={{ marginLeft: 6 + (depth + 1) * (roomy ? 18 : 14) }}>
            <p className="px-2 pt-1 pb-1.5 text-sm font-extrabold">Move {f.name} into</p>
            <div className="max-h-[260px] overflow-y-auto">
              <button type="button" onClick={() => moveTo(f, null)} className={`flex h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-[15px] font-bold ${f.parentId === null ? "text-muted" : "hover:bg-paper"}`} disabled={f.parentId === null}>
                The top, under Markups
              </button>
              {moveTargets(tree, f.id).map((t) => (
                <button key={t.id} type="button" disabled={t.id === f.parentId} onClick={() => moveTo(f, t.id)} className={`flex h-11 w-full items-center gap-2 rounded-xl pr-2 text-left text-[15px] font-bold ${t.id === f.parentId ? "text-muted" : "hover:bg-paper"}`} style={{ paddingLeft: 8 + t.depth * 16 }}>
                  <FolderIcon open={false} />
                  <span className="min-w-0 grow truncate">{t.name}</span>
                  {t.id === f.parentId ? <span className="text-xs">Here now</span> : null}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setMoving(null)} className="mt-1 h-11 w-full rounded-full text-[15px] font-bold text-muted hover:bg-paper">Cancel</button>
          </div>
        ) : null}
        {o ? (
          <div>
            {inlineLayers(inline, depth + 1)}
            {subs.map((s) => folderRows(s, depth + 1))}
            {named.map(({ d, label }) => drawingRows(d, depth + 1, label))}
            {adding === f.id ? <NameInput initial="" label="New folder name" placeholder="Folder name, like Level 2" onDone={(n) => addFolder(f.id, n)} style={pad(depth + 1)} /> : null}
            {!inline.length && !subs.length && !named.length && adding !== f.id ? (
              canEdit ? (
                <Link href={`/projects/${projectId}/add-drawing?folder=${f.id}`} onClick={onNavigate} className={`flex ${rowH} items-center gap-2 rounded-xl pr-3 text-[15px] font-bold text-indigo no-underline hover:bg-paper`} style={pad(depth + 1)}>
                  <span className="ml-1 text-lg leading-none">+</span> Drawing
                </Link>
              ) : (
                <p className="py-2 text-sm text-muted" style={pad(depth + 1)}>Nothing here yet.</p>
              )
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  const top = subFolders(shownTree, null);
  const loose = folderDrawings(shownTree, null).named;

  return (
    <div className="flex flex-col">
      {top.map((f) => folderRows(f, 0))}
      {loose.map(({ d, label }) => drawingRows(d, 0, label))}
      {adding === null ? <NameInput initial="" label="New folder name" placeholder="Like Block A1 or Drainage" onDone={(n) => addFolder(null, n)} style={pad(0)} /> : null}
      {searching && !shownTree.drawings.length ? <p className="px-2 py-3 text-[15px] text-muted">Nothing matches &ldquo;{query.trim()}&rdquo;.</p> : null}
      {error ? (
        <p role="alert" className="mt-2 rounded-2xl bg-orange-tint px-3 py-2 text-sm font-semibold text-orange-dark">
          {error}
        </p>
      ) : null}
      {canEdit && !searching && adding !== null ? (
        <button type="button" onClick={() => setAdding(null)} className={`mt-1 flex ${rowH} items-center gap-2 rounded-xl px-2 text-left text-[15px] font-bold text-indigo hover:bg-paper`}>
          <span className="text-lg leading-none">+</span> Folder
        </button>
      ) : null}
    </div>
  );
}

const tileBase = "flex h-[58px] flex-col items-center justify-center gap-1 rounded-2xl border-2 text-[13px] font-bold no-underline";
const tile = `${tileBase} border-line bg-white text-ink hover:border-indigo hover:text-ink`;
function TileIcon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function NameInput({ initial, label, placeholder, onDone, style }: { initial: string; label: string; placeholder?: string; onDone: (name: string) => void; style?: React.CSSProperties }) {
  const [v, setV] = useState(initial);
  return (
    <form className="flex grow items-center gap-1.5 py-1 pr-1" style={style} onSubmit={(e) => { e.preventDefault(); onDone(v); }}>
      <input
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        value={v}
        maxLength={60}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onDone(initial); }}
        className="h-11 min-w-0 grow rounded-full border-2 border-indigo bg-white px-4 text-[15px] font-bold outline-none"
      />
      <button type="submit" className="h-11 shrink-0 rounded-full bg-indigo px-4 text-sm font-bold text-white">Save</button>
    </form>
  );
}

function Count({ done, total }: { done: number; total: number }) {
  if (!total) return null;
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums ${done === total ? "bg-green-tint text-green-dark" : "bg-[#ECE7DC] text-muted"}`}>{done}/{total}</span>;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={open ? "#E7E7FB" : "none"} stroke="#4B4FD6" strokeWidth="2" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
    </svg>
  );
}
function SheetIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-muted">
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}
function DotsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

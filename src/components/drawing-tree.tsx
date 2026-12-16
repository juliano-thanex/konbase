"use client";

import type { Can } from "@/lib/roles";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { DotsMenu, ICONS } from "@/components/dots-menu";
import { ManageFolder } from "@/components/manage-folder";
import { drawingCount, folderCount, folderDrawings, folderPath, moveTargets, referencesAfter, saveReferences, subFolders, type Tree, type TreeDrawing, type TreeFolder, type TreeLayer } from "@/lib/tree";

type Props = {
  projectId: string;
  tree: Tree;
  onTree?: (t: Tree) => void;
  /** Where you are now: highlighted and opened out. */
  current?: { markupId: string; layerId: string; markId?: string | null } | null;
  /** A layer of the open drawing was picked: switch in place instead of loading the page again. */
  onPickLayer?: (layerId: string) => void;
  /** A mark of the open drawing was picked: open its card in place. */
  onPickMark?: (layerId: string, markId: string) => void;
  /** A drawing was changed from a folder's Manage card (layers, moved or deleted). */
  onDrawingChanged?: (markupId: string, deleted: boolean) => void;
  /** Show the box to name a new top folder (opened from the Markups dots). */
  topAdd?: boolean;
  onTopAddDone?: () => void;
  /** Any link was followed (a drawer closes). */
  onNavigate?: () => void;
  /** What the signed-in person may do on this project. */
  can: Can;
  /** Bigger rows for the phone Markups page. */
  roomy?: boolean;
};

const openKey = (projectId: string) => `kb:tree-open:${projectId}`;

/**
 * The project as a tree: Folder > Layer > Mark. Folders can hold folders. Every drawing in a folder puts
 * its layers straight under it; tap a layer to open it, tap a mark to open its card.
 * Everything else is in a folder's dots: + Folder, Move, Manage.
 */
export function DrawingTree({ projectId, tree, onTree, current, onPickLayer, onPickMark, onDrawingChanged, topAdd, onTopAddDone, onNavigate, can, roomy }: Props) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [topOpen, setTopOpen] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [managing, setManaging] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Remember what was opened out on this device, and always open the way down to where you are.
  useEffect(() => {
    let saved: string[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(openKey(projectId)) ?? "[]");
    } catch {}
    const next = new Set(saved);
    const d = current ? tree.drawings.find((x) => x.id === current.markupId) : null;
    if (d) {
      folderPath(tree, d.folderId).forEach((f) => next.add(f.id));
      if (current?.layerId) next.add(current.layerId);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device
    setOpen(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, current?.markupId, current?.layerId]);

  const toggle = (id: string, force?: boolean) =>
    setOpen((o) => {
      const n = new Set(o);
      if (force ?? !n.has(id)) n.add(id);
      else n.delete(id);
      try {
        localStorage.setItem(openKey(projectId), JSON.stringify([...n]));
      } catch {}
      return n;
    });

  async function addFolder(parentId: string | null, raw: string) {
    const name = raw.trim().replace(/\s+/g, " ");
    const done = () => {
      setAdding(null);
      if (parentId === null) { setTopOpen(false); onTopAddDone?.(); }
    };
    if (!name) return done();
    setError(null);
    const id = crypto.randomUUID();
    const sort = Math.max(-1, ...subFolders(tree, parentId).map((f) => f.sort)) + 1;
    const { error: e } = await createClient().from("folders").insert({ id, project_id: projectId, parent_id: parentId, name, sort_order: sort });
    if (e) return setError(e.code === "23505" ? `There is already a folder called ${name} here.` : "Could not add the folder. Check your signal and try again.");
    onTree?.({ ...tree, folders: [...tree.folders, { id, parentId, name, sort }] });
    done();
    if (parentId) toggle(parentId, true);
  }

  async function moveTo(f: TreeFolder, parentId: string | null) {
    setMoving(null);
    if (parentId === f.parentId) return;
    setError(null);
    const sort = Math.max(-1, ...subFolders(tree, parentId).map((x) => x.sort)) + 1;
    const client = createClient();
    const { data, error: e } = await client.from("folders").update({ parent_id: parentId, sort_order: sort }).eq("id", f.id).select("id");
    if (e || !data?.length) return setError(e?.code === "23505" ? `There is already a ${f.name} there.` : "Could not move the folder. Try again.");
    // Its drawings, layers and marks stay inside it; only their references follow the new place.
    const moved = { ...tree, folders: tree.folders.map((x) => (x.id === f.id ? { ...x, parentId, sort } : x)) };
    const res = await saveReferences(client, moved, referencesAfter(tree, moved, f.id));
    onTree?.(res.tree);
    if (!res.ok) setError("The folder moved, but some drawing names did not update. Check your signal and move it again.");
    if (parentId) toggle(parentId, true);
  }

  // Up or down one place among the folders next to it. Every neighbour gets a clean number so the order sticks.
  async function reorder(f: TreeFolder, step: -1 | 1) {
    const sibs = subFolders(tree, f.parentId);
    const i = sibs.findIndex((x) => x.id === f.id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    const order = [...sibs];
    [order[i], order[j]] = [order[j], order[i]];
    const changes = order.map((x, k) => ({ id: x.id, sort: k })).filter((c) => sibs.find((x) => x.id === c.id)!.sort !== c.sort);
    const sortOf = new Map(changes.map((c) => [c.id, c.sort]));
    const before = tree;
    onTree?.({ ...tree, folders: tree.folders.map((x) => (sortOf.has(x.id) ? { ...x, sort: sortOf.get(x.id)! } : x)) });
    setError(null);
    const client = createClient();
    const results = await Promise.all(changes.map((c) => client.from("folders").update({ sort_order: c.sort }).eq("id", c.id).select("id")));
    if (results.some((r) => r.error || !r.data?.length)) {
      onTree?.(before);
      setError("Could not change the order. Check your signal and try again.");
    }
  }

  const rowH = roomy ? "min-h-[52px]" : "min-h-11";
  const text = roomy ? "text-[17px]" : "text-[15px]";

  function markRows(d: TreeDrawing, l: TreeLayer) {
    if (!l.marks.length) return null;
    return (
      <Branch>
        {l.marks.map((m) => {
          const on = current?.markupId === d.id && current.markId === m.id;
          const here = current?.markupId === d.id && !!onPickMark;
          return (
            <Link
              key={m.id}
              href={`/projects/${projectId}/markups/${d.id}?layer=${l.id}&mark=${m.id}`}
              onClick={(e) => {
                if (here) {
                  e.preventDefault();
                  onPickMark?.(l.id, m.id);
                }
                onNavigate?.();
              }}
              aria-current={on ? "true" : undefined}
              className={`flex min-h-11 items-center gap-2 rounded-xl pr-2 pl-2.5 no-underline ${on ? "bg-indigo text-white hover:text-white" : "text-ink hover:bg-paper hover:text-ink"}`}
            >
              <span className={`size-2 shrink-0 rotate-45 rounded-[2px] ${m.done ? "bg-green" : "bg-orange"} ${on ? "ring-2 ring-white" : ""}`} aria-hidden="true" />
              <span className={`min-w-0 grow truncate text-[14px] ${on ? "font-bold" : "font-medium"}`}>{m.name}</span>
              <span className="sr-only">{m.done ? "Completed" : "In progress"}</span>
            </Link>
          );
        })}
      </Branch>
    );
  }

  function layerRow(d: TreeDrawing, l: TreeLayer) {
    const on = current?.markupId === d.id && current.layerId === l.id && !current.markId;
    const here = current?.markupId === d.id && !!onPickLayer;
    const o = open.has(l.id);
    return (
      <div key={l.id}>
        <div className={`flex ${rowH} items-center rounded-xl ${on ? "bg-indigo text-white" : "text-ink hover:bg-paper"}`}>
          {l.marks.length ? (
            <button type="button" onClick={() => toggle(l.id)} aria-expanded={o} aria-label={`${o ? "Hide" : "Show"} the marks on ${l.name}`} className="flex h-11 w-8 shrink-0 items-center justify-center">
              <Chevron open={o} light={on} />
            </button>
          ) : (
            <span className="w-8 shrink-0" />
          )}
          <Link
            href={`/projects/${projectId}/markups/${d.id}?layer=${l.id}`}
            onClick={(e) => {
              if (here) {
                e.preventDefault();
                onPickLayer?.(l.id);
              }
              toggle(l.id, true);
              onNavigate?.();
            }}
            aria-current={on ? "page" : undefined}
            className={`flex min-w-0 grow items-center gap-2 self-stretch pr-3 no-underline ${on ? "text-white hover:text-white" : "text-ink hover:text-ink"}`}
          >
            <LayerIcon light={on} />
            <span className={`min-w-0 grow truncate ${text} ${on ? "font-extrabold" : "font-semibold"}`}>{l.name}</span>
            <span className={`shrink-0 text-xs font-bold tabular-nums ${on ? "text-white/80" : "text-muted"}`}>{l.total ? `${l.done}/${l.total}` : "0"}</span>
          </Link>
        </div>
        {o ? markRows(d, l) : null}
      </div>
    );
  }

  function folderRows(f: TreeFolder): ReactNode {
    const o = open.has(f.id);
    const { inline, named } = folderDrawings(tree, f.id);
    const subs = subFolders(tree, f.id);
    const c = folderCount(tree, f.id);
    const sibs = subFolders(tree, f.parentId);
    const first = sibs[0]?.id === f.id;
    const last = sibs[sibs.length - 1]?.id === f.id;
    return (
      <div key={f.id}>
        <div className="flex items-center">
          <button type="button" onClick={() => toggle(f.id)} aria-expanded={o} className={`flex ${rowH} min-w-0 grow items-center gap-2 rounded-xl pr-2 pl-1 text-left text-ink hover:bg-paper`}>
            <Chevron open={o} />
            <FolderIcon open={o} />
            <span className={`min-w-0 grow truncate ${text} font-extrabold`}>{f.name}</span>
            {c.total ? <Count done={c.done} total={c.total} /> : null}
          </button>
          {can.drawings || can.markDelete ? (
            <DotsMenu
              label={`More for ${f.name}`}
              items={[
                ...(first || !can.drawings ? [] : [{ label: "Up", icon: ICONS.up, onClick: () => void reorder(f, -1) }]),
                ...(last || !can.drawings ? [] : [{ label: "Down", icon: ICONS.down, onClick: () => void reorder(f, 1) }]),
                ...(can.drawings ? [{ label: "Folder", icon: ICONS.folder, onClick: () => { setMoving(null); setAdding(f.id); toggle(f.id, true); } }] : []),
                ...(can.drawings ? [{ label: "Move", icon: ICONS.move, onClick: () => setMoving(f.id) }] : []),
                { label: "Manage", icon: ICONS.manage, onClick: () => { setMoving(null); setManaging(f.id); } },
              ]}
            />
          ) : null}
        </div>

        {moving === f.id ? (
          <div className="my-1 mr-2 ml-7 rounded-2xl border-2 border-indigo bg-white p-1.5">
            <p className="px-2 pt-1 pb-1.5 text-sm font-extrabold">Move {f.name} into</p>
            <div className="max-h-[260px] overflow-y-auto">
              <button type="button" onClick={() => moveTo(f, null)} disabled={f.parentId === null} className={`flex h-11 w-full items-center rounded-xl px-2 text-left text-[15px] font-bold ${f.parentId === null ? "text-muted" : "hover:bg-paper"}`}>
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
          <Branch>
            {inline.flatMap((d) => d.layers.map((l) => layerRow(d, l)))}
            {subs.map((s) => folderRows(s))}
            {named.map(({ d, label }) => looseDrawing(d, label))}
            {adding === f.id ? <NameInput label="New folder name" placeholder="Like Level 2" onDone={(n) => addFolder(f.id, n)} /> : null}
            {!inline.length && !subs.length && !named.length && adding !== f.id ? <p className="py-2 pl-2 text-sm text-muted">Empty</p> : null}
          </Branch>
        ) : null}
      </div>
    );
  }

  /** A drawing in no folder (older uploads): shown by name, its layers under it. */
  function looseDrawing(d: TreeDrawing, label: string) {
    const o = open.has(d.id);
    const c = drawingCount(d);
    return (
      <div key={d.id}>
        <button type="button" onClick={() => toggle(d.id)} aria-expanded={o} className={`flex ${rowH} w-full items-center gap-2 rounded-xl pr-2 pl-1 text-left text-ink hover:bg-paper`}>
          <Chevron open={o} />
          <SheetIcon />
          <span className={`min-w-0 grow truncate ${text} font-bold`}>{label}</span>
          {c.total ? <Count done={c.done} total={c.total} /> : null}
        </button>
        {o ? <Branch>{d.layers.map((l) => layerRow(d, l))}</Branch> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {subFolders(tree, null).map((f) => folderRows(f))}
      {folderDrawings(tree, null).named.map(({ d, label }) => looseDrawing(d, label))}
      {!tree.folders.length && !tree.drawings.length && !(topAdd || topOpen) ? (
        <p className="px-2 py-3 text-[15px] text-muted">{can.drawings ? "No folders yet. Add one, like A1." : "No drawings yet."}</p>
      ) : null}
      {topAdd || topOpen ? (
        <NameInput label="New folder name" placeholder="Like Block A1 or Drainage" onDone={(n) => addFolder(null, n)} />
      ) : can.drawings ? (
        <button type="button" onClick={() => { setTopOpen(true); setError(null); }} className={`mt-1 flex ${rowH} items-center gap-2 rounded-full px-3 ${text} font-bold text-indigo hover:bg-paper`}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Folder
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 rounded-2xl bg-orange-tint px-3 py-2 text-sm font-semibold text-orange-dark">
          {error}
        </p>
      ) : null}
      {managing ? (
        <ManageFolder
          projectId={projectId}
          folderId={managing}
          tree={tree}
          onTree={onTree}
          can={can}
          onChanged={onDrawingChanged}
          onClose={() => setManaging(null)}
        />
      ) : null}
    </div>
  );
}

/** Children of a row, indented with a guide line so each level reads at a glance. */
function Branch({ children }: { children: ReactNode }) {
  return <div className="ml-[18px] flex flex-col border-l-2 border-line-soft pl-1.5">{children}</div>;
}

function NameInput({ label, placeholder, onDone }: { label: string; placeholder?: string; onDone: (name: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form className="flex grow items-center gap-1.5 py-1 pr-1" onSubmit={(e) => { e.preventDefault(); onDone(v); }}>
      <input
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        value={v}
        maxLength={60}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onDone(""); }}
        className="h-11 min-w-0 grow rounded-full border-2 border-indigo bg-white px-4 text-[15px] font-bold outline-none"
      />
      <button type="submit" className="h-11 shrink-0 rounded-full bg-indigo px-4 text-sm font-bold text-white">Save</button>
    </form>
  );
}

function Count({ done, total }: { done: number; total: number }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums ${done === total ? "bg-green-tint text-green-dark" : "bg-[#ECE7DC] text-muted"}`}>{done}/{total}</span>;
}

function Chevron({ open, light }: { open: boolean; light?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 transition-transform ${light ? "text-white/80" : "text-muted"} ${open ? "rotate-90" : ""}`}>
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
function LayerIcon({ light }: { light?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${light ? "text-white" : "text-muted"}`}>
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 13 9 5 9-5" />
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

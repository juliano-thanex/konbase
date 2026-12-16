/**
 * The drawing tree (16 Dec 2026): folders (usually Block > Level) hold drawings, drawings hold layers.
 * Plain data and helpers, safe on the server and in the browser.
 */

export type TreeFolder = { id: string; parentId: string | null; name: string; sort: number };
export type TreeMark = { id: string; name: string; done: boolean };
export type TreeLayer = { id: string; name: string; sort: number; done: number; total: number; marks: TreeMark[] };
/** sort: the order an admin set in Manage (BUG-003); drawings with the same number sort by reference. */
export type TreeDrawing = { id: string; reference: string; folderId: string | null; sort: number; layers: TreeLayer[] };
export type Tree = { folders: TreeFolder[]; drawings: TreeDrawing[] };

const byName = (a: string, b: string) => a.localeCompare(b, "en-GB", { numeric: true, sensitivity: "base" });

export const subFolders = (tree: Tree, parentId: string | null) =>
  tree.folders.filter((f) => f.parentId === parentId).sort((a, b) => a.sort - b.sort || byName(a.name, b.name));

export const drawingsIn = (tree: Tree, folderId: string | null) =>
  tree.drawings.filter((d) => d.folderId === folderId).sort((a, b) => a.sort - b.sort || byName(a.reference, b.reference));

/** Folders from the top down to this one. */
export function folderPath(tree: Tree, folderId: string | null): TreeFolder[] {
  const out: TreeFolder[] = [];
  let id = folderId;
  for (let i = 0; id && i < 25; i++) {
    const f = tree.folders.find((x) => x.id === id);
    if (!f) break;
    out.unshift(f);
    id = f.parentId;
  }
  return out;
}

/** Marks done and in total under a drawing or a folder. */
export function drawingCount(d: TreeDrawing) {
  return d.layers.reduce((t, l) => ({ done: t.done + l.done, total: t.total + l.total }), { done: 0, total: 0 });
}
export function folderCount(tree: Tree, folderId: string): { done: number; total: number } {
  const t = { done: 0, total: 0 };
  for (const d of drawingsIn(tree, folderId)) {
    const c = drawingCount(d);
    t.done += c.done;
    t.total += c.total;
  }
  for (const f of subFolders(tree, folderId)) {
    const c = folderCount(tree, f.id);
    t.done += c.done;
    t.total += c.total;
  }
  return t;
}

/** The folder names above a drawing, joined the way they are stamped: "A1 - Level 7". */
export const pathText = (tree: Tree, folderId: string | null) => folderPath(tree, folderId).map((f) => f.name).join(" - ");

/**
 * A drawing's own name, on top of its folders. Empty when the folders already say where it is
 * (its layers then sit straight under the folder). The stored reference is the folders plus this name.
 */
export function ownName(tree: Tree, d: TreeDrawing): string {
  const path = pathText(tree, d.folderId);
  const ref = d.reference.trim();
  if (!path) return ref;
  const lo = ref.toLowerCase(), p = path.toLowerCase();
  if (lo === p) return "";
  if (lo.startsWith(p + " - ")) return ref.slice(path.length + 3).trim();
  return ref;
}

/** The reference (stamped on photos) for a drawing named `name` in a folder. */
export const referenceFor = (tree: Tree, folderId: string | null, name: string) =>
  [pathText(tree, folderId), name.trim().replace(/\s+/g, " ")].filter(Boolean).join(" - ");

/** Names to show for a drawing: its folders, then its own name if it has one. */
export function drawingTrail(tree: Tree, d: TreeDrawing): string[] {
  const own = ownName(tree, d);
  return [...folderPath(tree, d.folderId).map((f) => f.name), ...(own ? [own] : [])];
}

/**
 * A location's drawings put their layers straight under it: two drawings on one level, Slabs on one and
 * Walls on the other, read as one list, each layer opening its own drawing. A layer name is used once per
 * location (the database checks it). Only drawings with no location show by name.
 */
export function folderDrawings(tree: Tree, folderId: string | null): { inline: TreeDrawing[]; named: { d: TreeDrawing; label: string }[] } {
  const ds = drawingsIn(tree, folderId);
  const inline = folderId ? ds : [];
  const named = ds.filter((d) => !inline.includes(d)).map((d) => ({ d, label: ownName(tree, d) || d.reference }));
  return { inline, named };
}

/** Every folder in tree order, each with its full path, for a "which folder" picker. */
export function folderOptions(tree: Tree): { id: string; name: string; label: string; depth: number }[] {
  const out: { id: string; name: string; label: string; depth: number }[] = [];
  const walk = (parentId: string | null, trail: string[]) => {
    for (const f of subFolders(tree, parentId)) {
      const path = [...trail, f.name];
      out.push({ id: f.id, name: f.name, label: path.join(" › "), depth: trail.length });
      walk(f.id, path);
    }
  };
  walk(null, []);
  return out;
}

/** Layer names already used in a location, by drawings other than `exceptMarkupId`, in lower case. */
export function takenLayerNames(tree: Tree, folderId: string | null, exceptMarkupId?: string): Set<string> {
  if (!folderId) return new Set();
  return new Set(drawingsIn(tree, folderId).filter((d) => d.id !== exceptMarkupId).flatMap((d) => d.layers.map((l) => l.name.trim().toLowerCase())));
}

/** Folders a folder can move into: anywhere except itself and what is inside it. */
/** A folder and every folder inside it, at any depth. */
export function folderAndInside(tree: Tree, folderId: string): Set<string> {
  const inside = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of tree.folders) if (f.parentId && inside.has(f.parentId) && !inside.has(f.id)) { inside.add(f.id); grew = true; }
  }
  return inside;
}

/** Folders a folder can move into: anywhere except itself and its own sub-folders. */
export function moveTargets(tree: Tree, folderId: string) {
  const inside = folderAndInside(tree, folderId);
  return folderOptions(tree).filter((o) => !inside.has(o.id));
}

/**
 * After a folder is moved or renamed, the new references of the drawings inside it (and inside its
 * sub-folders): the folder path at the front changes, the drawing's own name after it stays.
 */
export function referencesAfter(before: Tree, after: Tree, folderId: string): { id: string; reference: string }[] {
  const inside = folderAndInside(after, folderId);
  return after.drawings
    .filter((d) => d.folderId && inside.has(d.folderId))
    .map((d) => {
      const old = before.drawings.find((x) => x.id === d.id) ?? d;
      return { id: d.id, reference: referenceFor(after, d.folderId, ownName(before, old)) };
    })
    .filter((u) => u.reference !== after.drawings.find((x) => x.id === u.id)?.reference);
}

/** Save new references and put them in the tree. Returns the updated tree and whether every save worked. */
export async function saveReferences(
  client: { from: (t: "markups") => { update: (v: { reference: string }) => { eq: (c: "id", v: string) => PromiseLike<{ error: unknown }> } } },
  tree: Tree,
  updates: { id: string; reference: string }[],
): Promise<{ tree: Tree; ok: boolean }> {
  const results = await Promise.all(updates.map((u) => client.from("markups").update({ reference: u.reference }).eq("id", u.id)));
  const saved = new Map(updates.filter((_, i) => !results[i].error).map((u) => [u.id, u.reference]));
  return {
    tree: { ...tree, drawings: tree.drawings.map((d) => (saved.has(d.id) ? { ...d, reference: saved.get(d.id)! } : d)) },
    ok: saved.size === updates.length,
  };
}

/** Marks in name order (Pour 2 before Pour 10). */
export const sortMarks = (ms: TreeMark[]) => [...ms].sort((a, b) => byName(a.name, b.name));
